import { db } from '../db/database';
import type { OrigemTerceiro, Terceiro } from '../types/domain';
import { extractSearchTokens, normalizeText, onlyDigits } from '../utils/normalize';

export class DuplicateTerceiroError extends Error {
  readonly existing: Terceiro;
  constructor(message: string, existing: Terceiro) {
    super(message);
    this.name = 'DuplicateTerceiroError';
    this.existing = existing;
  }
}

export async function gerarProximoCodigoTerceiro(): Promise<string> {
  // Busca o maior código numérico existente sem carregar todos os registros
  let maxNum = 0;
  const last = await db.terceiros.orderBy('codigo').reverse().limit(25).toArray();
  for (const item of last) {
    if (/^\d+$/.test(item.codigo)) {
      const val = Number(item.codigo);
      if (val > maxNum) maxNum = val;
    }
  }
  if (maxNum === 0) {
    const count = await db.terceiros.count();
    maxNum = count;
  }
  return String(maxNum + 1).padStart(6, '0');
}

export async function salvarTerceiroManual(input: {
  codigo?: string;
  razaoSocial: string;
  documentoOriginal: string;
  telefone?: string;
  observacoes?: string;
  modoEdicao?: boolean;
  origem?: OrigemTerceiro;
}): Promise<Terceiro> {
  const razaoSocial = input.razaoSocial.trim();
  const documentoOriginal = input.documentoOriginal.trim();
  const docDigits = onlyDigits(documentoOriginal);

  if (!razaoSocial) throw new Error('Informe a razão social ou nome do terceiro.');
  if (!documentoOriginal) throw new Error('Informe o CNPJ ou CPF do terceiro.');

  const codigo =
    input.codigo && input.codigo.trim()
      ? input.codigo.trim()
      : await gerarProximoCodigoTerceiro();

  const existenteCodigo = await db.terceiros.get(codigo);
  if (!input.modoEdicao && existenteCodigo) {
    throw new DuplicateTerceiroError(
      `Código "${codigo}" já cadastrado para "${existenteCodigo.razaoSocial || existenteCodigo.documentoOriginal}".`,
      existenteCodigo,
    );
  }

  if (docDigits && !/^0+$/.test(docDigits)) {
    const existenteDoc = await db.terceiros
      .where('documentoLimpo')
      .equals(docDigits)
      .first();
    if (existenteDoc && existenteDoc.codigo !== codigo) {
      throw new DuplicateTerceiroError(
        `Documento ${existenteDoc.documentoOriginal || documentoOriginal} já cadastrado no código "${existenteDoc.codigo}" (${existenteDoc.razaoSocial || 'Sem nome'}).`,
        existenteDoc,
      );
    }
  }

  const now = new Date().toISOString();
  const registro: Terceiro = {
    codigo,
    documentoOriginal,
    documentoLimpo: docDigits,
    razaoSocial,
    nomeNormalizado: normalizeText(razaoSocial),
    tokens: extractSearchTokens(razaoSocial),
    telefone: input.telefone?.trim() || undefined,
    observacoes: input.observacoes?.trim() || undefined,
    origem: input.modoEdicao && existenteCodigo ? existenteCodigo.origem : input.origem ?? 'MANUAL',
    criadoEm: existenteCodigo?.criadoEm ?? now,
    atualizadoEm: now,
  };

  await db.terceiros.put(registro);
  return registro;
}

export async function buscarTerceiroPorCodigoOuDoc(
  codigo?: string,
  documento?: string,
): Promise<Terceiro | undefined> {
  const cleanCode = codigo?.trim();
  if (cleanCode) {
    const byCode = await db.terceiros.get(cleanCode);
    if (byCode) return byCode;
  }
  const digits = onlyDigits(documento || '');
  if (digits) {
    return db.terceiros.where('documentoLimpo').equals(digits).first();
  }
  return undefined;
}

export async function buscarTerceirosIndexado(
  termo: string,
  limite = 30,
): Promise<Terceiro[]> {
  const raw = termo.trim();
  if (!raw) {
    return db.terceiros.orderBy('codigo').limit(limite).toArray();
  }

  const results = new Map<string, Terceiro>();
  const addItems = (items: Terceiro[]) => {
    for (const item of items) {
      if (!results.has(item.codigo)) {
        results.set(item.codigo, item);
        if (results.size >= limite) break;
      }
    }
  };

  // 1. Código exato e prefixo
  const exact = await db.terceiros.get(raw);
  if (exact) results.set(exact.codigo, exact);

  if (results.size < limite) {
    addItems(
      await db.terceiros
        .where('codigo')
        .startsWith(raw)
        .limit(limite)
        .toArray(),
    );
  }

  // 2. Documento limpo (CNPJ/CPF com ou sem pontuação)
  const digits = onlyDigits(raw);
  if (digits.length >= 2 && results.size < limite) {
    addItems(
      await db.terceiros
        .where('documentoLimpo')
        .startsWith(digits)
        .limit(limite)
        .toArray(),
    );
  }

  // 3. Razão social normalizada (prefixo e tokens)
  const norm = normalizeText(raw);
  if (norm.length >= 2 && results.size < limite) {
    addItems(
      await db.terceiros
        .where('nomeNormalizado')
        .startsWith(norm)
        .limit(limite)
        .toArray(),
    );
  }

  if (norm.length >= 3 && results.size < limite) {
    const queryTokens = extractSearchTokens(raw);
    const words = norm.split(/\s+/).filter(Boolean);
    const anchorToken = queryTokens[0] ?? words.find((w) => w.length >= 3);
    if (anchorToken) {
      const scanLimit = words.length > 1 ? limite * 10 : limite * 2;
      const byToken = await db.terceiros
        .where('tokens')
        .startsWith(anchorToken)
        .limit(scanLimit)
        .toArray();
      const filtered =
        words.length > 1
          ? byToken.filter((t) => words.every((w) => t.nomeNormalizado.includes(w)))
          : byToken;
      addItems(filtered);
    }
  }

  return [...results.values()].slice(0, limite);
}

export async function listarTerceirosPaginado(
  pagina: number,
  tamanhoPagina = 50,
  termo = '',
): Promise<{ itens: Terceiro[]; total: number }> {
  const cleanTerm = termo.trim();
  const offset = Math.max(0, (pagina - 1) * tamanhoPagina);

  if (!cleanTerm) {
    const [total, itens] = await Promise.all([
      db.terceiros.count(),
      db.terceiros.orderBy('codigo').offset(offset).limit(tamanhoPagina).toArray(),
    ]);
    return { itens, total };
  }

  const matched = await buscarTerceirosIndexado(cleanTerm, 500);
  return {
    total: matched.length,
    itens: matched.slice(offset, offset + tamanhoPagina),
  };
}
