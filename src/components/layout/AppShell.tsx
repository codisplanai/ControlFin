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
    <div className="min-h-screen bg-[#fafafa] text-[#171717]">
      {/* Barra superior calma */}
      <header className="sticky top-0 z-30 h-14 border-b border-[#171717]/[0.08] bg-white">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Abrir menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg p-2 text-[#525252] transition-colors duration-150 hover:bg-[#f4f4f5] lg:hidden"
            >
              {mobileMenuOpen ? (
                <X strokeWidth={1.5} className="h-4 w-4" />
              ) : (
                <Menu strokeWidth={1.5} className="h-4 w-4" />
              )}
            </button>
            <div className="flex items-baseline gap-3">
              <span className="text-base font-semibold text-[#171717]">
                ControlFin
              </span>
              <span className="hidden text-xs text-[#737373] sm:inline">
                Controle Financeiro Multiempresas
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <label
                htmlFor="empresa-ativa-select"
                className="hidden text-xs font-medium text-[#525252] sm:inline"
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
                className="h-9 min-w-[200px] max-w-[320px] rounded-lg border border-[#171717]/[0.14] bg-[#fafafa] px-3 text-xs font-medium text-[#171717] transition-colors duration-150 focus:border-[#0f5c4d] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0f5c4d]"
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
              className="hidden items-center gap-2 text-xs text-[#525252] md:flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  online ? 'bg-[#16a34a]' : 'bg-[#b45309]'
                }`}
              />
              <span className="font-mono">
                {online ? 'Local • IndexedDB' : 'Offline • IndexedDB'}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1440px]">
        {/* Sidebar agrupada em grade de 4px */}
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } fixed inset-y-0 left-0 top-14 z-20 w-64 shrink-0 border-r border-[#171717]/[0.08] bg-white p-4 lg:static lg:block lg:min-h-[calc(100vh-56px)]`}
        >
          <nav aria-label="Menu principal" className="space-y-6">
            {NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="px-3 pb-2 text-xs font-medium text-[#737373]">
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
                            ? 'bg-[#eef5f3] font-medium text-[#0f5c4d]'
                            : 'text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717]'
                        }`}
                      >
                        <Icon
                          strokeWidth={1.5}
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[#0f5c4d]' : 'text-[#737373]'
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
