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
  const tituloModulo = isPagar ? 'Duplicatas a pagar' : 'Devoluções a receber';
  const labelDoc = isPagar ? 'Duplicata / NF' : 'Devolução / NF';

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

  const [editandoTituloId, setEditandoTituloId] = useState<string | null>(null);
  const [terceiroSel, setTerceiroSel] = useState<Terceiro | null>(null);
  const [dataEmissao, setDataEmissao] = useState(todayISO());
  const [numeroNf, setNumeroNf] = useState('');
  const [valorTotalCentavos, setValorTotalCentavos] = useState(0);
  const [qtdParcelasText, setQtdParcelasText] = useState('1');
  const [parcelasForm, setParcelasForm] = useState<ParcelaInput[]>([
    { numeroFatura: '001/001', vencimento: addMonthsISO(todayISO(), 1), valorCentavos: 0 },
  ]);
  const [observacoes, setObservacoes] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [sucessoForm, setSucessoForm] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const qtdParcelasNum = Math.max(1, Math.min(60, Number(qtdParcelasText) || 1));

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
    setQtdParcelasText('1');
    setParcelasForm([
      { numeroFatura: '001/001', vencimento: addMonthsISO(hoje, 1), valorCentavos: 0 },
    ]);
    setObservacoes('');
    setErroForm(null);
  };

  const handleValorTotalChange = (cents: number) => {
    setValorTotalCentavos(cents);
    gerarParcelasAutomaticas(cents, qtdParcelasNum, dataEmissao);
  };

  const handleQtdTextChange = (raw: string) => {
    setQtdParcelasText(raw);
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 60) {
      gerarParcelasAutomaticas(valorTotalCentavos, parsed, dataEmissao);
    }
  };

  const somaParcelas = sumCents(parcelasForm.map((p) => p.valorCentavos));
  const divergenciaCentavos = valorTotalCentavos - somaParcelas;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !empresaAtiva) return;
    setErroForm(null);
    setSucessoForm(null);

    if (!terceiroSel) {
      setErroForm('Selecione o fornecedor pelo buscador');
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
        setSucessoForm(`${labelDoc} NF ${numeroNf} atualizada`);
      } else {
        await criarTituloComParcelas(payload);
        setSucessoForm(`${labelDoc} NF ${numeroNf} gravada (${parcelasForm.length} parcela(s))`);
      }
      limparFormulario();
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao gravar lançamento');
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
    setQtdParcelasText(String(parcelas.length));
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
      setSucessoForm(`NF ${deleteTarget.titulo.numeroNf} excluída`);
      if (editandoTituloId === deleteTarget.titulo.id) limparFormulario();
      setDeleteTarget(null);
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao excluir');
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
      setSucessoForm(`NF ${cancelTarget.titulo.numeroNf} cancelada`);
      if (editandoTituloId === cancelTarget.titulo.id) limparFormulario();
      setCancelTarget(null);
      setCancelMotivo('');
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao cancelar');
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
      <div className="surface-card p-6 text-sm text-[#525252]">
        Selecione ou cadastre uma empresa no topo para lançar {tituloModulo.toLowerCase()}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-medium leading-[1.15] text-[#171717]">
          {tituloModulo}
        </h1>
        <p className="mt-1 text-sm text-[#525252]">
          {empresaAtiva.codigo} — {empresaAtiva.razaoSocial}
        </p>
      </div>

      {erroForm && (
        <div className="rounded-lg border border-[#dc2626]/20 bg-[#fef2f2] px-4 py-3 text-sm text-[#dc2626]">
          {erroForm}
        </div>
      )}
      {sucessoForm && (
        <div className="rounded-lg border border-[#16a34a]/20 bg-[#f0fdf4] px-4 py-3 text-sm text-[#15803d]">
          {sucessoForm}
        </div>
      )}

      {/* Formulário de Lançamento */}
      <form onSubmit={handleSubmit} className="surface-card space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-[#171717]">
            {editandoTituloId
              ? `Editando NF ${numeroNf}`
              : isPagar
                ? 'Lançar nota fiscal / duplicata a pagar'
                : 'Lançar devolução a receber'}
          </h2>
          {editandoTituloId && (
            <button
              type="button"
              onClick={limparFormulario}
              className="text-xs text-[#525252] hover:underline"
            >
              Cancelar edição
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-6">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Fornecedor *
            </label>
            <TerceiroCombobox value={terceiroSel} onSelect={setTerceiroSel} />
            {terceiroSel && (
              <p className="mt-1 font-mono text-xs text-[#525252]">
                {terceiroSel.codigo} · {terceiroSel.documentoOriginal} · {terceiroSel.razaoSocial}
              </p>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Data da NF *
            </label>
            <DateInput valueISO={dataEmissao} onChangeISO={setDataEmissao} required />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Número da NF *
            </label>
            <input
              type="text"
              required
              placeholder="1254"
              value={numeroNf}
              onChange={(e) => setNumeroNf(e.target.value)}
              className="field-control font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Qtd. parcelas *
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={qtdParcelasText}
              onChange={(e) => handleQtdTextChange(e.target.value)}
              onBlur={() => setQtdParcelasText(String(qtdParcelasNum))}
              className="field-control tabular-nums"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Valor total da nota *
            </label>
            <MoneyInput
              valueCents={valorTotalCentavos}
              onChangeCents={handleValorTotalChange}
            />
          </div>
          <div className="md:col-span-9">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Observações (opcional)
            </label>
            <input
              type="text"
              placeholder="Informações adicionais da nota fiscal"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className="field-control"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-lg border border-[#171717]/[0.08] bg-[#fafafa] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#171717]">
              Divisão das faturas ({parcelasForm.length})
            </span>
            <span
              className={`font-mono text-xs font-medium tabular-nums ${
                divergenciaCentavos === 0 && valorTotalCentavos > 0
                  ? 'text-[#0f5c4d]'
                  : 'text-[#dc2626]'
              }`}
            >
              Soma: {formatCentsToBRL(somaParcelas)}
              {divergenciaCentavos !== 0 &&
                ` (Diferença: ${formatCentsToBRL(divergenciaCentavos)})`}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {parcelasForm.map((p, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-lg border border-[#171717]/[0.08] bg-white p-3"
              >
                <div className="flex items-center gap-2">
                  <div className="w-28">
                    <label className="mb-1 block text-xs text-[#737373]">Fatura</label>
                    <input
                      type="text"
                      value={p.numeroFatura}
                      onChange={(e) => {
                        const next = [...parcelasForm];
                        next[idx] = { ...p, numeroFatura: e.target.value };
                        setParcelasForm(next);
                      }}
                      className="field-control py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="mb-1 block text-xs text-[#737373]">Vencimento</label>
                    <DateInput
                      valueISO={p.vencimento}
                      onChangeISO={(iso) => {
                        const next = [...parcelasForm];
                        next[idx] = { ...p, vencimento: iso };
                        setParcelasForm(next);
                      }}
                      className="py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#737373]">Valor da parcela</label>
                  <MoneyInput
                    valueCents={p.valorCentavos}
                    onChangeCents={(cents) => {
                      const next = [...parcelasForm];
                      next[idx] = { ...p, valorCentavos: cents };
                      setParcelasForm(next);
                    }}
                    className="py-1.5 text-xs"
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
            className="btn-primary"
          >
            <Plus strokeWidth={1.5} className="h-4 w-4" />
            {isSubmitting
              ? 'Gravando...'
              : editandoTituloId
                ? 'Salvar alterações'
                : 'Gravar lançamento'}
          </button>
        </div>
      </form>

      {/* Tabela de Lançamentos */}
      <div className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-[#171717]/[0.08] p-4">
          <div className="relative min-w-[220px] flex-1">
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Buscar
            </label>
            <div className="relative">
              <Search
                strokeWidth={1.5}
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]"
              />
              <input
                type="text"
                placeholder="Fornecedor, código, CNPJ, NF ou fatura"
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setPagina(1);
                }}
                className="field-control pl-9"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Situação
            </label>
            <select
              value={statusFiltro}
              onChange={(e) => {
                setStatusFiltro(e.target.value as typeof statusFiltro);
                setPagina(1);
              }}
              className="field-control w-auto"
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
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Venc. de
            </label>
            <DateInput
              valueISO={dataDe}
              onChangeISO={(v) => {
                setDataDe(v);
                setPagina(1);
              }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Venc. até
            </label>
            <DateInput
              valueISO={dataAte}
              onChangeISO={(v) => {
                setDataAte(v);
                setPagina(1);
              }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Ordenar por
            </label>
            <select
              value={ordenarPor}
              onChange={(e) => setOrdenarPor(e.target.value as typeof ordenarPor)}
              className="field-control w-auto"
            >
              <option value="vencimento_asc">Vencimento (mais próximo)</option>
              <option value="vencimento_desc">Vencimento (mais distante)</option>
              <option value="valor_desc">Maior valor</option>
              <option value="emissao_desc">Emissão mais recente</option>
            </select>
          </div>
        </div>

        {listagem.itens.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#737373]">
            Nenhum lançamento encontrado para os filtros atuais
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#525252]">
                <tr>
                  <th className="px-4 py-3 font-medium">Fornecedor</th>
                  <th className="px-4 py-3 font-medium">NF / Fatura</th>
                  <th className="px-4 py-3 font-medium">Emissão</th>
                  <th className="px-4 py-3 font-medium">Vencimento</th>
                  <th className="px-4 py-3 text-right font-medium">Valor parcela</th>
                  <th className="px-4 py-3 text-right font-medium">Baixado</th>
                  <th className="px-4 py-3 text-right font-medium">Saldo</th>
                  <th className="px-4 py-3 font-medium">Situação</th>
                  <th className="px-4 py-3 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171717]/[0.06]">
                {listagem.itens.map((row) => {
                  const { parcela, titulo } = row;
                  return (
                    <tr
                      key={parcela.id}
                      className="transition-colors duration-150 hover:bg-[#fafafa]"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#171717]">
                          {titulo.terceiroCodigo} — {titulo.terceiroNomeSnapshot}
                        </div>
                        <div className="font-mono text-xs text-[#737373]">
                          {titulo.terceiroDocSnapshot}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#171717]">
                        <div>NF {titulo.numeroNf}</div>
                        <div className="text-xs text-[#737373]">
                          Fatura {parcela.numeroFatura}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#525252]">
                        {formatDateBR(titulo.dataEmissao)}
                      </td>
                      <td className="px-4 py-3 font-mono font-medium tabular-nums text-[#171717]">
                        {formatDateBR(parcela.vencimento)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#525252]">
                        {formatCentsToBRL(parcela.valorCentavos)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#0f5c4d]">
                        {formatCentsToBRL(parcela.valorBaixadoCentavos)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-[#171717]">
                        {formatCentsToBRL(parcela.saldoCentavos)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tipo={tipo}
                          status={parcela.status}
                          vencimento={parcela.vencimento}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Histórico de baixas"
                            onClick={() => abrirHistorico(row)}
                            className="rounded-lg border border-[#171717]/[0.1] p-1.5 text-[#525252] transition-colors duration-150 hover:bg-[#f4f4f5] hover:text-[#171717]"
                          >
                            <History strokeWidth={1.5} className="h-4 w-4" />
                          </button>
                          {titulo.status === 'ATIVO' && (
                            <>
                              <button
                                type="button"
                                title="Editar nota (antes de baixas)"
                                onClick={() => handleEditarTitulo(row)}
                                className="rounded-lg border border-[#171717]/[0.1] p-1.5 text-[#525252] transition-colors duration-150 hover:bg-[#f4f4f5] hover:text-[#171717]"
                              >
                                <Edit2 strokeWidth={1.5} className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="Cancelar nota"
                                onClick={() => {
                                  setCancelTarget(row);
                                  setCancelMotivo('');
                                }}
                                className="rounded-lg border border-[#b45309]/25 p-1.5 text-[#b45309] transition-colors duration-150 hover:bg-[#fffbeb]"
                              >
                                <Ban strokeWidth={1.5} className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="Excluir nota (somente sem baixas)"
                                onClick={() => setDeleteTarget(row)}
                                className="rounded-lg border border-[#dc2626]/25 p-1.5 text-[#dc2626] transition-colors duration-150 hover:bg-[#fef2f2]"
                              >
                                <Trash2 strokeWidth={1.5} className="h-4 w-4" />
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-[#171717]/[0.1] bg-white p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <h3 className="text-base font-medium text-[#171717]">
              Cancelar NF {cancelTarget.titulo.numeroNf}
            </h3>
            <p className="text-xs text-[#525252]">
              Todas as parcelas desta nota serão marcadas como canceladas e o histórico será mantido.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Motivo do cancelamento *
              </label>
              <input
                type="text"
                value={cancelMotivo}
                onChange={(e) => setCancelMotivo(e.target.value)}
                placeholder="Ex: Nota cancelada ou em duplicidade"
                className="field-control"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setCancelTarget(null)}
                className="btn-secondary"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={actionLoading || !cancelMotivo.trim()}
                onClick={confirmarCancelamento}
                className="btn-danger"
              >
                {actionLoading ? 'Processando...' : 'Confirmar cancelamento'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4">
          <div className="w-full max-w-xl space-y-4 rounded-xl border border-[#171717]/[0.1] bg-white p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-medium text-[#171717]">
                Histórico — NF {historyModal.item.titulo.numeroNf} ({historyModal.item.parcela.numeroFatura})
              </h3>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="rounded-lg p-1 text-[#737373] hover:text-[#171717]"
              >
                <X strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </div>
            {historyModal.baixas.length === 0 ? (
              <p className="text-sm text-[#737373]">
                Nenhuma baixa registrada nesta parcela
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-[#fafafa] text-[#525252]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Data</th>
                    <th className="px-3 py-2 font-medium">Operação</th>
                    <th className="px-3 py-2 text-right font-medium">Valor</th>
                    <th className="px-3 py-2 font-medium">Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#171717]/[0.06]">
                  {historyModal.baixas.map((b) => (
                    <tr
                      key={b.id}
                      className={b.estornada === 1 ? 'bg-[#fafafa] text-[#737373] line-through' : ''}
                    >
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {formatDateBR(b.dataOperacao)}
                      </td>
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
