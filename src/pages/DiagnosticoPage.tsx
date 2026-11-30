import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Activity, CheckCircle2, Download, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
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
        setSwStatus('Ativo e pronto para operação 100% offline');
      } else if (reg.installing) {
        setSwStatus('Instalando cache offline...');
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Diagnóstico do PWA e Banco Local
          </h1>
          <p className="text-sm text-slate-600">
            Monitoramento de armazenamento persistente, Service Worker e integridade do IndexedDB.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={refreshDiagnostics}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reverificar
          </button>
          <button
            type="button"
            onClick={handleExportLogs}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar diagnóstico/logs
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Activity className="h-4 w-4 text-emerald-600" />
            Service Worker (PWA Offline)
          </div>
          <div className="text-sm font-medium text-slate-900">{swStatus}</div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Persistência Garantida (storage.persist)
          </div>
          <div className="text-sm font-medium text-slate-900">
            {persisted === true
              ? 'Ativada — navegador protegido contra limpeza automática'
              : persisted === false
                ? 'Não concedida automaticamente'
                : 'Indisponível neste contexto'}
          </div>
          {persisted === false && (
            <button
              type="button"
              onClick={handleRequestPersist}
              className="rounded border border-emerald-600 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
            >
              Solicitar persistência
            </button>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <HardDrive className="h-4 w-4 text-emerald-600" />
            Espaço IndexedDB & Saúde
          </div>
          <div className="text-sm font-medium text-slate-900">
            Integridade: {healthOk ? 'OK' : 'Verificando'}
          </div>
          {estimate && (
            <div className="text-xs text-slate-600">
              Uso: {formatMB(estimate.usage)} / Cota: {formatMB(estimate.quota)}
            </div>
          )}
        </div>
      </div>

      {counts && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">
            Registros armazenados localmente (IndexedDB)
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-center">
            <Stat label="Empresas" val={counts.empresas} />
            <Stat label="Terceiros" val={counts.terceiros} />
            <Stat label="Títulos / NFs" val={counts.titulos} />
            <Stat label="Parcelas" val={counts.parcelas} />
            <Stat label="Baixas / Estornos" val={counts.baixas} />
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Logs Técnicos Locais ({logs.length})
          </h2>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => limparLogsSistema()}
              className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpar logs
            </button>
          )}
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Nenhum erro ou evento técnico registrado.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {logs.map((l) => (
              <div key={l.id} className="px-4 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    [{l.nivel}] {l.modulo}
                  </span>
                  <span className="text-slate-400">
                    {new Date(l.criadoEm).toLocaleString('pt-BR')}
                  </span>
                </div>
                <div className="text-slate-700">{l.mensagem}</div>
                {l.detalhes && (
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-1.5 text-[11px] text-slate-500">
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
    <div className="rounded bg-slate-50 p-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
        {val.toLocaleString('pt-BR')}
      </div>
    </div>
  );
}

