import {
  exportarBackupJson,
  restaurarBackup,
  validarArquivoBackup,
  type ModoBackup,
} from '../services/backupService';

export type BackupWorkerRequest =
  | { id: string; type: 'EXPORT'; modo: ModoBackup }
  | { id: string; type: 'VALIDATE_AND_RESTORE'; jsonText: string };

export type BackupWorkerResponse =
  | { id: string; type: 'PROGRESS'; pct: number }
  | { id: string; ok: true; data: unknown }
  | { id: string; ok: false; error: string };

self.onmessage = async (event: MessageEvent<BackupWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'EXPORT') {
      const result = await exportarBackupJson(req.modo, (pct) => {
        self.postMessage({ id: req.id, type: 'PROGRESS', pct } satisfies BackupWorkerResponse);
      });
      self.postMessage({ id: req.id, ok: true, data: result } satisfies BackupWorkerResponse);
      return;
    }

    if (req.type === 'VALIDATE_AND_RESTORE') {
      const check = await validarArquivoBackup(req.jsonText);
      if (!check.ok) {
        self.postMessage({ id: req.id, ok: false, error: check.erro } satisfies BackupWorkerResponse);
        return;
      }
      const resumo = await restaurarBackup(check.payload);
      self.postMessage({ id: req.id, ok: true, data: resumo } satisfies BackupWorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao processar backup local.',
    } satisfies BackupWorkerResponse);
  }
};
