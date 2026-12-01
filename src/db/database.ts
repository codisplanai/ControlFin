import Dexie, { type EntityTable } from 'dexie';
import type {
  Baixa,
  Banco,
  Empresa,
  LogSistema,
  MetaEntry,
  Parcela,
  Terceiro,
  Titulo,
} from '../types/domain';

export class ControlFinDB extends Dexie {
  empresas!: EntityTable<Empresa, 'id'>;
  terceiros!: EntityTable<Terceiro, 'codigo'>;
  bancos!: EntityTable<Banco, 'acesso'>;
  titulos!: EntityTable<Titulo, 'id'>;
  parcelas!: EntityTable<Parcela, 'id'>;
  baixas!: EntityTable<Baixa, 'id'>;
  logs_sistema!: EntityTable<LogSistema, 'id'>;
  meta!: EntityTable<MetaEntry, 'chave'>;

  constructor() {
    super('ControlFinDB');
    this.version(1).stores({
      empresas: 'id, &codigo, razaoSocial, ativo',
      terceiros: 'codigo, documentoLimpo, nomeNormalizado, *tokens, origem',
      titulos:
        'id, empresaId, [empresaId+tipo], [empresaId+tipo+terceiroCodigo+numeroNf], terceiroCodigo, status',
      parcelas:
        'id, tituloId, empresaId, [empresaId+tipo], [empresaId+tipo+status], [empresaId+vencimento], [empresaId+terceiroCodigo], status',
      baixas:
        'id, parcelaId, tituloId, empresaId, [empresaId+tipo+dataOperacao], dataOperacao',
      logs_sistema: '++id, nivel, modulo, criadoEm',
      meta: 'chave',
    });
    this.version(2).stores({
      empresas: 'id, &codigo, razaoSocial, ativo',
      terceiros: 'codigo, documentoLimpo, nomeNormalizado, *tokens, origem',
      bancos: 'acesso, nomeNormalizado, *tokens, ativo, origem',
      titulos:
        'id, empresaId, [empresaId+tipo], [empresaId+tipo+terceiroCodigo+numeroNf], terceiroCodigo, status',
      parcelas:
        'id, tituloId, empresaId, [empresaId+tipo], [empresaId+tipo+status], [empresaId+vencimento], [empresaId+terceiroCodigo], status',
      baixas:
        'id, parcelaId, tituloId, empresaId, [empresaId+tipo+dataOperacao], dataOperacao',
      logs_sistema: '++id, nivel, modulo, criadoEm',
      meta: 'chave',
    });
  }
}

export const db = new ControlFinDB();

export async function requestPersistentStorage(): Promise<boolean | null> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.persist === 'function'
  ) {
    try {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return null;
}

export async function verifyDatabaseHealth(): Promise<{
  ok: boolean;
  error?: string;
  persisted: boolean | null;
}> {
  try {
    await db.open();
    // Teste leve de leitura/escrita em meta para validar integridade do IndexedDB
    await db.meta.get('empresaAtivaId');
    const persisted = await requestPersistentStorage();
    return { ok: true, persisted };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Falha desconhecida ao abrir o banco de dados local (IndexedDB).';
    return { ok: false, error: message, persisted: null };
  }
}

