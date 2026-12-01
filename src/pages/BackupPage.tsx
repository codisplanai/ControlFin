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
      reject(new Error(err.message || 'Falha no Web Worker de backup'));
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
        `Backup ${modo} exportado (${res.filename}). Checksum SHA-256: ${res.checksumSha256.slice(0, 16)} — Empresas: ${res.resumo.empresas}, Terceiros: ${res.resumo.terceiros}, Bancos: ${res.resumo.bancos}, Títulos: ${res.resumo.titulos}, Baixas: ${res.resumo.baixas}`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao gerar backup');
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
      setErro(err instanceof Error ? err.message : 'Erro ao ler arquivo de backup');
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
        `Backup restaurado: ${resumo.empresas} empresa(s), ${resumo.terceiros} terceiro(s), ${resumo.bancos} banco(s), ${resumo.titulos} título(s), ${resumo.parcelas} parcela(s), ${resumo.baixas} baixa(s). Ponto de restauração automático criado.`,
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao restaurar backup');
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
          ? 'Estado anterior restaurado a partir do ponto automático'
          : 'Nenhum ponto de restauração automático disponível',
      );
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao reverter ponto de restauração');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-medium leading-[1.15] text-ink">
          Backup e restauração
        </h1>
        <p className="mt-1 text-sm text-ink-2">
          Cópias locais em JSON assinadas com checksum SHA-256
        </p>
        {typeof ultimoBackupMeta?.valor === 'string' && (
          <p className="mt-2 font-mono text-xs text-accent-text">
            Último backup: {new Date(ultimoBackupMeta.valor).toLocaleString('pt-BR')}
          </p>
        )}
      </div>

      {erro && (
        <div className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger-text">
          {erro}
        </div>
      )}
      {mensagem && (
        <div className="rounded-lg border border-success/20 bg-success-soft px-4 py-3 text-sm text-success-text">
          {mensagem}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="surface-card space-y-4 p-6">
          <h2 className="text-sm font-medium text-ink">Exportar backup</h2>
          <p className="text-xs leading-relaxed text-ink-2">
            O backup completo inclui toda a base de terceiros do PDF e bancos. O backup rápido exporta empresas, bancos, movimentos, baixas e apenas os terceiros utilizados ou manuais.
          </p>

          {exportando && (
            <div className="space-y-2">
              <div className="text-xs tabular-nums text-ink-2">
                Gerando arquivo: {progresso}%
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-raised">
                <div
                  className="h-full bg-accent-text transition-[width] duration-150"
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
              className="btn-primary text-xs"
            >
              <Download strokeWidth={1.5} className="h-4 w-4" />
              Backup completo (.json)
            </button>
            <button
              type="button"
              disabled={exportando}
              onClick={() => handleExportar('RAPIDO')}
              className="btn-secondary text-xs"
            >
              <Download strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
              Backup rápido (.json)
            </button>
          </div>
        </div>

        <div className="surface-card space-y-4 p-6">
          <h2 className="text-sm font-medium text-ink">Restaurar backup</h2>
          <p className="text-xs leading-relaxed text-ink-2">
            A integridade do SHA-256 é validada antes de gravar no IndexedDB, criando um ponto de restauração automático.
          </p>

          <label className="btn-secondary inline-flex cursor-pointer text-xs">
            <Upload strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
            Selecionar arquivo (.json)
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
            <div className="space-y-2 rounded-lg border border-warn/25 bg-warn-soft p-4 text-xs text-warn-text">
              <div className="flex items-center gap-2 font-medium">
                <ShieldAlert strokeWidth={1.5} className="h-4 w-4 shrink-0" />
                Ponto de restauração automático disponível
              </div>
              <div>
                Salvo em {new Date(pontoAuto.criadoEm).toLocaleString('pt-BR')}
              </div>
              <button
                type="button"
                onClick={() => setConfirmRevertOpen(true)}
                className="btn-secondary text-xs"
              >
                <RotateCcw strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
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
            ? `Arquivo íntegro (SHA-256 validado, modo ${payloadValidado.modo}).\nEmpresas: ${payloadValidado.data.empresas.length} | Terceiros: ${payloadValidado.data.terceiros.length} | Bancos: ${payloadValidado.data.bancos?.length ?? 0} | Títulos: ${payloadValidado.data.titulos.length} | Baixas: ${payloadValidado.data.baixas.length}.\nUm ponto de restauração automático será salvo antes de substituir os dados atuais.`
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
