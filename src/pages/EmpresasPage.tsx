import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Building2, Check, Edit2, Plus, Search, ArrowRightLeft } from 'lucide-react';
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
        setSucesso('Empresa atualizada com sucesso.');
      } else {
        const criada = await criarEmpresa({ codigo, razaoSocial, cnpj, ativo });
        setSucesso(`Empresa "${criada.razaoSocial}" cadastrada e pronta para uso.`);
      }
      limparForm();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao salvar empresa.');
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
      setSucesso(`${qtd} lançamento(s) vinculado(s) com sucesso à empresa selecionada.`);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao vincular lançamentos.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Empresas (Multiempresas)</h1>
          <p className="text-sm text-slate-600">
            Cada empresa possui movimentos, baixas e relatórios 100% isolados.
          </p>
        </div>

        <div className="flex rounded-md border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setAba('cadastro')}
            className={`rounded px-3 py-1.5 ${
              aba === 'cadastro' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Cadastro de Empresas
          </button>
          <button
            type="button"
            onClick={() => setAba('legados')}
            className={`rounded px-3 py-1.5 ${
              aba === 'legados' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Lançamentos anteriores ({legados.length})
          </button>
        </div>
      </div>

      {erro && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {erro}
        </div>
      )}
      {sucesso && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {sucesso}
        </div>
      )}

      {aba === 'cadastro' ? (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Formulário */}
          <form
            onSubmit={handleSubmit}
            className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editandoId ? 'Editar Empresa' : 'Nova Empresa'}
              </h2>
              {editandoId && (
                <button
                  type="button"
                  onClick={limparForm}
                  className="text-xs text-slate-500 hover:underline"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Código único *
              </label>
              <input
                type="text"
                required
                placeholder="Ex: 001 ou DESING"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Razão social / Nome *
              </label>
              <input
                type="text"
                required
                placeholder="Ex: DESING"
                value={razaoSocial}
                onChange={(e) => setRazaoSocial(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                CNPJ (opcional)
              </label>
              <input
                type="text"
                placeholder="00.000.000/0000-00"
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Situação</label>
              <select
                value={ativo}
                onChange={(e) => setAtivo(Number(e.target.value) as 0 | 1)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value={1}>Ativa</option>
                <option value={0}>Inativa</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {isSubmitting
                ? 'Salvando...'
                : editandoId
                  ? 'Salvar Alterações'
                  : 'Cadastrar Empresa'}
            </button>
          </form>

          {/* Lista de empresas */}
          <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Consultar por código, razão social ou CNPJ..."
                  value={filtro}
                  onChange={(e) => setFiltro(e.target.value)}
                  className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <span className="text-xs text-slate-500">
                {empresas.length} empresa(s)
              </span>
            </div>

            {empresas.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Nenhuma empresa cadastrada ainda. Cadastre ao lado (ex.: DESING e MERCADÃO).
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Código</th>
                      <th className="px-4 py-2.5 font-medium">Empresa</th>
                      <th className="px-4 py-2.5 font-medium">CNPJ</th>
                      <th className="px-4 py-2.5 font-medium">Situação</th>
                      <th className="px-4 py-2.5 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {empresas.map((emp) => {
                      const selecionada = emp.id === empresaAtivaId;
                      return (
                        <tr
                          key={emp.id}
                          className={selecionada ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {emp.codigo}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            <div className="flex items-center gap-2">
                              <Building2 className="h-3.5 w-3.5 text-slate-400" />
                              <span>{emp.razaoSocial}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-600">
                            {emp.cnpj || '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                emp.ativo === 1
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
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
                                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                                  selecionada
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                                {selecionada ? 'Selecionada' : 'Trabalhar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => iniciarEdicao(emp)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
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
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Lançamentos anteriores sem vínculo de empresa
              </h2>
              <p className="text-xs text-slate-600">
                Registros legados que não pertencem a nenhuma empresa ficam isolados aqui até serem vinculados.
              </p>
            </div>
            {legados.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={empresaDestinoId}
                  onChange={(e) => setEmpresaDestinoId(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">Selecione empresa destino...</option>
                  {empresas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.codigo} — {e.razaoSocial}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isSubmitting || !empresaDestinoId}
                  onClick={handleVincularLegados}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Vincular todos ({legados.length})
                </button>
              </div>
            )}
          </div>

          {legados.length === 0 ? (
            <div className="rounded border border-slate-100 bg-slate-50 p-6 text-center text-sm text-slate-500">
              Não há lançamentos sem empresa no banco local.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Fornecedor</th>
                    <th className="px-3 py-2">NF</th>
                    <th className="px-3 py-2">Emissão</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {legados.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2">{l.tipo}</td>
                      <td className="px-3 py-2">
                        {l.terceiroCodigo} — {l.terceiroNomeSnapshot}
                      </td>
                      <td className="px-3 py-2 font-mono">{l.numeroNf}</td>
                      <td className="px-3 py-2">{formatDateBR(l.dataEmissao)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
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
