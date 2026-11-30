import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle } from 'lucide-react';
import { db, verifyDatabaseHealth } from './db/database';
import { setEmpresaAtivaId } from './services/empresasService';
import { logSistema } from './services/logger';
import { AppShell, type AppRoute } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { EmpresasPage } from './pages/EmpresasPage';
import { TerceirosPage } from './pages/TerceirosPage';
import { TitulosPage } from './pages/TitulosPage';
import { BaixasPage } from './pages/BaixasPage';
import { ImportacaoExcelPage } from './pages/ImportacaoExcelPage';
import { RelatoriosPage } from './pages/RelatoriosPage';
import { BackupPage } from './pages/BackupPage';
import { DiagnosticoPage } from './pages/DiagnosticoPage';

export function App() {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [dbHealth, setDbHealth] = useState<{
    checked: boolean;
    ok: boolean;
    error?: string;
  }>({ checked: false, ok: true });

  useEffect(() => {
    let active = true;
    verifyDatabaseHealth().then((res) => {
      if (!active) return;
      setDbHealth({ checked: true, ok: res.ok, error: res.error });
      if (!res.ok && res.error) {
        logSistema('ERROR', 'boot', 'Falha na validação do IndexedDB', res.error);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const empresas = useLiveQuery(
    () => db.empresas.orderBy('codigo').toArray(),
    [],
    [],
  );

  const empresaAtivaMeta = useLiveQuery(
    () => db.meta.get('empresaAtivaId'),
    [],
    undefined,
  );

  const empresaAtivaId =
    typeof empresaAtivaMeta?.valor === 'string' ? empresaAtivaMeta.valor : null;
  const empresaAtiva =
    empresas.find((e) => e.id === empresaAtivaId) ?? null;

  const handleSelectEmpresa = async (id: string) => {
    await setEmpresaAtivaId(id);
  };

  if (!dbHealth.checked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-4 text-sm text-slate-700 shadow-sm">
          Validando integridade do banco de dados local...
        </div>
      </div>
    );
  }

  if (!dbHealth.ok) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-lg border border-rose-200 bg-white p-6 shadow-md">
          <div className="flex items-center gap-2 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-semibold">
              Erro ao acessar o banco local (IndexedDB)
            </h1>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {dbHealth.error ||
              'Não foi possível abrir o armazenamento local do navegador. Verifique o espaço em disco ou se o navegador não está em modo anônimo restrito.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      activeRoute={route}
      onNavigate={setRoute}
      empresas={empresas}
      empresaAtiva={empresaAtiva}
      onSelectEmpresa={handleSelectEmpresa}
    >
      {route === 'dashboard' && (
        <DashboardPage empresaAtiva={empresaAtiva} onNavigate={setRoute} />
      )}
      {route === 'empresas' && <EmpresasPage empresaAtivaId={empresaAtiva?.id ?? null} />}
      {route === 'terceiros' && <TerceirosPage />}
      {route === 'duplicatas' && (
        <TitulosPage tipo="PAGAR" empresaAtiva={empresaAtiva} />
      )}
      {route === 'devolucoes' && (
        <TitulosPage tipo="RECEBER" empresaAtiva={empresaAtiva} />
      )}
      {route === 'baixas' && <BaixasPage empresaAtiva={empresaAtiva} />}
      {route === 'importar-excel' && (
        <ImportacaoExcelPage empresas={empresas} empresaAtiva={empresaAtiva} />
      )}
      {route === 'relatorios' && <RelatoriosPage empresaAtiva={empresaAtiva} />}
      {route === 'backup' && <BackupPage />}
      {route === 'diagnostico' && <DiagnosticoPage />}
    </AppShell>
  );
}

export default App;
