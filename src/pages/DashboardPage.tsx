import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Building2 } from 'lucide-react';
import { db } from '../db/database';
import type { Empresa } from '../types/domain';
import { formatCentsToBRL } from '../utils/money';
import { formatDateBR, todayISO } from '../utils/dates';
import { DateInput } from '../components/ui/DateInput';
import { StatusBadge } from '../components/ui/StatusBadge';
import type { AppRoute } from '../components/layout/AppShell';

interface DashboardPageProps {
  empresaAtiva: Empresa | null;
  onNavigate: (route: AppRoute) => void;
}

export function DashboardPage({ empresaAtiva, onNavigate }: DashboardPageProps) {
  const hoje = todayISO();
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const [dataDe, setDataDe] = useState(inicioMes);
  const [dataAte, setDataAte] = useState(hoje);

  const resumo = useLiveQuery(async () => {
    if (!empresaAtiva) return null;

    const [parcelas, baixas] = await Promise.all([
      db.parcelas.where('empresaId').equals(empresaAtiva.id).toArray(),
      db.baixas.where('empresaId').equals(empresaAtiva.id).toArray(),
    ]);

    let pagarAberto = 0;
    let receberAberto = 0;
    let pagarVencidas = 0;
    let receberVencidas = 0;
    const proximos: typeof parcelas = [];

    for (const p of parcelas) {
      if (p.status !== 'ABERTA' && p.status !== 'PARCIAL') continue;
      if (p.tipo === 'PAGAR') {
        pagarAberto += p.saldoCentavos;
        if (p.vencimento < hoje) pagarVencidas += p.saldoCentavos;
      } else {
        receberAberto += p.saldoCentavos;
        if (p.vencimento < hoje) receberVencidas += p.saldoCentavos;
      }
      proximos.push(p);
    }

    let pagamentosPeriodo = 0;
    let recebimentosPeriodo = 0;
    for (const b of baixas) {
      if (b.tipoOperacao === 'ESTORNO' || b.estornada === 1) continue;
      if (dataDe && b.dataOperacao < dataDe) continue;
      if (dataAte && b.dataOperacao > dataAte) continue;
      if (b.tipo === 'PAGAR') pagamentosPeriodo += b.valorCentavos;
      else recebimentosPeriodo += b.valorCentavos;
    }

    proximos.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const topProximos = proximos.slice(0, 10);
    const titulos = await db.titulos.bulkGet([
      ...new Set(topProximos.map((p) => p.tituloId)),
    ]);
    const titulosMap = new Map(
      titulos.filter((t): t is NonNullable<typeof t> => Boolean(t)).map((t) => [t.id, t]),
    );

    return {
      pagarAberto,
      receberAberto,
      pagarVencidas,
      receberVencidas,
      pagamentosPeriodo,
      recebimentosPeriodo,
      proximos: topProximos.map((p) => ({
        parcela: p,
        titulo: titulosMap.get(p.tituloId),
      })),
    };
  }, [empresaAtiva?.id, dataDe, dataAte, hoje]);

  if (!empresaAtiva) {
    return (
      <div className="surface-card p-6">
        <div className="flex items-start gap-4">
          <Building2 strokeWidth={1.5} className="mt-1 h-4 w-4 shrink-0 text-[#525252]" />
          <div className="space-y-3">
            <div>
              <h1 className="text-lg font-medium text-[#171717]">
                Nenhuma empresa selecionada
              </h1>
              <p className="mt-1 text-sm text-[#525252]">
                Cadastre ou selecione uma empresa para isolar lançamentos, baixas e relatórios.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('empresas')}
              className="btn-primary"
            >
              Cadastrar empresa
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pagar = resumo?.pagarAberto ?? 0;
  const receber = resumo?.receberAberto ?? 0;
  const totalCarteira = pagar + receber;
  const pagarEmDia = Math.max(0, pagar - (resumo?.pagarVencidas ?? 0));
  const pagarPct = totalCarteira > 0 ? Math.round((pagar / totalCarteira) * 100) : 0;
  const receberPct = totalCarteira > 0 ? 100 - pagarPct : 0;
  const vencidoTotal = (resumo?.pagarVencidas ?? 0) + (resumo?.receberVencidas ?? 0);
  const vencidoPct = totalCarteira > 0 ? Math.round((vencidoTotal / totalCarteira) * 100) : 0;

  return (
    <div className="space-y-8">
      {/* Cabeçalho de página + filtro de período */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#737373]">
            Posição financeira da empresa
          </p>
          <h1 className="mt-1 text-[28px] font-medium leading-[1.15] text-[#171717]">
            {empresaAtiva.codigo} — {empresaAtiva.razaoSocial}
          </h1>
          {empresaAtiva.cnpj && (
            <p className="mt-1 font-mono text-xs text-[#737373]">
              CNPJ {empresaAtiva.cnpj}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Baixas de
            </label>
            <DateInput valueISO={dataDe} onChangeISO={setDataDe} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Até
            </label>
            <DateInput valueISO={dataAte} onChangeISO={setDataAte} />
          </div>
        </div>
      </div>

      {/* Momento principal: Duplicatas a Pagar vs Devoluções a Receber + barra proporcional */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="surface-card p-6 lg:col-span-8">
          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <div className="text-xs font-medium text-[#525252]">
                Duplicatas a pagar em aberto
              </div>
              <div className="mt-2 text-[32px] font-medium leading-none tabular-nums text-[#171717]">
                {formatCentsToBRL(pagar)}
              </div>
              <div className="mt-2 text-xs tabular-nums text-[#737373]">
                {formatCentsToBRL(pagarEmDia)} a vencer · {formatCentsToBRL(resumo?.pagarVencidas ?? 0)} vencido
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-[#525252]">
                Devoluções a receber em aberto
              </div>
              <div className="mt-2 text-[32px] font-medium leading-none tabular-nums text-[#0f5c4d]">
                {formatCentsToBRL(receber)}
              </div>
              <div className="mt-2 text-xs tabular-nums text-[#737373]">
                {receberPct}% da carteira aberta · {formatCentsToBRL(resumo?.receberVencidas ?? 0)} vencido
              </div>
            </div>
          </div>

          {/* Barra proporcional real da carteira */}
          <div className="mt-6 space-y-2 border-t border-[#171717]/[0.08] pt-4">
            <div className="flex items-center justify-between text-xs text-[#525252]">
              <span>Composição da carteira em aberto</span>
              <span className="font-mono tabular-nums text-[#737373]">
                {pagarPct}% pagar · {receberPct}% receber · {vencidoPct}% vencido
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded bg-[#f4f4f5]">
              {totalCarteira > 0 && (
                <>
                  <div
                    title={`Duplicatas a pagar em dia: ${formatCentsToBRL(pagarEmDia)}`}
                    className="h-full bg-[#171717]"
                    style={{ width: `${Math.round((pagarEmDia / totalCarteira) * 100)}%` }}
                  />
                  <div
                    title={`Títulos vencidos: ${formatCentsToBRL(vencidoTotal)}`}
                    className="h-full bg-[#dc2626]"
                    style={{ width: `${vencidoPct}%` }}
                  />
                  <div
                    title={`Devoluções a receber em dia: ${formatCentsToBRL(Math.max(0, receber - (resumo?.receberVencidas ?? 0)))}`}
                    className="h-full bg-[#0f5c4d]"
                    style={{
                      width: `${Math.max(
                        0,
                        100 -
                          Math.round((pagarEmDia / totalCarteira) * 100) -
                          vencidoPct,
                      )}%`,
                    }}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {/* Saldo líquido da carteira */}
        <div className="surface-card flex flex-col justify-between p-6 lg:col-span-4">
          <div>
            <div className="text-xs font-medium text-[#525252]">
              Posição líquida em aberto
            </div>
            <div className="mt-2 text-[32px] font-medium leading-none tabular-nums text-[#171717]">
              {formatCentsToBRL(receber - pagar)}
            </div>
            <p className="mt-2 text-xs text-[#737373]">
              Diferença entre devoluções a receber e duplicatas a pagar nesta empresa
            </p>
          </div>
          <div className="mt-4 flex gap-2 border-t border-[#171717]/[0.08] pt-4">
            <button
              type="button"
              onClick={() => onNavigate('duplicatas')}
              className="btn-secondary flex-1 text-xs"
            >
              Lançar duplicata
            </button>
            <button
              type="button"
              onClick={() => onNavigate('relatorios')}
              className="btn-primary flex-1 text-xs"
            >
              Ver relatórios
            </button>
          </div>
        </div>
      </div>

      {/* 4 métricas compactas em linha — apenas números, sem ícones decorativos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCell
          label="Duplicatas vencidas"
          value={formatCentsToBRL(resumo?.pagarVencidas ?? 0)}
          danger={(resumo?.pagarVencidas ?? 0) > 0}
        />
        <MetricCell
          label="Devoluções vencidas"
          value={formatCentsToBRL(resumo?.receberVencidas ?? 0)}
          danger={(resumo?.receberVencidas ?? 0) > 0}
        />
        <MetricCell
          label="Pagamentos no período"
          value={formatCentsToBRL(resumo?.pagamentosPeriodo ?? 0)}
        />
        <MetricCell
          label="Recebimentos no período"
          value={formatCentsToBRL(resumo?.recebimentosPeriodo ?? 0)}
        />
      </div>

      {/* Próximos vencimentos */}
      <div className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#171717]/[0.08] px-6 py-4">
          <h2 className="text-sm font-medium text-[#171717]">
            Próximos vencimentos em aberto
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('baixas')}
            className="text-xs font-medium text-[#0f5c4d] hover:underline"
          >
            Ir para pagamentos e recebimentos →
          </button>
        </div>

        {!resumo || resumo.proximos.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#737373]">
            Nenhum título em aberto para esta empresa
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#525252]">
                <tr>
                  <th className="px-4 py-3 font-medium">Carteira</th>
                  <th className="px-4 py-3 font-medium">Fornecedor</th>
                  <th className="px-4 py-3 font-medium">NF / Fatura</th>
                  <th className="px-4 py-3 font-medium">Vencimento</th>
                  <th className="px-4 py-3 font-medium">Situação</th>
                  <th className="px-4 py-3 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171717]/[0.06]">
                {resumo.proximos.map(({ parcela, titulo }) => {
                  const vencida = parcela.vencimento < hoje;
                  return (
                    <tr
                      key={parcela.id}
                      className="transition-colors duration-150 hover:bg-[#fafafa]"
                    >
                      <td className="px-4 py-3 font-medium text-[#525252]">
                        {parcela.tipo === 'PAGAR' ? 'A pagar' : 'A receber'}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#171717]">
                        <span className="font-mono text-[#737373]">
                          {parcela.terceiroCodigo}
                        </span>{' '}
                        — {titulo?.terceiroNomeSnapshot || ''}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#525252]">
                        {titulo?.numeroNf} ({parcela.numeroFatura})
                      </td>
                      <td
                        className={`px-4 py-3 font-mono tabular-nums ${
                          vencida ? 'font-medium text-[#dc2626]' : 'text-[#525252]'
                        }`}
                      >
                        {formatDateBR(parcela.vencimento)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tipo={parcela.tipo}
                          status={parcela.status}
                          vencimento={parcela.vencimento}
                        />
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-[#171717]">
                        {formatCentsToBRL(parcela.saldoCentavos)}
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
  );
}

function MetricCell({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="surface-card p-4">
      <div className="text-xs font-medium text-[#525252]">{label}</div>
      <div
        className={`mt-2 text-2xl font-medium leading-none tabular-nums ${
          danger ? 'text-[#dc2626]' : 'text-[#171717]'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
