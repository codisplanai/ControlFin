import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  FileText,
  RotateCcw,
  FileSpreadsheet,
  Wallet,
  BarChart3,
  DatabaseBackup,
  Activity,
  ShieldCheck,
  WifiOff,
  Menu,
  X,
} from 'lucide-react';
import type { Empresa } from '../../types/domain';

export type AppRoute =
  | 'dashboard'
  | 'empresas'
  | 'terceiros'
  | 'duplicatas'
  | 'devolucoes'
  | 'importar-excel'
  | 'baixas'
  | 'relatorios'
  | 'backup'
  | 'diagnostico';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Painel Inicial', icon: LayoutDashboard },
  { id: 'empresas', label: 'Empresas', icon: Building2 },
  { id: 'terceiros', label: 'Cadastro de Terceiros', icon: Users },
  { id: 'duplicatas', label: 'Duplicatas a Pagar', icon: FileText },
  { id: 'devolucoes', label: 'Devoluções a Receber', icon: RotateCcw },
  { id: 'importar-excel', label: 'Importação de Excel', icon: FileSpreadsheet },
  { id: 'baixas', label: 'Pagamentos e Recebimentos', icon: Wallet },
  { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { id: 'backup', label: 'Backup e Restauração', icon: DatabaseBackup },
  { id: 'diagnostico', label: 'Diagnóstico PWA', icon: Activity },
];

interface AppShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  empresas: Empresa[];
  empresaAtiva: Empresa | null;
  onSelectEmpresa: (empresaId: string) => void;
  children: ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigate,
  empresas,
  empresaAtiva,
  onSelectEmpresa,
  children,
}: AppShellProps) {
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleNav = (route: AppRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Cabeçalho fixo no topo */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-900 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Abrir menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded p-1.5 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">
                Controle Financeiro Multiempresas
              </div>
              <div className="text-[11px] text-slate-400">
                {empresaAtiva ? (
                  <span>
                    Empresa ativa:{' '}
                    <strong className="text-emerald-400">
                      {empresaAtiva.codigo} — {empresaAtiva.razaoSocial}
                    </strong>
                  </span>
                ) : (
                  <span className="text-amber-300">
                    Nenhuma empresa selecionada
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="empresa-ativa-select"
                className="text-xs font-medium text-slate-300"
              >
                Empresa:
              </label>
              <select
                id="empresa-ativa-select"
                aria-label="Selecionar empresa ativa"
                value={empresaAtiva?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelectEmpresa(e.target.value);
                }}
                className="min-w-[220px] rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white focus:border-emerald-400 focus:outline-none"
              >
                {empresas.length === 0 ? (
                  <option value="">Cadastre uma empresa</option>
                ) : (
                  <>
                    {!empresaAtiva && (
                      <option value="">Selecione uma empresa...</option>
                    )}
                    {empresas.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.codigo} — {emp.razaoSocial}
                        {emp.ativo === 0 ? ' (Inativa)' : ''}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>

            <div
              title="Todo processamento e armazenamento ocorre localmente neste computador via IndexedDB."
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                online
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/40 bg-amber-500/20 text-amber-200'
              }`}
            >
              {online ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span>
                {online
                  ? 'Modo Local / Offline • Salvo no dispositivo'
                  : 'Sem internet • Operando 100% Offline'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Menu lateral */}
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } fixed inset-y-0 left-0 top-[57px] z-20 w-64 shrink-0 border-r border-slate-200 bg-white p-3 lg:static lg:block lg:min-h-[calc(100vh-57px)]`}
        >
          <nav aria-label="Menu principal" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                    active
                      ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Área principal */}
        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

