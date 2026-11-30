import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, RotateCcw, ShieldAlert, Upload } from 'lucide-react';
import { db } from '../db/database';
import {
  getInfoPontoRestauracao,
  reverterPontoRestauracao,
  type BackupPayload,
  type BackupResumo,
  type ModoBackup,
} from '../services/backupService';
import type { BackupWorkerResponse } from '../workers/backup.worker';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

function runBackupWorker<T>(
  msg: unknown,
  onProgress?: (pct: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('../workers/backup.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (ev: MessageEvent<BackupWorkerResponse>) => {
      const data = ev.data;
      if (data.type === 'PROGRESS') {
        onProgress?.(data.pct);
        return;
      }
      worker.terminate();
      if (data.ok) resolve(data.data as T);
      else reject(new Error(data.error));
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Falha no Web Worker de backup.'));
    };
    worker.postMessage(msg);
  });
}

export function BackupPage() {
  const [exportando, setExportando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const [payloadValidado, setPayloadValidado] = useState<BackupPayload | null>(null);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [confirmRevertOpen, setConfirmRevertOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const ultimoBackupMeta = useLiveQuery(() => db.meta.get('ultimoBackupEm'), [], undefined);
  const pontoAuto = useLiveQuery(() => getInfoPontoRestauracao(), [], null);

  const handleExportar = async (modo: ModoBackup) => {
    if (exportando) return;
    setExportando(true);
    setProgresso(0);
    setErro(null);
    setMensagem(null);
    try {
      const res = await runBackupWorker<{
        blob: Blob;
        filename: string;
        checksumSha256: string;
        resumo: BackupResumo;
      }>({ id: crypto.randomUUID(), type: 'EXPORT', modo }, setProgresso);

      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setMensagem(
        `Backup ${modo} exportado (${res.filename}). Checksum SHA-256: ${res.checksumSha256.slice(0, 16)}... | Empresas: ${res.resumo.empresas}, Terceiros: ${res.resumo.terceiros}, Títulos: ${res.resumo.titulos}, Baixas: ${res.resumo.baixas}.`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao gerar backup.');
    } finally {
      setExportando(false);
    }
  };

  const handleSelecionarArquivo = async (file: File | undefined) => {
    if (!file) return;
    setErro(null);
    setMensagem(null);
    setPayloadValidado(null);
    try {
      const payload = await runBackupWorker<BackupPayload>({
        id: crypto.randomUUID(),
        type: 'VALIDATE_FILE',
        file,
      });
      setPayloadValidado(payload);
      setConfirmRestoreOpen(true);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao ler arquivo de backup.');
    }
  };

  const confirmarRestauracao = async () => {
    if (!payloadValidado || restoring) return;
    setRestoring(true);
    setErro(null);
    try {
      const resumo = await runBackupWorker<BackupResumo>({
        id: crypto.randomUUID(),
        type: 'RESTORE',
        payload: payloadValidado,
      });
      setConfirmRestoreOpen(false);
      setPayloadValidado(null);
      setMensagem(
        `Backup restaurado com sucesso! Empresas: ${resumo.empresas}, Terceiros: ${resumo.terceiros}, Títulos: ${resumo.titulos}, Parcelas: ${resumo.parcelas}, Baixas: ${resumo.baixas}. Ponto de restauração automático criado.`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao restaurar backup.');
    } finally {
      setRestoring(false);
    }
  };

  const confirmarReversao = async () => {
    if (restoring) return;
    setRestoring(true);
    setErro(null);
    try {
      const ok = await reverterPontoRestauracao();
      setConfirmRevertOpen(false);
      setMensagem(
        ok
          ? 'Estado anterior restaurado a partir do ponto de restauração automático.'
          : 'Nenhum ponto de restauração automático disponível.',
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao reverter ponto de restauração.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Backup e Restauração Local (JSON)
        </h1>
        <p className="text-sm text-slate-600">
          Exporte cópias de segurança assinadas com checksum SHA-256 para a pasta Downloads do seu computador.
        </p>
        {typeof ultimoBackupMeta?.valor === 'string' && (
          <p className="mt-1 text-xs text-emerald-700">
            Último backup realizado em: {new Date(ultimoBackupMeta.valor).toLocaleString('pt-BR')}
          </p>
        )}
      </div>

      {erro && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {erro}
        </div>
      )}
      {mensagem && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {mensagem}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Exportar */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Exportar Backup</h2>
          <p className="text-xs text-slate-600">
            <strong>Backup Completo</strong> inclui toda a base do PDF (até 167k terceiros).{' '}
            <strong>Backup Rápido</strong> exporta empresas, movimentos, baixas e terceiros utilizados/manuais (arquivo bem menor).
          </p>

          {exportando && (
            <div className="space-y-1">
              <div className="text-xs text-slate-600">Gerando arquivo... {progresso}%</div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${progresso}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exportando}
              onClick={() => handleExportar('COMPLETO')}
              className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Backup Completo (.json)
            </button>
            <button
              type="button"
              disabled={exportando}
              onClick={() => handleExportar('RAPIDO')}
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Backup Rápido (.json)
            </button>
          </div>
        </div>

        {/* Restaurar */}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Restaurar Backup</h2>
          <p className="text-xs text-slate-600">
            O arquivo é validado integralmente pelo checksum SHA-256 antes de gravar no IndexedDB, criando um ponto de restauração automático.
          </p>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700">
            <Upload className="h-4 w-4" />
            Selecionar arquivo de backup (.json)
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                handleSelecionarArquivo(file);
              }}
            />
          </label>

          {pontoAuto && (
            <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-4 w-4" />
                Ponto de restauração automático disponível
              </div>
              <div>
                Salvo antes da última restauração em{' '}
                {new Date(pontoAuto.criadoEm).toLocaleString('pt-BR')}.
              </div>
              <button
                type="button"
                onClick={() => setConfirmRevertOpen(true)}
                className="inline-flex items-center gap-1 rounded border border-amber-400 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Desfazer última restauração
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmRestoreOpen && Boolean(payloadValidado)}
        title="Confirmar restauração de backup"
        variant="primary"
        loading={restoring}
        confirmLabel="Restaurar agora"
        message={
          payloadValidado
            ? `Arquivo íntegro (SHA-256 validado, modo ${payloadValidado.modo}).\nEmpresas: ${payloadValidado.data.empresas.length} | Terceiros: ${payloadValidado.data.terceiros.length} | Títulos: ${payloadValidado.data.titulos.length} | Baixas: ${payloadValidado.data.baixas.length}.\nUm ponto de restauração automático será salvo antes de substituir os dados atuais.`
            : ''
        }
        onConfirm={confirmarRestauracao}
        onCancel={() => {
          setConfirmRestoreOpen(false);
          setPayloadValidado(null);
        }}
      />

      <ConfirmDialog
        open={confirmRevertOpen}
        title="Reverter para ponto de restauração automático"
        confirmLabel="Reverter dados"
        loading={restoring}
        message="Deseja restaurar os dados locais exatamente como estavam antes da última importação de backup?"
        onConfirm={confirmarReversao}
        onCancel={() => setConfirmRevertOpen(false)}
      />
    </div>
  );
}
