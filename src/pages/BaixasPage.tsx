import { useEffect, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, History, RotateCcw, Search, X } from 'lucide-react';
import type { Baixa, Empresa, StatusParcela, TipoMovimento } from '../types/domain';
import { listarParcelasFiltradas, type ParcelaComTitulo } from '../services/titulosService';
import {
  estornarBaixa,
  listarHistoricoParcela,
  registrarBaixa,
} from '../services/baixasService';
import { formatCentsToBRL } from '../utils/money';
import { formatDateBR, todayISO } from '../utils/dates';
import { MoneyInput } from '../components/ui/MoneyInput';
import { DateInput } from '../components/ui/DateInput';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Pagination } from '../components/ui/Pagination';

interface BaixasPageProps {
  empresaAtiva: Empresa | null;
}

export function BaixasPage({ empresaAtiva }: BaixasPageProps) {
  const [tipo, setTipo] = useState<TipoMovimento>('PAGAR');
  const [statusFiltro, setStatusFiltro] = useState<
    StatusParcela | 'TODAS' | 'PENDENTES' | 'VENCIDAS'
  >('PENDENTES');
  const [termo, setTermo] = useState('');
  const [pagina, setPagina] = useState(1);
  const pageSize = 50;

  const [baixaTarget, setBaixaTarget] = useState<ParcelaComTitulo | null>(null);
  const [dataOperacao, setDataOperacao] = useState(todayISO());
  const [valorBaixaCents, setValorBaixaCents] = useState(0);
  const [usarAjuste, setUsarAjuste] = useState(false);
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [historicoTarget, setHistoricoTarget] = useState<ParcelaComTitulo | null>(null);
  const [historicoLista, setHistoricoLista] = useState<Baixa[]>([]);
  const [estornoAlvo, setEstornoAlvo] = useState<Baixa | null>(null);
  const [estornoMotivo, setEstornoMotivo] = useState('');
  const [estornoData, setEstornoData] = useState(todayISO());
  const [modalErro, setModalErro] = useState<string | null>(null);

  useEffect(() => {
    setPagina(1);
  }, [empresaAtiva?.id, tipo, statusFiltro, termo]);

  const listagem = useLiveQuery(
    () => {
      if (!empresaAtiva) return Promise.resolve({ itens: [], total: 0 });
      return listarParcelasFiltradas({
        empresaId: empresaAtiva.id,
        tipo,
        termo,
        status: statusFiltro,
        hojeISO: todayISO(),
        ordenarPor: 'vencimento_asc',
        pagina,
        tamanhoPagina: pageSize,
      });
    },
    [empresaAtiva?.id, tipo, termo, statusFiltro, pagina],
    { itens: [], total: 0 },
  );

  const abrirModalBaixa = (row: ParcelaComTitulo) => {
    setBaixaTarget(row);
    setDataOperacao(todayISO());
    setValorBaixaCents(row.parcela.saldoCentavos);
    setUsarAjuste(false);
    setObservacao('');
    setErro(null);
  };

  const handleConfirmarBaixa = async (e: FormEvent) => {
    e.preventDefault();
    if (!baixaTarget || isSubmitting) return;
    setIsSubmitting(true);
    setErro(null);
    setSucesso(null);
    try {
      const atualizada = await registrarBaixa({
        parcelaId: baixaTarget.parcela.id,
        dataOperacao,
        valorCentavos: valorBaixaCents,
        tipoOperacao: usarAjuste ? 'AJUSTE' : 'BAIXA',
        observacao,
      });
      setSucesso(
        `Operação registrada para NF ${baixaTarget.titulo.numeroNf} (${baixaTarget.parcela.numeroFatura}). Saldo restante: ${formatCentsToBRL(atualizada.saldoCentavos)}.`,
      );
      setBaixaTarget(null);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao registrar baixa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const abrirHistorico = async (row: ParcelaComTitulo) => {
    const list = await listarHistoricoParcela(row.parcela.id);
    setHistoricoTarget(row);
    setHistoricoLista(list);
    setEstornoAlvo(null);
    setEstornoMotivo('');
    setEstornoData(todayISO());
    setModalErro(null);
  };

  const handleConfirmarEstorno = async () => {
    if (!estornoAlvo || !historicoTarget || isSubmitting) return;
    setIsSubmitting(true);
    setModalErro(null);
    setSucesso(null);
    try {
      const atualizada = await estornarBaixa(
        estornoAlvo.id,
        estornoData,
        estornoMotivo,
      );
      const novaLista = await listarHistoricoParcela(historicoTarget.parcela.id);
      setHistoricoLista(novaLista);
      setHistoricoTarget({ ...historicoTarget, parcela: atualizada });
      setEstornoAlvo(null);
      setEstornoMotivo('');
      setSucesso(
        `Estorno realizado. Novo saldo da fatura ${atualizada.numeroFatura}: ${formatCentsToBRL(atualizada.saldoCentavos)}.`,
      );
    } catch (err) {
      setModalErro(err instanceof Error ? err.message : 'Erro ao estornar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!empresaAtiva) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Selecione ou cadastre uma empresa no topo para registrar pagamentos ou recebimentos.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Pagamentos e Recebimentos (Baixas e Estornos)
          </h1>
          <p className="text-sm text-slate-600">
            Empresa: <strong>{empresaAtiva.codigo} — {empresaAtiva.razaoSocial}</strong>
          </p>
        </div>

        <div className="flex rounded-md border border-slate-200 bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTipo('PAGAR')}
            className={`rounded px-3 py-1.5 ${
              tipo === 'PAGAR' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Baixa de Duplicatas Pagas
          </button>
          <button
            type="button"
            onClick={() => setTipo('RECEBER')}
            className={`rounded px-3 py-1.5 ${
              tipo === 'RECEBER' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Baixa de Devoluções Recebidas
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

      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar fornecedor, código, NF ou fatura..."
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
            />
          </div>

          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value as typeof statusFiltro)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="PENDENTES">Com saldo pendente</option>
            <option value="VENCIDAS">Vencidas</option>
            <option value="PARCIAL">Parciais</option>
            <option value="QUITADA">Quitadas</option>
            <option value="TODAS">Todas</option>
          </select>
        </div>

        {listagem.itens.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma parcela encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Fornecedor</th>
                  <th className="px-3 py-2.5 font-medium">NF / Fatura</th>
                  <th className="px-3 py-2.5 font-medium">Vencimento</th>
                  <th className="px-3 py-2.5 text-right font-medium">Original</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    {tipo === 'PAGAR' ? 'Pago' : 'Recebido'}
                  </th>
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
                      <td className="px-3 py-2.5 font-mono">
                        NF {titulo.numeroNf} ({parcela.numeroFatura})
                      </td>
                      <td className="px-3 py-2.5">{formatDateBR(parcela.vencimento)}</td>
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
                        <div className="inline-flex items-center gap-1.5">
                          {(parcela.status === 'ABERTA' || parcela.status === 'PARCIAL') && (
                            <button
                              type="button"
                              onClick={() => abrirModalBaixa(row)}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {tipo === 'PAGAR' ? 'Pagar' : 'Receber'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => abrirHistorico(row)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <History className="h-3.5 w-3.5" />
                            Histórico / Estornar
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

        <Pagination
          page={pagina}
          pageSize={pageSize}
          total={listagem.total}
          onPageChange={setPagina}
        />
      </div>

      {/* Modal Registrar Baixa */}
      {baixaTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleConfirmarBaixa}
            className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {tipo === 'PAGAR' ? 'Registrar Pagamento' : 'Registrar Recebimento'}
              </h3>
              <button
                type="button"
                onClick={() => setBaixaTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded bg-slate-50 p-3 text-xs space-y-1">
              <div>
                <strong>{baixaTarget.titulo.terceiroNomeSnapshot}</strong>
              </div>
              <div>
                NF {baixaTarget.titulo.numeroNf} | Fatura {baixaTarget.parcela.numeroFatura}
              </div>
              <div className="flex justify-between pt-1">
                <span>Valor original: {formatCentsToBRL(baixaTarget.parcela.valorCentavos)}</span>
                <span className="font-semibold text-slate-900">
                  Saldo em aberto: {formatCentsToBRL(baixaTarget.parcela.saldoCentavos)}
                </span>
              </div>
            </div>

            {erro && (
              <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {erro}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {tipo === 'PAGAR' ? 'Data do pagamento *' : 'Data do recebimento *'}
                </label>
                <DateInput valueISO={dataOperacao} onChangeISO={setDataOperacao} required />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Valor (total ou parcial) *
                </label>
                <MoneyInput valueCents={valorBaixaCents} onChangeCents={setValorBaixaCents} />
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={usarAjuste}
                onChange={(e) => setUsarAjuste(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                Operação de ajuste controlada (permite valor acima do saldo mediante justificativa obrigatória)
              </span>
            </label>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Observação {usarAjuste ? '*' : '(opcional)'}
              </label>
              <input
                type="text"
                required={usarAjuste}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex: Pagamento via TED / juros / acordo"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBaixaTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || valorBaixaCents <= 0}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {isSubmitting ? 'Gravando...' : 'Confirmar Baixa'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Histórico & Estorno */}
      {historicoTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-lg bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Histórico — NF {historicoTarget.titulo.numeroNf} ({historicoTarget.parcela.numeroFatura})
                </h3>
                <p className="text-xs text-slate-600">
                  Original: {formatCentsToBRL(historicoTarget.parcela.valorCentavos)} | Baixado:{' '}
                  {formatCentsToBRL(historicoTarget.parcela.valorBaixadoCentavos)} | Saldo:{' '}
                  <strong>{formatCentsToBRL(historicoTarget.parcela.saldoCentavos)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoricoTarget(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {historicoLista.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhuma baixa registrada para esta parcela.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Tipo</th>
                      <th className="px-3 py-2 text-right">Valor</th>
                      <th className="px-3 py-2">Observação</th>
                      <th className="px-3 py-2 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historicoLista.map((b) => (
                      <tr
                        key={b.id}
                        className={b.estornada === 1 ? 'bg-slate-50 text-slate-400' : ''}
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
                        <td className="px-3 py-2 text-right">
                          {b.tipoOperacao !== 'ESTORNO' && b.estornada === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEstornoAlvo(b);
                                setEstornoMotivo('');
                                setEstornoData(todayISO());
                              }}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Estornar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {estornoAlvo && (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-3 space-y-3">
                <div className="text-xs font-semibold text-rose-900">
                  Confirmar estorno de {formatCentsToBRL(estornoAlvo.valorCentavos)} (baixa de{' '}
                  {formatDateBR(estornoAlvo.dataOperacao)})
                </div>
                {modalErro && (
                  <div className="rounded border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-rose-800">
                    {modalErro}
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-medium text-rose-900">
                      Data do estorno
                    </label>
                    <DateInput valueISO={estornoData} onChangeISO={setEstornoData} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-rose-900">
                      Motivo do estorno *
                    </label>
                    <input
                      type="text"
                      value={estornoMotivo}
                      onChange={(e) => setEstornoMotivo(e.target.value)}
                      placeholder="Ex: Lançado em duplicidade / valor incorreto"
                      className="w-full rounded-md border border-rose-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEstornoAlvo(null)}
                    className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !estornoMotivo.trim() || !estornoData}
                    onClick={handleConfirmarEstorno}
                    className="rounded bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Estornando...' : 'Confirmar Estorno'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

