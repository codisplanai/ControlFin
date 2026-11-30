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
    setBaixaTarget(null);
    setHistoricoTarget(null);
    setEstornoAlvo(null);
    setErro(null);
    setSucesso(null);
  }, [empresaAtiva?.id]);

  useEffect(() => {
    setPagina(1);
  }, [tipo, statusFiltro, termo]);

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
        `Operação registrada na NF ${baixaTarget.titulo.numeroNf} (${baixaTarget.parcela.numeroFatura}) — saldo: ${formatCentsToBRL(atualizada.saldoCentavos)}`,
      );
      setBaixaTarget(null);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao registrar baixa');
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
        `Estorno realizado — novo saldo da fatura ${atualizada.numeroFatura}: ${formatCentsToBRL(atualizada.saldoCentavos)}`,
      );
    } catch (err) {
      setModalErro(err instanceof Error ? err.message : 'Erro ao estornar');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!empresaAtiva) {
    return (
      <div className="surface-card p-6 text-sm text-[#525252]">
        Selecione ou cadastre uma empresa no topo para registrar pagamentos ou recebimentos
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-[#171717]">
            Pagamentos e recebimentos
          </h1>
          <p className="mt-1 text-sm text-[#525252]">
            {empresaAtiva.codigo} — {empresaAtiva.razaoSocial}
          </p>
        </div>

        <div className="flex rounded-lg border border-[#171717]/[0.1] bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTipo('PAGAR')}
            className={`rounded-[6px] px-3 py-1.5 transition-colors duration-150 ${
              tipo === 'PAGAR'
                ? 'bg-[#0f5c4d] text-white'
                : 'text-[#525252] hover:bg-[#f4f4f5]'
            }`}
          >
            Duplicatas pagas
          </button>
          <button
            type="button"
            onClick={() => setTipo('RECEBER')}
            className={`rounded-[6px] px-3 py-1.5 transition-colors duration-150 ${
              tipo === 'RECEBER'
                ? 'bg-[#0f5c4d] text-white'
                : 'text-[#525252] hover:bg-[#f4f4f5]'
            }`}
          >
            Devoluções recebidas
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

      <div className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-[#171717]/[0.08] p-4">
          <div className="relative min-w-[240px] flex-1">
            <Search
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]"
            />
            <input
              type="text"
              placeholder="Fornecedor, código, NF ou fatura"
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              className="field-control pl-9"
            />
          </div>

          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value as typeof statusFiltro)}
            className="field-control w-auto"
          >
            <option value="PENDENTES">Com saldo pendente</option>
            <option value="VENCIDAS">Vencidas</option>
            <option value="PARCIAL">Parciais</option>
            <option value="QUITADA">Quitadas</option>
            <option value="TODAS">Todas</option>
          </select>
        </div>

        {listagem.itens.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#737373]">
            Nenhuma parcela encontrada para os filtros selecionados
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#525252]">
                <tr>
                  <th className="px-4 py-3 font-medium">Fornecedor</th>
                  <th className="px-4 py-3 font-medium">NF / Fatura</th>
                  <th className="px-4 py-3 font-medium">Vencimento</th>
                  <th className="px-4 py-3 text-right font-medium">Original</th>
                  <th className="px-4 py-3 text-right font-medium">
                    {tipo === 'PAGAR' ? 'Pago' : 'Recebido'}
                  </th>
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
                        NF {titulo.numeroNf} ({parcela.numeroFatura})
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#525252]">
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
                        <div className="inline-flex items-center gap-2">
                          {(parcela.status === 'ABERTA' || parcela.status === 'PARCIAL') && (
                            <button
                              type="button"
                              onClick={() => abrirModalBaixa(row)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f5c4d] px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#0c4a3e]"
                            >
                              <CheckCircle2 strokeWidth={1.5} className="h-4 w-4" />
                              {tipo === 'PAGAR' ? 'Pagar' : 'Receber'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => abrirHistorico(row)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#171717]/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#525252] transition-colors duration-150 hover:bg-[#f4f4f5] hover:text-[#171717]"
                          >
                            <History strokeWidth={1.5} className="h-4 w-4" />
                            Histórico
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4">
          <form
            onSubmit={handleConfirmarBaixa}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#171717]/[0.1] bg-white p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-medium text-[#171717]">
                {tipo === 'PAGAR' ? 'Registrar pagamento' : 'Registrar recebimento'}
              </h3>
              <button
                type="button"
                onClick={() => setBaixaTarget(null)}
                className="rounded-lg p-1 text-[#737373] hover:text-[#171717]"
              >
                <X strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1 rounded-lg border border-[#171717]/[0.08] bg-[#fafafa] p-3 text-xs">
              <div className="font-medium text-[#171717]">
                {baixaTarget.titulo.terceiroNomeSnapshot}
              </div>
              <div className="font-mono text-[#525252]">
                NF {baixaTarget.titulo.numeroNf} · Fatura {baixaTarget.parcela.numeroFatura}
              </div>
              <div className="flex justify-between pt-1 tabular-nums">
                <span className="text-[#525252]">
                  Original: {formatCentsToBRL(baixaTarget.parcela.valorCentavos)}
                </span>
                <span className="font-medium text-[#171717]">
                  Saldo: {formatCentsToBRL(baixaTarget.parcela.saldoCentavos)}
                </span>
              </div>
            </div>

            {erro && (
              <div className="rounded-lg border border-[#dc2626]/20 bg-[#fef2f2] px-3 py-2 text-xs text-[#dc2626]">
                {erro}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525252]">
                  {tipo === 'PAGAR' ? 'Data do pagamento *' : 'Data do recebimento *'}
                </label>
                <DateInput valueISO={dataOperacao} onChangeISO={setDataOperacao} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#525252]">
                  Valor (total ou parcial) *
                </label>
                <MoneyInput valueCents={valorBaixaCents} onChangeCents={setValorBaixaCents} />
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-[#525252]">
              <input
                type="checkbox"
                checked={usarAjuste}
                onChange={(e) => setUsarAjuste(e.target.checked)}
                className="mt-0.5 rounded border-[#171717]/20 accent-[#0f5c4d]"
              />
              <span>
                Operação de ajuste controlada (permite valor acima do saldo mediante justificativa)
              </span>
            </label>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Observação {usarAjuste ? '*' : '(opcional)'}
              </label>
              <input
                type="text"
                required={usarAjuste}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Ex: Pagamento via TED ou acordo"
                className="field-control"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBaixaTarget(null)}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || valorBaixaCents <= 0}
                className="btn-primary"
              >
                {isSubmitting ? 'Gravando...' : 'Confirmar baixa'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Histórico & Estorno */}
      {historicoTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4">
          <div className="w-full max-w-2xl space-y-4 rounded-xl border border-[#171717]/[0.1] bg-white p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-medium text-[#171717]">
                  Histórico — NF {historicoTarget.titulo.numeroNf} ({historicoTarget.parcela.numeroFatura})
                </h3>
                <p className="mt-1 font-mono text-xs tabular-nums text-[#525252]">
                  Original: {formatCentsToBRL(historicoTarget.parcela.valorCentavos)} · Baixado:{' '}
                  {formatCentsToBRL(historicoTarget.parcela.valorBaixadoCentavos)} · Saldo:{' '}
                  <span className="font-medium text-[#171717]">
                    {formatCentsToBRL(historicoTarget.parcela.saldoCentavos)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoricoTarget(null)}
                className="rounded-lg p-1 text-[#737373] hover:text-[#171717]"
              >
                <X strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </div>

            {historicoLista.length === 0 ? (
              <p className="text-sm text-[#737373]">
                Nenhuma baixa registrada para esta parcela
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#fafafa] text-[#525252]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Data</th>
                      <th className="px-3 py-2 font-medium">Tipo</th>
                      <th className="px-3 py-2 text-right font-medium">Valor</th>
                      <th className="px-3 py-2 font-medium">Observação</th>
                      <th className="px-3 py-2 text-right font-medium">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#171717]/[0.06]">
                    {historicoLista.map((b) => (
                      <tr
                        key={b.id}
                        className={b.estornada === 1 ? 'bg-[#fafafa] text-[#737373]' : ''}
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
                        <td className="px-3 py-2 text-right">
                          {b.tipoOperacao !== 'ESTORNO' && b.estornada === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEstornoAlvo(b);
                                setEstornoMotivo('');
                                setEstornoData(todayISO());
                                setModalErro(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#dc2626]/25 px-2.5 py-1 text-xs font-medium text-[#dc2626] transition-colors duration-150 hover:bg-[#fef2f2]"
                            >
                              <RotateCcw strokeWidth={1.5} className="h-4 w-4" />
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
              <div className="space-y-3 rounded-lg border border-[#dc2626]/25 bg-[#fef2f2] p-4">
                <div className="text-xs font-medium text-[#dc2626]">
                  Estornar {formatCentsToBRL(estornoAlvo.valorCentavos)} (baixa de{' '}
                  {formatDateBR(estornoAlvo.dataOperacao)})
                </div>
                {modalErro && (
                  <div className="rounded-lg border border-[#dc2626]/30 bg-white px-3 py-2 text-xs text-[#dc2626]">
                    {modalErro}
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#171717]">
                      Data do estorno
                    </label>
                    <DateInput valueISO={estornoData} onChangeISO={setEstornoData} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[#171717]">
                      Motivo do estorno *
                    </label>
                    <input
                      type="text"
                      value={estornoMotivo}
                      onChange={(e) => setEstornoMotivo(e.target.value)}
                      placeholder="Ex: Lançado em duplicidade"
                      className="field-control"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEstornoAlvo(null)}
                    className="btn-secondary text-xs"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !estornoMotivo.trim() || !estornoData}
                    onClick={handleConfirmarEstorno}
                    className="btn-danger text-xs"
                  >
                    {isSubmitting ? 'Estornando...' : 'Confirmar estorno'}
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
