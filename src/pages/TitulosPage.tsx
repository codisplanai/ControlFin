import { useEffect, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Edit2, History, Plus, Search, Trash2, Ban, X } from 'lucide-react';
import { db } from '../db/database';
import type {
  Baixa,
  Empresa,
  Parcela,
  StatusParcela,
  Terceiro,
  TipoMovimento,
} from '../types/domain';
import {
  atualizarTituloComParcelas,
  cancelarTitulo,
  criarTituloComParcelas,
  excluirTituloSemBaixas,
  listarParcelasDoTitulo,
  listarParcelasFiltradas,
  type ParcelaComTitulo,
  type ParcelaInput,
} from '../services/titulosService';
import { listarHistoricoParcela } from '../services/baixasService';
import { formatCentsToBRL, splitCentsEvenly, sumCents } from '../utils/money';
import { addMonthsISO, formatDateBR, todayISO } from '../utils/dates';
import { TerceiroCombobox } from '../components/ui/TerceiroCombobox';
import { MoneyInput } from '../components/ui/MoneyInput';
import { DateInput } from '../components/ui/DateInput';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

interface TitulosPageProps {
  tipo: TipoMovimento;
  empresaAtiva: Empresa | null;
}

export function TitulosPage({ tipo, empresaAtiva }: TitulosPageProps) {
  const isPagar = tipo === 'PAGAR';
  const tituloModulo = isPagar ? 'Duplicatas a Pagar' : 'Devoluções a Receber';
  const labelDoc = isPagar ? 'Duplicata / NF' : 'Devolução / NF';

  // Filtros e paginação
  const [termo, setTermo] = useState('');
  const [statusFiltro, setStatusFiltro] = useState<
    StatusParcela | 'TODAS' | 'PENDENTES' | 'VENCIDAS'
  >('TODAS');
  const [dataDe, setDataDe] = useState('');
  const [dataAte, setDataAte] = useState('');
  const [ordenarPor, setOrdenarPor] = useState<
    'vencimento_asc' | 'vencimento_desc' | 'valor_desc' | 'emissao_desc'
  >('vencimento_asc');
  const [pagina, setPagina] = useState(1);
  const pageSize = 50;

  // Formulário de lançamento / edição
  const [editandoTituloId, setEditandoTituloId] = useState<string | null>(null);
  const [terceiroSel, setTerceiroSel] = useState<Terceiro | null>(null);
  const [dataEmissao, setDataEmissao] = useState(todayISO());
  const [numeroNf, setNumeroNf] = useState('');
  const [valorTotalCentavos, setValorTotalCentavos] = useState(0);
  const [qtdParcelas, setQtdParcelas] = useState(1);
  const [parcelasForm, setParcelasForm] = useState<ParcelaInput[]>([
    { numeroFatura: '001/001', vencimento: addMonthsISO(todayISO(), 1), valorCentavos: 0 },
  ]);
  const [observacoes, setObservacoes] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [sucessoForm, setSucessoForm] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modais de cancelamento, exclusão e histórico
  const [cancelTarget, setCancelTarget] = useState<ParcelaComTitulo | null>(null);
  const [cancelMotivo, setCancelMotivo] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ParcelaComTitulo | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [historyModal, setHistoryModal] = useState<{
    item: ParcelaComTitulo;
    baixas: Baixa[];
  } | null>(null);

  useEffect(() => {
    setPagina(1);
    limparFormulario();
  }, [empresaAtiva?.id, tipo]);

  const listagem = useLiveQuery(
    () => {
      if (!empresaAtiva) return Promise.resolve({ itens: [], total: 0 });
      return listarParcelasFiltradas({
        empresaId: empresaAtiva.id,
        tipo,
        termo,
        status: statusFiltro,
        dataDe: dataDe || undefined,
        dataAte: dataAte || undefined,
        hojeISO: todayISO(),
        ordenarPor,
        pagina,
        tamanhoPagina: pageSize,
      });
    },
    [empresaAtiva?.id, tipo, termo, statusFiltro, dataDe, dataAte, ordenarPor, pagina],
    { itens: [], total: 0 },
  );

  const gerarParcelasAutomaticas = (
    total: number,
    qtd: number,
    baseDate: string,
  ) => {
    const safeQtd = Math.max(1, Math.min(60, qtd));
    const valores =
      total > 0 ? splitCentsEvenly(total, safeQtd) : new Array<number>(safeQtd).fill(0);
    const padQtd = String(safeQtd).padStart(3, '0');
    const next: ParcelaInput[] = valores.map((v, i) => ({
      numeroFatura: `${String(i + 1).padStart(3, '0')}/${padQtd}`,
      vencimento: addMonthsISO(baseDate || todayISO(), i + 1),
      valorCentavos: v,
    }));
    setParcelasForm(next);
  };

  const limparFormulario = () => {
    const hoje = todayISO();
    setEditandoTituloId(null);
    setTerceiroSel(null);
    setDataEmissao(hoje);
    setNumeroNf('');
    setValorTotalCentavos(0);
    setQtdParcelas(1);
    setParcelasForm([
      { numeroFatura: '001/001', vencimento: addMonthsISO(hoje, 1), valorCentavos: 0 },
    ]);
    setObservacoes('');
    setErroForm(null);
  };

  const handleValorTotalChange = (cents: number) => {
    setValorTotalCentavos(cents);
    gerarParcelasAutomaticas(cents, qtdParcelas, dataEmissao);
  };

  const handleQtdParcelasChange = (nextQtd: number) => {
    const clamped = Math.max(1, Math.min(60, Number.isFinite(nextQtd) ? nextQtd : 1));
    setQtdParcelas(clamped);
    gerarParcelasAutomaticas(valorTotalCentavos, clamped, dataEmissao);
  };

  const somaParcelas = sumCents(parcelasForm.map((p) => p.valorCentavos));
  const divergenciaCentavos = valorTotalCentavos - somaParcelas;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !empresaAtiva) return;
    setErroForm(null);
    setSucessoForm(null);

    if (!terceiroSel) {
      setErroForm('Selecione o fornecedor pelo buscador.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        empresaId: empresaAtiva.id,
        tipo,
        terceiroCodigo: terceiroSel.codigo,
        dataEmissao,
        numeroNf,
        valorTotalCentavos,
        parcelas: parcelasForm,
        observacoes,
        origem: 'MANUAL' as const,
      };
      if (editandoTituloId) {
        await atualizarTituloComParcelas(editandoTituloId, payload);
        setSucessoForm(`${labelDoc} NF ${numeroNf} atualizada com sucesso.`);
      } else {
        await criarTituloComParcelas(payload);
        setSucessoForm(`${labelDoc} NF ${numeroNf} gravada com ${parcelasForm.length} parcela(s).`);
      }
      limparFormulario();
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao gravar lançamento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditarTitulo = async (row: ParcelaComTitulo) => {
    setErroForm(null);
    setSucessoForm(null);
    const qtdBaixas = await db.baixas.where('tituloId').equals(row.titulo.id).count();
    if (qtdBaixas > 0) {
      setErroForm(
        `NF ${row.titulo.numeroNf} possui ${qtdBaixas} movimentação(ões) de baixa no histórico. Estorne as baixas antes de editar parcelas ou cancele a nota.`,
      );
      return;
    }
    const [terceiro, parcelas] = await Promise.all([
      db.terceiros.get(row.titulo.terceiroCodigo),
      listarParcelasDoTitulo(row.titulo.id),
    ]);
    setEditandoTituloId(row.titulo.id);
    setTerceiroSel(
      terceiro ?? {
        codigo: row.titulo.terceiroCodigo,
        documentoOriginal: row.titulo.terceiroDocSnapshot,
        documentoLimpo: '',
        razaoSocial: row.titulo.terceiroNomeSnapshot,
        nomeNormalizado: '',
        tokens: [],
        origem: 'MANUAL',
        criadoEm: row.titulo.criadoEm,
        atualizadoEm: row.titulo.atualizadoEm,
      },
    );
    setDataEmissao(row.titulo.dataEmissao);
    setNumeroNf(row.titulo.numeroNf);
    setValorTotalCentavos(row.titulo.valorTotalCentavos);
    setQtdParcelas(parcelas.length);
    setParcelasForm(
      parcelas.map((p: Parcela) => ({
        numeroFatura: p.numeroFatura,
        vencimento: p.vencimento,
        valorCentavos: p.valorCentavos,
      })),
    );
    setObservacoes(row.titulo.observacoes ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const confirmarExclusao = async () => {
    if (!deleteTarget || actionLoading) return;
    setActionLoading(true);
    setErroForm(null);
    try {
      await excluirTituloSemBaixas(deleteTarget.titulo.id);
      setSucessoForm(`NF ${deleteTarget.titulo.numeroNf} excluída.`);
      setDeleteTarget(null);
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao excluir.');
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const confirmarCancelamento = async () => {
    if (!cancelTarget || actionLoading) return;
    setActionLoading(true);
    setErroForm(null);
    try {
      await cancelarTitulo(cancelTarget.titulo.id, cancelMotivo);
      setSucessoForm(`NF ${cancelTarget.titulo.numeroNf} cancelada com histórico preservado.`);
      setCancelTarget(null);
      setCancelMotivo('');
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao cancelar.');
      setCancelTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const abrirHistorico = async (item: ParcelaComTitulo) => {
    const baixas = await listarHistoricoParcela(item.parcela.id);
    setHistoryModal({ item, baixas });
  };

  if (!empresaAtiva) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Selecione ou cadastre uma empresa no topo para lançar {tituloModulo.toLowerCase()}.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{tituloModulo}</h1>
        <p className="text-sm text-slate-600">
          Empresa ativa: <strong>{empresaAtiva.codigo} — {empresaAtiva.razaoSocial}</strong>
        </p>
      </div>

      {erroForm && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {erroForm}
        </div>
      )}
      {sucessoForm && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {sucessoForm}
        </div>
      )}

      {/* Formulário de Lançamento */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            {editandoTituloId
              ? `Editando NF ${numeroNf}`
              : isPagar
                ? 'Lançar Nota Fiscal / Duplicata a Pagar'
                : 'Lançar Devolução a Receber'}
          </h2>
          {editandoTituloId && (
            <button
              type="button"
              onClick={limparFormulario}
              className="text-xs text-slate-500 hover:underline"
            >
              Cancelar edição
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-6">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Fornecedor (busca por código, nome ou CNPJ/CPF) *
            </label>
            <TerceiroCombobox value={terceiroSel} onSelect={setTerceiroSel} />
            {terceiroSel && (
              <p className="mt-1 text-[11px] text-slate-600">
                Código: <strong className="font-mono">{terceiroSel.codigo}</strong> | Doc:{' '}
                <strong className="font-mono">{terceiroSel.documentoOriginal}</strong> |{' '}
                {terceiroSel.razaoSocial}
              </p>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Data da NF *
            </label>
            <DateInput valueISO={dataEmissao} onChangeISO={setDataEmissao} required />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Número da NF *
            </label>
            <input
              type="text"
              required
              placeholder="Ex: 1254"
              value={numeroNf}
              onChange={(e) => setNumeroNf(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Qtd. Parcelas *
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={qtdParcelas}
              onChange={(e) => handleQtdParcelasChange(Number(e.target.value))}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Valor Total da Nota *
            </label>
            <MoneyInput
              valueCents={valorTotalCentavos}
              onChangeCents={handleValorTotalChange}
            />
          </div>
          <div className="md:col-span-9">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Observações (opcional)
            </label>
            <input
              type="text"
              placeholder="Informações adicionais da nota fiscal"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Grade de Parcelas */}
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              Divisão das Faturas / Parcelas ({parcelasForm.length})
            </span>
            <span
              className={`text-xs font-semibold tabular-nums ${
                divergenciaCentavos === 0 && valorTotalCentavos > 0
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }`}
            >
              Soma das parcelas: {formatCentsToBRL(somaParcelas)}
              {divergenciaCentavos !== 0 &&
                ` (Diferença: ${formatCentsToBRL(divergenciaCentavos)})`}
            </span>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {parcelasForm.map((p, idx) => (
              <div
                key={idx}
                className="rounded border border-slate-200 bg-white p-2.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <div className="w-28">
                    <label className="block text-[11px] text-slate-500">Fatura</label>
                    <input
                      type="text"
                      value={p.numeroFatura}
                      onChange={(e) => {
                        const next = [...parcelasForm];
                        next[idx] = { ...p, numeroFatura: e.target.value };
                        setParcelasForm(next);
                      }}
                      className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-500">Vencimento</label>
                    <DateInput
                      valueISO={p.vencimento}
                      onChangeISO={(iso) => {
                        const next = [...parcelasForm];
                        next[idx] = { ...p, vencimento: iso };
                        setParcelasForm(next);
                      }}
                      className="py-1 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500">Valor da parcela</label>
                  <MoneyInput
                    valueCents={p.valorCentavos}
                    onChangeCents={(cents) => {
                      const next = [...parcelasForm];
                      next[idx] = { ...p, valorCentavos: cents };
                      setParcelasForm(next);
                    }}
                    className="py-1 text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting || divergenciaCentavos !== 0 || valorTotalCentavos <= 0}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {isSubmitting
              ? 'Gravando...'
              : editandoTituloId
                ? 'Salvar Alterações'
                : 'Gravar Lançamento'}
          </button>
        </div>
      </form>

      {/* Tabela de Lançamentos */}
      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4">
          <div className="relative flex-1 min-w-[220px]">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Buscar
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Fornecedor, código, CNPJ, NF ou fatura..."
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setPagina(1);
                }}
                className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Situação
            </label>
            <select
              value={statusFiltro}
              onChange={(e) => {
                setStatusFiltro(e.target.value as typeof statusFiltro);
                setPagina(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="TODAS">Todas</option>
              <option value="PENDENTES">Pendentes (Aberta / Parcial)</option>
              <option value="VENCIDAS">Vencidas</option>
              <option value="ABERTA">Abertas</option>
              <option value="PARCIAL">Parciais</option>
              <option value="QUITADA">Quitadas</option>
              <option value="CANCELADA">Canceladas</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Venc. de
            </label>
            <DateInput
              valueISO={dataDe}
              onChangeISO={(v) => {
                setDataDe(v);
                setPagina(1);
              }}
              className="py-1.5"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Venc. até
            </label>
            <DateInput
              valueISO={dataAte}
              onChangeISO={(v) => {
                setDataAte(v);
                setPagina(1);
              }}
              className="py-1.5"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">
              Ordenar por
            </label>
            <select
              value={ordenarPor}
              onChange={(e) => setOrdenarPor(e.target.value as typeof ordenarPor)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="vencimento_asc">Vencimento (mais próximo)</option>
              <option value="vencimento_desc">Vencimento (mais distante)</option>
              <option value="valor_desc">Maior valor</option>
              <option value="emissao_desc">Emissão mais recente</option>
            </select>
          </div>
        </div>

        {listagem.itens.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum lançamento encontrado para esta empresa com os filtros atuais.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Fornecedor</th>
                  <th className="px-3 py-2.5 font-medium">NF / Fatura</th>
                  <th className="px-3 py-2.5 font-medium">Emissão</th>
                  <th className="px-3 py-2.5 font-medium">Vencimento</th>
                  <th className="px-3 py-2.5 text-right font-medium">Valor Parcela</th>
                  <th className="px-3 py-2.5 text-right font-medium">Baixado</th>
                  <th className="px-3 py-2.5 text-right font-medium">Saldo</th>
                  <th className="px-3 py-2.5 font-medium">Situação</th>
                  <th className="px-3 py-2.5 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listagem.itens.map((row) => {
                  const { parcela, titulo } = row;
                  return (
                    <tr key={parcela.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">
                          {titulo.terceiroCodigo} — {titulo.terceiroNomeSnapshot}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {titulo.terceiroDocSnapshot}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-800">
                        <div>NF {titulo.numeroNf}</div>
                        <div className="text-[11px] text-slate-500">
                          Fatura {parcela.numeroFatura}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{formatDateBR(titulo.dataEmissao)}</td>
                      <td className="px-3 py-2.5 font-medium">
                        {formatDateBR(parcela.vencimento)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatCentsToBRL(parcela.valorCentavos)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                        {formatCentsToBRL(parcela.valorBaixadoCentavos)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatCentsToBRL(parcela.saldoCentavos)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          tipo={tipo}
                          status={parcela.status}
                          vencimento={parcela.vencimento}
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Histórico de baixas"
                            onClick={() => abrirHistorico(row)}
                            className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                          {titulo.status === 'ATIVO' && (
                            <>
                              <button
                                type="button"
                                title="Editar nota (antes de baixas)"
                                onClick={() => handleEditarTitulo(row)}
                                className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Cancelar nota"
                                onClick={() => {
                                  setCancelTarget(row);
                                  setCancelMotivo('');
                                }}
                                className="rounded border border-amber-200 p-1.5 text-amber-700 hover:bg-amber-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Excluir nota (somente sem baixas)"
                                onClick={() => setDeleteTarget(row)}
                                className="rounded border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={pagina}
          pageSize={pageSize}
          total={listagem.total}
          onPageChange={setPagina}
        />
      </div>

      {/* Modal Cancelar Nota */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-base font-semibold text-slate-900">
              Cancelar NF {cancelTarget.titulo.numeroNf}
            </h3>
            <p className="text-xs text-slate-600">
              Todas as parcelas desta nota serão marcadas como canceladas e o histórico será mantido.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Motivo do cancelamento *
              </label>
              <input
                type="text"
                value={cancelMotivo}
                onChange={(e) => setCancelMotivo(e.target.value)}
                placeholder="Ex: Nota cancelada / lançada em duplicidade"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setCancelTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={actionLoading || !cancelMotivo.trim()}
                onClick={confirmarCancelamento}
                className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {actionLoading ? 'Processando...' : 'Confirmar Cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir lançamento"
        message={
          deleteTarget
            ? `Deseja excluir permanentemente a NF ${deleteTarget.titulo.numeroNf} (${deleteTarget.titulo.terceiroNomeSnapshot})? Esta ação só é permitida se não houver baixas vinculadas.`
            : ''
        }
        confirmLabel="Excluir"
        loading={actionLoading}
        onConfirm={confirmarExclusao}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Modal Histórico da Parcela */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-lg bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Histórico — NF {historyModal.item.titulo.numeroNf} (Fatura{' '}
                {historyModal.item.parcela.numeroFatura})
              </h3>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {historyModal.baixas.length === 0 ? (
              <p className="text-sm text-slate-500">
                Nenhuma baixa registrada nesta parcela.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Operação</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                    <th className="px-3 py-2">Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyModal.baixas.map((b) => (
                    <tr
                      key={b.id}
                      className={b.estornada === 1 ? 'bg-slate-50 text-slate-400 line-through' : ''}
                    >
                      <td className="px-3 py-2">{formatDateBR(b.dataOperacao)}</td>
                      <td className="px-3 py-2 font-medium">
                        {b.tipoOperacao}
                        {b.estornada === 1 ? ' (Estornada)' : ''}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCentsToBRL(b.valorCentavos)}
                      </td>
                      <td className="px-3 py-2">{b.observacao || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

