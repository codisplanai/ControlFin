import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { db } from '../db/database';
import type { Empresa } from '../types/domain';
import { formatCentsToBRL } from '../utils/money';
import { formatDateBR, todayISO } from '../utils/dates';
import { DateInput } from '../components/ui/DateInput';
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
    const topProximos = proximos.slice(0, 8);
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
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6">
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 h-5 w-5 text-amber-700" />
          <div>
            <h2 className="text-base font-semibold text-amber-950">
              Cadastre ou selecione uma empresa para começar
            </h2>
            <p className="mt-1 text-sm text-amber-800">
              Todos os lançamentos, baixas e relatórios são isolados por empresa.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('empresas')}
              className="mt-3 rounded-md bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800"
            >
              Ir para Empresas
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <span className="text-xs font-medium uppercase tracking-wider text-emerald-700">
            Posição financeira local
          </span>
          <h1 className="text-xl font-bold text-slate-900">
            {empresaAtiva.codigo} — {empresaAtiva.razaoSocial}
          </h1>
          {empresaAtiva.cnpj && (
            <p className="text-xs text-slate-500">CNPJ: {empresaAtiva.cnpj}</p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Período (Baixas de)
            </label>
            <DateInput valueISO={dataDe} onChangeISO={setDataDe} />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Até</label>
            <DateInput valueISO={dataAte} onChangeISO={setDataAte} />
          </div>
        </div>
      </div>

      {/* 6 KPIs reativos */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          title="Duplicatas a Pagar (Aberto)"
          value={formatCentsToBRL(resumo?.pagarAberto ?? 0)}
          icon={ArrowUpCircle}
          tone="sky"
        />
        <KpiCard
          title="Devoluções a Receber (Aberto)"
          value={formatCentsToBRL(resumo?.receberAberto ?? 0)}
          icon={ArrowDownCircle}
          tone="emerald"
        />
        <KpiCard
          title="Duplicatas Vencidas"
          value={formatCentsToBRL(resumo?.pagarVencidas ?? 0)}
          icon={AlertCircle}
          tone="rose"
        />
        <KpiCard
          title="Devoluções Vencidas"
          value={formatCentsToBRL(resumo?.receberVencidas ?? 0)}
          icon={Clock}
          tone="amber"
        />
        <KpiCard
          title="Pagamentos Realizados no Período"
          value={formatCentsToBRL(resumo?.pagamentosPeriodo ?? 0)}
          icon={CheckCircle2}
          tone="slate"
        />
        <KpiCard
          title="Recebimentos Realizados no Período"
          value={formatCentsToBRL(resumo?.recebimentosPeriodo ?? 0)}
          icon={CheckCircle2}
          tone="emerald"
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Próximos vencimentos / títulos em aberto
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('baixas')}
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            Ir para Pagamentos e Recebimentos →
          </button>
        </div>

        {!resumo || resumo.proximos.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            Nenhum título em aberto para esta empresa.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Carteira</th>
                  <th className="px-4 py-2.5 font-medium">Fornecedor</th>
                  <th className="px-4 py-2.5 font-medium">NF / Fatura</th>
                  <th className="px-4 py-2.5 font-medium">Vencimento</th>
                  <th className="px-4 py-2.5 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {resumo.proximos.map(({ parcela, titulo }) => {
                  const vencida = parcela.vencimento < hoje;
                  return (
                    <tr key={parcela.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            parcela.tipo === 'PAGAR'
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {parcela.tipo === 'PAGAR' ? 'A Pagar' : 'A Receber'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {parcela.terceiroCodigo} — {titulo?.terceiroNomeSnapshot || ''}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {titulo?.numeroNf} ({parcela.numeroFatura})
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          vencida ? 'text-rose-700' : 'text-slate-700'
                        }`}
                      >
                        {formatDateBR(parcela.vencimento)}
                        {vencida ? ' (Vencida)' : ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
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

function KpiCard({
  title,
  value,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string;
  icon: typeof ArrowUpCircle;
  tone: 'sky' | 'emerald' | 'rose' | 'amber' | 'slate';
}) {
  const toneMap = {
    sky: 'bg-sky-50 text-sky-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    rose: 'bg-rose-50 text-rose-700',
    amber: 'bg-amber-50 text-amber-700',
    slate: 'bg-slate-100 text-slate-700',
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{title}</span>
        <span className={`rounded-md p-1.5 ${toneMap[tone]}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}

