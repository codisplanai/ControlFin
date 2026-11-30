import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import { db, requestPersistentStorage, verifyDatabaseHealth } from '../db/database';
import { limparLogsSistema, listarLogsSistema } from '../services/logger';

export function DiagnosticoPage() {
  const [swStatus, setSwStatus] = useState<string>('Verificando...');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [healthOk, setHealthOk] = useState<boolean | null>(null);

  const counts = useLiveQuery(async () => {
    const [empresas, terceiros, titulos, parcelas, baixas] = await Promise.all([
      db.empresas.count(),
      db.terceiros.count(),
      db.titulos.count(),
      db.parcelas.count(),
      db.baixas.count(),
    ]);
    return { empresas, terceiros, titulos, parcelas, baixas };
  }, []);

  const logs = useLiveQuery(() => listarLogsSistema(100), [], []);

  const refreshDiagnostics = async () => {
    const health = await verifyDatabaseHealth();
    setHealthOk(health.ok);
    setPersisted(health.persisted);

    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      setEstimate({ usage: est.usage ?? 0, quota: est.quota ?? 0 });
    }

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        setSwStatus('Não registrado (modo dev ou aguardando instalação)');
      } else if (reg.active) {
        setSwStatus('Ativo e pronto para operação offline');
      } else if (reg.installing) {
        setSwStatus('Instalando cache offline');
      } else {
        setSwStatus('Registrado');
      }
    } else {
      setSwStatus('Service Worker não suportado neste navegador');
    }
  };

  useEffect(() => {
    refreshDiagnostics();
  }, []);

  const handleRequestPersist = async () => {
    const granted = await requestPersistentStorage();
    setPersisted(granted);
  };

  const handleExportLogs = () => {
    const payload = JSON.stringify(
      {
        exportadoEm: new Date().toISOString(),
        userAgent: navigator.userAgent,
        swStatus,
        persisted,
        estimate,
        counts,
        logs,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `controlfin-diagnostico-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatMB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-[#171717]">
            Diagnóstico do PWA
          </h1>
          <p className="mt-1 text-sm text-[#525252]">
            Armazenamento persistente, Service Worker e integridade do IndexedDB
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={refreshDiagnostics}
            className="btn-secondary text-xs"
          >
            <RefreshCw strokeWidth={1.5} className="h-4 w-4 text-[#525252]" />
            Reverificar
          </button>
          <button
            type="button"
            onClick={handleExportLogs}
            className="btn-primary text-xs"
          >
            <Download strokeWidth={1.5} className="h-4 w-4" />
            Exportar diagnóstico
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="surface-card space-y-2 p-4">
          <div className="text-xs font-medium text-[#737373]">
            Service Worker (offline)
          </div>
          <div className="text-sm font-medium text-[#171717]">{swStatus}</div>
        </div>

        <div className="surface-card space-y-2 p-4">
          <div className="text-xs font-medium text-[#737373]">
            Persistência (storage.persist)
          </div>
          <div className="text-sm font-medium text-[#171717]">
            {persisted === true
              ? 'Ativada — protegida contra limpeza automática'
              : persisted === false
                ? 'Não concedida automaticamente'
                : 'Indisponível neste contexto'}
          </div>
          {persisted === false && (
            <button
              type="button"
              onClick={handleRequestPersist}
              className="btn-secondary mt-2 text-xs"
            >
              Solicitar persistência
            </button>
          )}
        </div>

        <div className="surface-card space-y-2 p-4">
          <div className="text-xs font-medium text-[#737373]">
            IndexedDB e espaço em disco
          </div>
          <div className="text-sm font-medium text-[#171717]">
            Integridade: {healthOk ? 'OK' : 'Verificando'}
          </div>
          {estimate && (
            <div className="font-mono text-xs tabular-nums text-[#525252]">
              Uso: {formatMB(estimate.usage)} / Cota: {formatMB(estimate.quota)}
            </div>
          )}
        </div>
      </div>

      {counts && (
        <div className="surface-card p-6">
          <h2 className="mb-4 text-sm font-medium text-[#171717]">
            Registros armazenados localmente
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Stat label="Empresas" val={counts.empresas} />
            <Stat label="Terceiros" val={counts.terceiros} />
            <Stat label="Títulos / NFs" val={counts.titulos} />
            <Stat label="Parcelas" val={counts.parcelas} />
            <Stat label="Baixas / Estornos" val={counts.baixas} />
          </div>
        </div>
      )}

      <div className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#171717]/[0.08] px-6 py-4">
          <h2 className="text-sm font-medium text-[#171717]">
            Logs técnicos locais ({logs.length})
          </h2>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => limparLogsSistema()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#dc2626] hover:underline"
            >
              <Trash2 strokeWidth={1.5} className="h-4 w-4" />
              Limpar logs
            </button>
          )}
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#737373]">
            Nenhum erro ou evento registrado
          </div>
        ) : (
          <div className="max-h-72 divide-y divide-[#171717]/[0.06] overflow-y-auto text-xs">
            {logs.map((l) => (
              <div key={l.id} className="px-6 py-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-medium text-[#171717]">
                    [{l.nivel}] {l.modulo}
                  </span>
                  <span className="font-mono text-[#737373]">
                    {new Date(l.criadoEm).toLocaleString('pt-BR')}
                  </span>
                </div>
                <div className="mt-1 text-[#525252]">{l.mensagem}</div>
                {l.detalhes && (
                  <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[#fafafa] p-2 font-mono text-xs text-[#737373]">
                    {l.detalhes}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, val }: { label: string; val: number }) {
  return (
    <div className="rounded-lg border border-[#171717]/[0.08] bg-[#fafafa] p-4">
      <div className="text-xs text-[#525252]">{label}</div>
      <div className="mt-2 text-2xl font-medium leading-none tabular-nums text-[#171717]">
        {val.toLocaleString('pt-BR')}
      </div>
    </div>
  );
}
