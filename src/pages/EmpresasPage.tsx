import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Edit2, Plus, Search, ArrowRightLeft } from 'lucide-react';
import type { Empresa } from '../types/domain';
import {
  atualizarEmpresa,
  criarEmpresa,
  listarEmpresas,
  listarLancamentosSemEmpresa,
  setEmpresaAtivaId,
  vincularLancamentosSemEmpresa,
} from '../services/empresasService';
import { formatCentsToBRL } from '../utils/money';
import { formatDateBR } from '../utils/dates';

interface EmpresasPageProps {
  empresaAtivaId: string | null;
}

export function EmpresasPage({ empresaAtivaId }: EmpresasPageProps) {
  const [aba, setAba] = useState<'cadastro' | 'legados'>('cadastro');
  const [filtro, setFiltro] = useState('');
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [razaoSocial, setRazaoSocial] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [ativo, setAtivo] = useState<0 | 1>(1);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [empresaDestinoId, setEmpresaDestinoId] = useState('');

  const empresas = useLiveQuery(() => listarEmpresas(filtro), [filtro], []);
  const todasEmpresas = useLiveQuery(() => listarEmpresas(''), [], []);
  const legados = useLiveQuery(() => listarLancamentosSemEmpresa(), [], []);

  const limparForm = () => {
    setEditandoId(null);
    setCodigo('');
    setRazaoSocial('');
    setCnpj('');
    setAtivo(1);
    setErro(null);
  };

  const iniciarEdicao = (emp: Empresa) => {
    setEditandoId(emp.id);
    setCodigo(emp.codigo);
    setRazaoSocial(emp.razaoSocial);
    setCnpj(emp.cnpj ?? '');
    setAtivo(emp.ativo);
    setErro(null);
    setSucesso(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErro(null);
    setSucesso(null);
    try {
      if (editandoId) {
        await atualizarEmpresa(editandoId, { codigo, razaoSocial, cnpj, ativo });
        setSucesso('Empresa atualizada');
      } else {
        const criada = await criarEmpresa({ codigo, razaoSocial, cnpj, ativo });
        setSucesso(`Empresa "${criada.razaoSocial}" cadastrada`);
      }
      limparForm();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao salvar empresa');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVincularLegados = async () => {
    if (isSubmitting || !empresaDestinoId) return;
    setIsSubmitting(true);
    setErro(null);
    setSucesso(null);
    try {
      const qtd = await vincularLancamentosSemEmpresa(empresaDestinoId);
      setSucesso(`${qtd} lançamento(s) vinculado(s) à empresa selecionada`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao vincular lançamentos');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-[#171717]">
            Empresas
          </h1>
          <p className="mt-1 text-sm text-[#525252]">
            Cada empresa mantém movimentos, baixas e relatórios isolados
          </p>
        </div>

        <div className="flex rounded-lg border border-[#171717]/[0.1] bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setAba('cadastro')}
            className={`rounded-[6px] px-3 py-1.5 transition-colors duration-150 ${
              aba === 'cadastro'
                ? 'bg-[#0f5c4d] text-white'
                : 'text-[#525252] hover:bg-[#f4f4f5]'
            }`}
          >
            Cadastro de empresas
          </button>
          <button
            type="button"
            onClick={() => setAba('legados')}
            className={`rounded-[6px] px-3 py-1.5 transition-colors duration-150 ${
              aba === 'legados'
                ? 'bg-[#0f5c4d] text-white'
                : 'text-[#525252] hover:bg-[#f4f4f5]'
            }`}
          >
            Lançamentos anteriores ({legados.length})
          </button>
        </div>
      </div>

      {erro && (
        <div className="rounded-lg border border-[#dc2626]/20 bg-[#fef2f2] px-4 py-3 text-sm text-[#dc2626]">
          {erro}
        </div>
      )}
      {sucesso && (
        <div className="rounded-lg border border-[#16a34a]/20 bg-[#f0fdf4] px-4 py-3 text-sm text-[#15803d]">
          {sucesso}
        </div>
      )}

      {aba === 'cadastro' ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleSubmit}
            className="surface-card h-fit space-y-4 p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#171717]">
                {editandoId ? 'Editar empresa' : 'Nova empresa'}
              </h2>
              {editandoId && (
                <button
                  type="button"
                  onClick={limparForm}
                  className="text-xs text-[#525252] hover:underline"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Código único *
              </label>
              <input
                type="text"
                required
                placeholder="Ex: 001 ou DESING"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                className="field-control"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Razão social / Nome *
              </label>
              <input
                type="text"
                required
                placeholder="Ex: DESING"
                value={razaoSocial}
                onChange={(e) => setRazaoSocial(e.target.value)}
                className="field-control"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                CNPJ (opcional)
              </label>
              <input
                type="text"
                placeholder="00.000.000/0000-00"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="field-control"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Situação
              </label>
              <select
                value={ativo}
                onChange={(e) => setAtivo(Number(e.target.value) as 0 | 1)}
                className="field-control"
              >
                <option value={1}>Ativa</option>
                <option value={0}>Inativa</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary w-full"
            >
              <Plus strokeWidth={1.5} className="h-4 w-4" />
              {isSubmitting
                ? 'Salvando...'
                : editandoId
                  ? 'Salvar alterações'
                  : 'Cadastrar empresa'}
            </button>
          </form>

          <div className="surface-card overflow-hidden lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#171717]/[0.08] p-4">
              <div className="relative min-w-[220px] flex-1">
                <Search
                  strokeWidth={1.5}
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]"
                />
                <input
                  type="text"
                  placeholder="Buscar por código, nome ou CNPJ"
                  value={filtro}
                  onChange={(e) => setFiltro(e.target.value)}
                  className="field-control pl-9"
                />
              </div>
              <span className="font-mono text-xs tabular-nums text-[#737373]">
                {empresas.length} empresa(s)
              </span>
            </div>

            {empresas.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#737373]">
                Nenhuma empresa cadastrada
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#fafafa] text-[#525252]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Código</th>
                      <th className="px-4 py-3 font-medium">Empresa</th>
                      <th className="px-4 py-3 font-medium">CNPJ</th>
                      <th className="px-4 py-3 font-medium">Situação</th>
                      <th className="px-4 py-3 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#171717]/[0.06]">
                    {empresas.map((emp) => {
                      const selecionada = emp.id === empresaAtivaId;
                      return (
                        <tr
                          key={emp.id}
                          className={`transition-colors duration-150 ${
                            selecionada ? 'bg-[#eef5f3]/60' : 'hover:bg-[#fafafa]'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono font-medium text-[#171717]">
                            {emp.codigo}
                          </td>
                          <td className="px-4 py-3 font-medium text-[#171717]">
                            {emp.razaoSocial}
                          </td>
                          <td className="px-4 py-3 font-mono text-[#525252]">
                            {emp.cnpj || '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium ${
                                emp.ativo === 1
                                  ? 'border-[#16a34a]/20 bg-[#f0fdf4] text-[#15803d]'
                                  : 'border-[#171717]/[0.08] bg-[#f4f4f5] text-[#737373]'
                              }`}
                            >
                              {emp.ativo === 1 ? 'Ativa' : 'Inativa'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEmpresaAtivaId(emp.id)}
                                className={
                                  selecionada
                                    ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0f5c4d] px-3 py-1.5 text-xs font-medium text-white'
                                    : 'inline-flex items-center gap-1.5 rounded-lg border border-[#171717]/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] transition-colors duration-150 hover:bg-[#f4f4f5]'
                                }
                              >
                                <Check strokeWidth={1.5} className="h-4 w-4" />
                                {selecionada ? 'Selecionada' : 'Trabalhar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => iniciarEdicao(emp)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#171717]/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#525252] transition-colors duration-150 hover:bg-[#f4f4f5] hover:text-[#171717]"
                              >
                                <Edit2 strokeWidth={1.5} className="h-4 w-4" />
                                Editar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="surface-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-medium text-[#171717]">
                Lançamentos anteriores sem vínculo de empresa
              </h2>
              <p className="mt-1 text-xs text-[#525252]">
                Registros legados ficam isolados aqui até serem vinculados
              </p>
            </div>
            {legados.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={empresaDestinoId}
                  onChange={(e) => setEmpresaDestinoId(e.target.value)}
                  className="field-control w-auto min-w-[240px]"
                >
                  <option value="">Selecione empresa destino</option>
                  {todasEmpresas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.codigo} — {e.razaoSocial}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isSubmitting || !empresaDestinoId}
                  onClick={handleVincularLegados}
                  className="btn-primary"
                >
                  <ArrowRightLeft strokeWidth={1.5} className="h-4 w-4" />
                  Vincular todos ({legados.length})
                </button>
              </div>
            )}
          </div>

          {legados.length === 0 ? (
            <div className="rounded-lg border border-[#171717]/[0.08] bg-[#fafafa] p-6 text-center text-sm text-[#737373]">
              Nenhum lançamento sem empresa no banco local
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#fafafa] text-[#525252]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 font-medium">Fornecedor</th>
                    <th className="px-4 py-3 font-medium">NF</th>
                    <th className="px-4 py-3 font-medium">Emissão</th>
                    <th className="px-4 py-3 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#171717]/[0.06]">
                  {legados.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3">{l.tipo}</td>
                      <td className="px-4 py-3">
                        {l.terceiroCodigo} — {l.terceiroNomeSnapshot}
                      </td>
                      <td className="px-4 py-3 font-mono">{l.numeroNf}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatDateBR(l.dataEmissao)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatCentsToBRL(l.valorTotalCentavos)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
