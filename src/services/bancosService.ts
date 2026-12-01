import { db } from '../db/database';
import type { Banco, OrigemBanco } from '../types/domain';
import type { BancoProsoftRow } from '../utils/bancosProsoftParser';
import { extractSearchTokens, normalizeText } from '../utils/normalize';

export class DuplicateBancoError extends Error {
  readonly existing: Banco;
  constructor(message: string, existing: Banco) {
    super(message);
    this.name = 'DuplicateBancoError';
    this.existing = existing;
  }
}

export interface BancosImportInfo {
  arquivo: string;
  importados: number;
  novos: number;
  atualizados: number;
  totalErros: number;
  importadoEm: string;
}

export async function importarBancosProsoft(
  registros: BancoProsoftRow[],
  nomeArquivo: string,
  totalErros = 0,
): Promise<{ novos: number; atualizados: number; totalProcessados: number }> {
  const now = new Date().toISOString();
  let novos = 0;
  let atualizados = 0;

  await db.transaction('rw', [db.bancos, db.meta], async () => {
    const acessos = registros.map((r) => r.acesso);
    const existentes = acessos.length > 0 ? await db.bancos.bulkGet(acessos) : [];
    const existingMap = new Map<string, Banco>();
    for (const item of existentes) {
      if (item) existingMap.set(item.acesso, item);
    }

    const toPut: Banco[] = [];
    for (const row of registros) {
      const prev = existingMap.get(row.acesso);
      if (prev) {
        atualizados++;
      } else {
        novos++;
      }
      toPut.push({
        acesso: row.acesso,
        nomeConta: row.nomeConta,
        nomeNormalizado: normalizeText(row.nomeConta),
        tokens: extractSearchTokens(row.nomeConta),
        ativo: prev ? prev.ativo : 1,
        observacoes: prev?.observacoes,
        origem: prev ? prev.origem : 'PROSOFT',
        criadoEm: prev?.criadoEm ?? now,
        atualizadoEm: now,
      });
    }

    if (toPut.length > 0) {
      await db.bancos.bulkPut(toPut);
    }

    const info: BancosImportInfo = {
      arquivo: nomeArquivo,
      importados: registros.length,
      novos,
      atualizados,
      totalErros,
      importadoEm: now,
    };
    await db.meta.put({ chave: 'bancosImportInfo', valor: info });
  });

  return { novos, atualizados, totalProcessados: registros.length };
}

export async function salvarBancoManual(input: {
  acesso: string;
  nomeConta: string;
  observacoes?: string;
  modoEdicao?: boolean;
  origem?: OrigemBanco;
}): Promise<Banco> {
  const acesso = input.acesso.trim();
  const nomeConta = input.nomeConta.trim().replace(/\s+/g, ' ');

  if (!acesso) throw new Error('Informe o código de acesso do banco.');
  if (!nomeConta) throw new Error('Informe o nome da conta bancária.');

  const existente = await db.bancos.get(acesso);
  if (!input.modoEdicao && existente) {
    throw new DuplicateBancoError(
      `Acesso "${acesso}" já cadastrado para "${existente.nomeConta}".`,
      existente,
    );
  }

  const now = new Date().toISOString();
  const registro: Banco = {
    acesso,
    nomeConta,
    nomeNormalizado: normalizeText(nomeConta),
    tokens: extractSearchTokens(nomeConta),
    ativo: existente ? existente.ativo : 1,
    observacoes: input.observacoes?.trim() || undefined,
    origem: input.modoEdicao && existente ? existente.origem : input.origem ?? 'MANUAL',
    criadoEm: existente?.criadoEm ?? now,
    atualizadoEm: now,
  };

  await db.bancos.put(registro);
  return registro;
}

export async function alternarAtivoBanco(acesso: string): Promise<Banco> {
  const atual = await db.bancos.get(acesso);
  if (!atual) throw new Error('Banco não encontrado.');
  const updated: Banco = {
    ...atual,
    ativo: atual.ativo === 1 ? 0 : 1,
    atualizadoEm: new Date().toISOString(),
  };
  await db.bancos.put(updated);
  return updated;
}

export async function buscarBancosIndexado(
  termo: string,
  limite = 30,
  apenasAtivos = true,
): Promise<Banco[]> {
  const raw = termo.trim();
  const matchesFilter = (b: Banco) => !apenasAtivos || b.ativo === 1;

  if (!raw) {
    const col = db.bancos.orderBy('acesso');
    return apenasAtivos
      ? col.filter(matchesFilter).limit(limite).toArray()
      : col.limit(limite).toArray();
  }

  const results = new Map<string, Banco>();
  const addItems = (items: Banco[]) => {
    for (const item of items) {
      if (!matchesFilter(item)) continue;
      if (!results.has(item.acesso)) {
        results.set(item.acesso, item);
        if (results.size >= limite) break;
      }
    }
  };

  const exact = await db.bancos.get(raw);
  if (exact && matchesFilter(exact)) results.set(exact.acesso, exact);

  if (results.size < limite) {
    addItems(
      await db.bancos
        .where('acesso')
        .startsWith(raw)
        .filter(matchesFilter)
        .limit(limite)
        .toArray(),
    );
  }

  const norm = normalizeText(raw);
  if (norm && results.size < limite) {
    addItems(
      await db.bancos
        .where('nomeNormalizado')
        .startsWith(norm)
        .filter(matchesFilter)
        .limit(limite)
        .toArray(),
    );

    const queryParts = norm
      .split(/[^A-Z0-9]+/)
      .filter((w) => w.length > 0);
    if (queryParts.length > 0 && results.size < limite) {
      const all = await db.bancos
        .orderBy('acesso')
        .filter((b) => {
          if (!matchesFilter(b)) return false;
          const haystack = `${b.acesso} ${b.nomeNormalizado}`
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, ' ');
          return queryParts.every((part) => haystack.includes(part));
        })
        .limit(limite)
        .toArray();
      addItems(all);
    }
  }

  return [...results.values()].slice(0, limite);
}

export async function listarBancosPaginado(
  pagina: number,
  tamanhoPagina = 50,
  termo = '',
  incluirInativos = true,
): Promise<{ itens: Banco[]; total: number }> {
  const raw = termo.trim();
  if (!raw) {
    const all = incluirInativos
      ? await db.bancos.orderBy('acesso').toArray()
      : await db.bancos
          .orderBy('acesso')
          .filter((b) => b.ativo === 1)
          .toArray();
    const offset = Math.max(0, (pagina - 1) * tamanhoPagina);
    return {
      itens: all.slice(offset, offset + tamanhoPagina),
      total: all.length,
    };
  }

  const found = await buscarBancosIndexado(raw, 500, !incluirInativos);
  const offset = Math.max(0, (pagina - 1) * tamanhoPagina);
  return {
    itens: found.slice(offset, offset + tamanhoPagina),
    total: found.length,
  };
}

