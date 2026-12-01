import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  Landmark,
  FileText,
  RotateCcw,
  FileSpreadsheet,
  Wallet,
  BarChart3,
  DatabaseBackup,
  Activity,
  Menu,
  X,
  Sun,
  Moon,
} from 'lucide-react';
import type { Empresa } from '../../types/domain';
import { useTheme } from '../../hooks/useTheme';
import { ControlFinLogo } from '../ui/ControlFinLogo';

export type AppRoute =
  | 'dashboard'
  | 'empresas'
  | 'terceiros'
  | 'bancos'
  | 'duplicatas'
  | 'devolucoes'
  | 'importar-excel'
  | 'baixas'
  | 'relatorios'
  | 'backup'
  | 'diagnostico';

interface NavGroup {
  label: string;
  items: Array<{
    id: AppRoute;
    label: string;
    icon: typeof LayoutDashboard;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Visão geral',
    items: [{ id: 'dashboard', label: 'Painel inicial', icon: LayoutDashboard }],
  },
  {
    label: 'Movimentação',
    items: [
      { id: 'duplicatas', label: 'Duplicatas a pagar', icon: FileText },
      { id: 'devolucoes', label: 'Devoluções a receber', icon: RotateCcw },
      { id: 'baixas', label: 'Pagamentos e recebimentos', icon: Wallet },
      { id: 'importar-excel', label: 'Importação de Excel', icon: FileSpreadsheet },
      { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
    ],
  },
  {
    label: 'Base e segurança',
    items: [
      { id: 'terceiros', label: 'Cadastro de terceiros', icon: Users },
      { id: 'bancos', label: 'Cadastro de bancos', icon: Landmark },
      { id: 'empresas', label: 'Empresas', icon: Building2 },
      { id: 'backup', label: 'Backup e restauração', icon: DatabaseBackup },
      { id: 'diagnostico', label: 'Diagnóstico PWA', icon: Activity },
    ],
  },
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
  const { isDark, toggleTheme } = useTheme();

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
    <div className="min-h-screen bg-canvas text-ink">
      {/* Barra superior calma */}
      <header className="sticky top-0 z-30 h-14 border-b border-ink/[0.08] bg-surface">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Abrir menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg p-2 text-ink-2 transition-colors duration-150 hover:bg-raised lg:hidden"
            >
              {mobileMenuOpen ? (
                <X strokeWidth={1.5} className="h-4 w-4" />
              ) : (
                <Menu strokeWidth={1.5} className="h-4 w-4" />
              )}
            </button>
            <div className="flex items-center gap-3">
              <ControlFinLogo className="h-[22px] w-auto shrink-0" />
              <span className="hidden text-xs text-ink-3 sm:inline">
                Controle Financeiro Multiempresas
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <label
                htmlFor="empresa-ativa-select"
                className="hidden text-xs font-medium text-ink-2 sm:inline"
              >
                Empresa
              </label>
              <select
                id="empresa-ativa-select"
                aria-label="Selecionar empresa ativa"
                value={empresaAtiva?.id ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelectEmpresa(e.target.value);
                }}
                className="h-9 min-w-[200px] max-w-[320px] rounded-lg border border-ink/[0.14] bg-canvas px-3 text-xs font-medium text-ink transition-colors duration-150 focus:border-accent-text focus:bg-surface focus:outline-none focus:ring-1 focus:ring-accent-text"
              >
                {empresas.length === 0 ? (
                  <option value="">Cadastre uma empresa</option>
                ) : (
                  <>
                    {!empresaAtiva && (
                      <option value="">Selecione uma empresa</option>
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
              title="Processamento e armazenamento 100% local via IndexedDB"
              className="hidden items-center gap-2 text-xs text-ink-2 md:flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  online ? 'bg-success' : 'bg-warn'
                }`}
              />
              <span className="font-mono">
                {online ? 'Local • IndexedDB' : 'Offline • IndexedDB'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
              title={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ink/[0.12] bg-surface text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink focus:outline-none focus:ring-2 focus:ring-accent-text/20"
            >
              {isDark ? (
                <Sun strokeWidth={1.5} className="h-4 w-4" />
              ) : (
                <Moon strokeWidth={1.5} className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px]">
        {/* Sidebar agrupada em grade de 4px */}
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } fixed inset-y-0 left-0 top-14 z-20 w-64 shrink-0 border-r border-ink/[0.08] bg-surface p-4 lg:static lg:block lg:min-h-[calc(100vh-56px)]`}
        >
          <nav aria-label="Menu principal" className="space-y-6">
            {NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="px-3 pb-2 text-xs font-medium text-ink-3">
                  {group.label}
                </div>
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNav(item.id)}
                        className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors duration-150 ${
                          active
                            ? 'bg-accent-soft font-medium text-accent-text'
                            : 'text-ink-2 hover:bg-raised hover:text-ink'
                        }`}
                      >
                        <Icon
                          strokeWidth={1.5}
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-accent-text' : 'text-ink-3'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        {/* Conteúdo principal */}
        <main className="min-w-0 flex-1 p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
