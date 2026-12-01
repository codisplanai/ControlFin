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
import { BancosPage } from './pages/BancosPage';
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
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="surface-card px-5 py-3.5 text-sm text-ink-2">
          Validando banco local
        </div>
      </div>
    );
  }

  if (!dbHealth.ok) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="surface-card max-w-md border-danger/30 p-6">
          <div className="flex items-center gap-2 text-danger-text">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            <h1 className="text-base font-semibold text-ink">
              Erro ao acessar o banco local
            </h1>
          </div>
          <p className="mt-2 text-sm text-ink-2">
            {dbHealth.error ||
              'Não foi possível abrir o armazenamento local do navegador. Verifique o espaço em disco ou se a janela está em modo anônimo restrito.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-primary mt-4"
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
      {route === 'bancos' && <BancosPage />}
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
