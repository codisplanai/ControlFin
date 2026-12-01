import { db } from '../db/database';
import type {
  Baixa,
  Banco,
  Empresa,
  MetaEntry,
  Parcela,
  Terceiro,
  Titulo,
} from '../types/domain';

export type ModoBackup = 'COMPLETO' | 'RAPIDO';

export interface BackupData {
  empresas: Empresa[];
  terceiros: Terceiro[];
  bancos?: Banco[];
  titulos: Titulo[];
  parcelas: Parcela[];
  baixas: Baixa[];
  meta: MetaEntry[];
}

export interface BackupPayload {
  app: 'ControlFin';
  schemaVersion: 1;
  modo: ModoBackup;
  geradoEm: string;
  checksumSha256: string;
  data: BackupData;
}

export interface BackupResumo {
  empresas: number;
  terceiros: number;
  bancos: number;
  titulos: number;
  parcelas: number;
  baixas: number;
}

const META_PONTO_RESTAURACAO = 'pontoRestauracaoAuto';

export function readBlobAsText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Falha ao ler arquivo.'));
    reader.readAsText(blob);
  });
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function coletarDados(
  modo: ModoBackup,
  onProgress?: (pct: number) => void,
): Promise<BackupData> {
  onProgress?.(10);
  const [empresas, bancos, titulos, parcelas, baixas, metaRaw] = await Promise.all([
    db.empresas.toArray(),
    db.bancos.toArray(),
    db.titulos.toArray(),
    db.parcelas.toArray(),
    db.baixas.toArray(),
    db.meta.toArray(),
  ]);
  const meta = metaRaw.filter((m) => m.chave !== META_PONTO_RESTAURACAO);
  onProgress?.(35);

  let terceiros: Terceiro[] = [];
  if (modo === 'COMPLETO') {
    const total = await db.terceiros.count();
    const chunkSize = 5000;
    let lastCodigo: string | null = null;
    while (true) {
      const slice: Terceiro[] =
        lastCodigo === null
          ? await db.terceiros.orderBy('codigo').limit(chunkSize).toArray()
          : await db.terceiros.where('codigo').above(lastCodigo).limit(chunkSize).toArray();
      if (slice.length === 0) break;
      terceiros.push(...slice);
      lastCodigo = slice[slice.length - 1].codigo;
      if (total > 0) {
        onProgress?.(35 + Math.round((terceiros.length / total) * 45));
      }
      if (slice.length < chunkSize) break;
    }
  } else {
    const codigosMov = [...new Set(titulos.map((t) => t.terceiroCodigo))];
    const [manuais, vinculados] = await Promise.all([
      db.terceiros.where('origem').anyOf(['MANUAL', 'EXCEL']).toArray(),
      codigosMov.length > 0 ? db.terceiros.bulkGet(codigosMov) : Promise.resolve([]),
    ]);
    const map = new Map<string, Terceiro>();
    for (const t of manuais) map.set(t.codigo, t);
    for (const t of vinculados) {
      if (t) map.set(t.codigo, t);
    }
    terceiros = [...map.values()];
    onProgress?.(80);
  }

  return { empresas, terceiros, bancos, titulos, parcelas, baixas, meta };
}

export async function exportarBackupJson(
  modo: ModoBackup,
  onProgress?: (pct: number) => void,
): Promise<{
  blob: Blob;
  filename: string;
  checksumSha256: string;
  resumo: BackupResumo;
}> {
  const data = await coletarDados(modo, onProgress);
  const dataJson = JSON.stringify(data);
  const checksumSha256 = await sha256Hex(dataJson);
  const geradoEm = new Date().toISOString();

  const header = JSON.stringify({
    app: 'ControlFin',
    schemaVersion: 1,
    modo,
    geradoEm,
    checksumSha256,
  });

  // Monta envelope JSON sem duplicar toda a string em memória
  const envelopeParts = [header.slice(0, -1), ',"data":', dataJson, '}'];
  const blob = new Blob(envelopeParts, { type: 'application/json' });

  await db.meta.put({ chave: 'ultimoBackupEm', valor: geradoEm });
  onProgress?.(100);

  const dateTag = geradoEm.slice(0, 10);
  return {
    blob,
    filename: `controlfin-backup-${modo.toLowerCase()}-${dateTag}.json`,
    checksumSha256,
    resumo: {
      empresas: data.empresas.length,
      terceiros: data.terceiros.length,
      bancos: data.bancos?.length ?? 0,
      titulos: data.titulos.length,
      parcelas: data.parcelas.length,
      baixas: data.baixas.length,
    },
  };
}

