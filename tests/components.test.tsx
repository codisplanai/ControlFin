import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { db } from '../src/db/database';
import { salvarTerceiroManual } from '../src/services/terceirosService';
import { TerceiroCombobox } from '../src/components/ui/TerceiroCombobox';
import { BancoCombobox } from '../src/components/ui/BancoCombobox';
import { ConfirmDialog } from '../src/components/ui/ConfirmDialog';
import { RelatoriosPage } from '../src/pages/RelatoriosPage';
import { ImportacaoExcelPage } from '../src/pages/ImportacaoExcelPage';
import { AppShell } from '../src/components/layout/AppShell';
import { THEME_STORAGE_KEY } from '../src/hooks/useTheme';
import { criarEmpresa } from '../src/services/empresasService';
import { alternarAtivoBanco, salvarBancoManual } from '../src/services/bancosService';

describe('UI primitives', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await salvarTerceiroManual({
      codigo: '018902',
      razaoSocial: 'BANCO DO BRASIL S.A.',
      documentoOriginal: '00.000.000/0001-91',
    });
  });

  it('selects supplier via keyboard navigation on TerceiroCombobox', async () => {
    const onSelect = vi.fn();
    render(<TerceiroCombobox value={null} onSelect={onSelect} />);
    const input = screen.getByPlaceholderText(/buscar por código, nome ou cnpj/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '018902' } });

    await waitFor(() => {
      expect(screen.getByText(/BANCO DO BRASIL S\.A\./i)).toBeInTheDocument();
    });

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].codigo).toBe('018902');
  });

  it('locks ConfirmDialog button while loading to prevent double clicks', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <ConfirmDialog
        open={true}
        title="Confirmar cancelamento"
        message="Deseja cancelar esta nota?"
        confirmLabel="Confirmar"
        loading={false}
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Confirmar' });
    fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmDialog
        open={true}
        title="Confirmar cancelamento"
        message="Deseja cancelar esta nota?"
        confirmLabel="Confirmar"
        loading={true}
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /processando/i })).toBeDisabled();
  });

  it('clears previous-company report and syncs ImportacaoExcelPage when active company changes', async () => {
    const e1 = await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' });
    const e2 = await criarEmpresa({ codigo: '002', razaoSocial: 'MERCADÃO' });

    const { rerender, unmount } = render(<RelatoriosPage empresaAtiva={e1} />);
    fireEvent.click(screen.getByRole('button', { name: /Gerar Relatório/i }));
    await waitFor(() => {
      expect(screen.getByText(/Total geral:/i)).toBeInTheDocument();
    });
    rerender(<RelatoriosPage empresaAtiva={e2} />);
    expect(screen.queryByText(/Total geral:/i)).not.toBeInTheDocument();
    unmount();

    const { rerender: rerenderImp } = render(
      <ImportacaoExcelPage empresas={[e1, e2]} empresaAtiva={e1} />,
    );
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe(e1.id);
    rerenderImp(<ImportacaoExcelPage empresas={[e1, e2]} empresaAtiva={e2} />);
    expect(select.value).toBe(e2.id);
  });

  it('renders ControlFin vector logo and toggles dark mode with persistence', () => {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');

    const { unmount } = render(
      <AppShell
        activeRoute="dashboard"
        onNavigate={() => {}}
        empresas={[]}
        empresaAtiva={null}
        onSelectEmpresa={() => {}}
      >
        <div>Conteudo</div>
      </AppShell>,
    );

    expect(screen.getByRole('img', { name: 'ControlFin' })).toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: /Ativar modo escuro/i });
    fireEvent.click(toggle);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    const toggleLight = screen.getByRole('button', { name: /Ativar modo claro/i });
    fireEvent.click(toggleLight);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    unmount();
  });

  it('selects active bank via keyboard navigation on BancoCombobox and hides inactive banks', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    await salvarBancoManual({ acesso: '11048', nomeConta: 'Banco Itau' });
    await alternarAtivoBanco('11048');

    const onSelect = vi.fn();
    render(<BancoCombobox value={null} onSelect={onSelect} />);
    const input = screen.getByPlaceholderText(/buscar por acesso ou nome/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '1104' } });

    await waitFor(() => {
      expect(screen.getByText(/BTG Pactual/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Banco Itau/i)).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].acesso).toBe('11040');
  });
});

