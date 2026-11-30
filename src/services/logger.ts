import { db } from '../db/database';
import type { LogSistema, NivelLog } from '../types/domain';

export async function logSistema(
  nivel: NivelLog,
  modulo: string,
  mensagem: string,
  detalhes?: string,
): Promise<void> {
  try {
    await db.logs_sistema.add({
      nivel,
      modulo,
      mensagem,
      detalhes,
      criadoEm: new Date().toISOString(),
    });
  } catch {
    // Evita cascata de erro caso o banco esteja indisponível
  }
}

export async function listarLogsSistema(limite = 200): Promise<LogSistema[]> {
  return db.logs_sistema.orderBy('id').reverse().limit(limite).toArray();
}

export async function limparLogsSistema(): Promise<void> {
  await db.logs_sistema.clear();
}