export async function validarArquivoBackup(
  jsonText: string,
): Promise<{ ok: true; payload: BackupPayload } | { ok: false; erro: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, erro: 'Arquivo não é um JSON válido.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, erro: 'Estrutura do arquivo de backup inválida.' };
  }

  const p = parsed as Partial<BackupPayload>;
  if (p.app !== 'ControlFin' || p.schemaVersion !== 1 || !p.checksumSha256 || !p.data) {
    return { ok: false, erro: 'Arquivo não corresponde a um backup compatível do ControlFin.' };
  }

  const d = p.data;
  if (
    !Array.isArray(d.empresas) ||
    !Array.isArray(d.terceiros) ||
    (d.bancos !== undefined && !Array.isArray(d.bancos)) ||
    !Array.isArray(d.titulos) ||
    !Array.isArray(d.parcelas) ||
    !Array.isArray(d.baixas) ||
    !Array.isArray(d.meta)
  ) {
    return { ok: false, erro: 'Tabelas internas ausentes ou corrompidas no backup.' };
  }

  const expectedChecksum = await sha256Hex(JSON.stringify(d));
  if (expectedChecksum !== p.checksumSha256) {
    return {
      ok: false,
      erro: 'Falha de integridade (checksum SHA-256 divergente). O arquivo foi alterado ou corrompido.',
    };
  }

  return { ok: true, payload: p as BackupPayload };
}

export async function restaurarBackup(
  payload: BackupPayload,
): Promise<BackupResumo> {
  // Captura ponto de restauração automático antes de limpar o banco
  const snapshotAntes = await coletarDados('RAPIDO');
  const pontoAuto = {
    criadoEm: new Date().toISOString(),
    data: snapshotAntes,
  };

  const { empresas, terceiros, bancos, titulos, parcelas, baixas, meta } = payload.data;

  await db.transaction(
    'rw',
    [db.empresas, db.terceiros, db.bancos, db.titulos, db.parcelas, db.baixas, db.meta],
    async () => {
      await db.empresas.clear();
      await db.titulos.clear();
      await db.parcelas.clear();
      await db.baixas.clear();
      await db.meta.clear();
      if (payload.modo === 'COMPLETO') {
        await db.terceiros.clear();
      }
      if (Array.isArray(bancos)) {
        await db.bancos.clear();
      }

      if (empresas.length) await db.empresas.bulkPut(empresas);
      for (let i = 0; i < terceiros.length; i += 2000) {
        await db.terceiros.bulkPut(terceiros.slice(i, i + 2000));
      }
      if (Array.isArray(bancos) && bancos.length) {
        await db.bancos.bulkPut(bancos);
      }
      if (titulos.length) await db.titulos.bulkPut(titulos);
      if (parcelas.length) await db.parcelas.bulkPut(parcelas);
      if (baixas.length) await db.baixas.bulkPut(baixas);
      if (meta.length) await db.meta.bulkPut(meta);

      await db.meta.put({ chave: META_PONTO_RESTAURACAO, valor: pontoAuto });
    },
  );

  return {
    empresas: empresas.length,
    terceiros: terceiros.length,
    bancos: Array.isArray(bancos) ? bancos.length : 0,
    titulos: titulos.length,
    parcelas: parcelas.length,
    baixas: baixas.length,
  };
}

export async function getInfoPontoRestauracao(): Promise<{ criadoEm: string } | null> {
  const entry = await db.meta.get(META_PONTO_RESTAURACAO);
  const val = entry?.valor as { criadoEm?: string } | undefined;
  return val?.criadoEm ? { criadoEm: val.criadoEm } : null;
}

export async function reverterPontoRestauracao(): Promise<boolean> {
  const entry = await db.meta.get(META_PONTO_RESTAURACAO);
  const val = entry?.valor as { criadoEm?: string; data?: BackupData } | undefined;
  if (!val?.data) return false;

  const { empresas, terceiros, bancos, titulos, parcelas, baixas, meta } = val.data;
  await db.transaction(
    'rw',
    [db.empresas, db.terceiros, db.bancos, db.titulos, db.parcelas, db.baixas, db.meta],
    async () => {
      await db.empresas.clear();
      await db.titulos.clear();
      await db.parcelas.clear();
      await db.baixas.clear();
      await db.meta.clear();
      if (Array.isArray(bancos)) {
        await db.bancos.clear();
      }
      if (empresas.length) await db.empresas.bulkPut(empresas);
      if (terceiros.length) await db.terceiros.bulkPut(terceiros);
      if (Array.isArray(bancos) && bancos.length) await db.bancos.bulkPut(bancos);
      if (titulos.length) await db.titulos.bulkPut(titulos);
      if (parcelas.length) await db.parcelas.bulkPut(parcelas);
      if (baixas.length) await db.baixas.bulkPut(baixas);
      if (meta.length) await db.meta.bulkPut(meta);
    },
  );

  return true;
}
