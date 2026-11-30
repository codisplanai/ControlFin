import {
  exportarBackupJson,
  readBlobAsText,
  restaurarBackup,
  validarArquivoBackup,
  type BackupPayload,
  type ModoBackup,
} from '../services/backupService';

export type BackupWorkerRequest =
  | { id: string; type: 'EXPORT'; modo: ModoBackup }
  | { id: string; type: 'VALIDATE_FILE'; file: File }
  | { id: string; type: 'RESTORE'; payload: BackupPayload };

export type BackupWorkerResponse =
  | { id: string; type: 'PROGRESS'; pct: number }
  | { id: string; type: 'RESULT'; ok: true; data: unknown }
  | { id: string; type: 'RESULT'; ok: false; error: string };

self.onmessage = async (event: MessageEvent<BackupWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'EXPORT') {
      const result = await exportarBackupJson(req.modo, (pct) => {
        self.postMessage({ id: req.id, type: 'PROGRESS', pct } satisfies BackupWorkerResponse);
      });
      self.postMessage({ id: req.id, type: 'RESULT', ok: true, data: result } satisfies BackupWorkerResponse);
      return;
    }

    if (req.type === 'VALIDATE_FILE') {
      const jsonText = await readBlobAsText(req.file);
      const check = await validarArquivoBackup(jsonText);
      if (!check.ok) {
        self.postMessage({ id: req.id, type: 'RESULT', ok: false, error: check.erro } satisfies BackupWorkerResponse);
        return;
      }
      self.postMessage({ id: req.id, type: 'RESULT', ok: true, data: check.payload } satisfies BackupWorkerResponse);
      return;
    }

    if (req.type === 'RESTORE') {
      const resumo = await restaurarBackup(req.payload);
      self.postMessage({ id: req.id, type: 'RESULT', ok: true, data: resumo } satisfies BackupWorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      type: 'RESULT',
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao processar backup local.',
    } satisfies BackupWorkerResponse);
  }
};
