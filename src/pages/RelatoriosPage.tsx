import { useEffect, useState } from 'react';
import { BarChart3, Download, FileText, Play } from 'lucide-react';
import type { Empresa, StatusParcela, Terceiro } from '../types/domain';
import {
  gerarRelatorio,
  type RelatorioResultado,
  type TipoRelatorio,
} from '../services/relatoriosService';
import type { ExcelWorkerResponse } from '../workers/excel.worker';
import { baixarRelatorioPdf } from '../utils/reportPdf';
import { formatCentsToBRL } from '../utils/money';
import { DateInput } from '../components/ui/DateInput';
import { TerceiroCombobox } from '../components/ui/TerceiroCombobox';

interface RelatoriosPageProps {
  empresaAtiva: Empresa | null;
}

const REPORT_OPTIONS: Array<{ id: TipoRelatorio; label: string }> = [
  { id: 'R1_A_PAGAR', label: 'Relatório 1 — Duplicatas a pagar (saldo pendente)' },
  { id: 'R2_A_RECEBER', label: 'Relatório 2 — Devoluções a receber (saldo pendente)' },
  { id: 'R3_PAGAS', label: 'Relatório 3 — Duplicatas pagas (baixas no período)' },
  { id: 'R4_RECEBIDAS', label: 'Relatório 4 — Devoluções recebidas (baixas no período)' },
  { id: 'R5_POSICAO_FORNECEDOR', label: 'Relatório 5 — Posição por fornecedor' },
  { id: 'R6_VENCIMENTOS', label: 'Relatório 6 — Vencimentos (vencidos e a vencer)' },
];

export function RelatoriosPage({ empresaAtiva }: RelatoriosPageProps) {
  const [tipo, setTipo] = useState<TipoRelatorio>('R1_A_PAGAR');
  const [consolidado, setConsolidado] = useState(false);
  const [terceiro, setTerceiro] = useState<Terceiro | null>(null);
  const [dataDe, setDataDe] = useState('');
  const [dataAte, setDataAte] = useState('');
  const [status, setStatus] = useState<StatusParcela | 'TODAS'>('TODAS');
  const [tipoVencimento, setTipoVencimento] = useState<'TODOS' | 'VENCIDOS' | 'A_VENCER'>('TODOS');

  const [resultado, setResultado] = useState<RelatorioResultado | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setResultado(null);
    setErro(null);
  }, [empresaAtiva?.id]);

  const handleGerar = async () => {
    if (loading) return;
    setLoading(true);
    setErro(null);
    try {
      const res = await gerarRelatorio(tipo, {
        empresaId: empresaAtiva?.id ?? '',
        consolidado,
        terceiroCodigo: terceiro?.codigo,
        dataDe: dataDe || undefined,
        dataAte: dataAte || undefined,
        status,
        tipoVencimento,
      });
      setResultado(res);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao gerar relatório.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportarXlsx = async () => {
    if (!resultado || exporting) return;
    setExporting(true);
    setErro(null);
    try {
      const totalItens = resultado.gruposFornecedores.reduce(
        (acc, g) => acc + g.itens.length,
        0,
      );
      const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        const worker = new Worker(
          new URL('../workers/excel.worker.ts', import.meta.url),
          { type: 'module' },
        );
        worker.onmessage = (ev: MessageEvent<ExcelWorkerResponse>) => {
          worker.terminate();
          if (ev.data.ok) resolve(ev.data.data as ArrayBuffer);
          else reject(new Error(ev.data.error));
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(new Error(err.message || 'Falha ao exportar Excel.'));
        };
        worker.postMessage({
          id: crypto.randomUUID(),
          type: 'BUILD_REPORT',
          tituloAba: resultado.tituloAba,
          headers: resultado.colunas,
          rows: resultado.linhas.map((l) => l.celulas),
          totalRow: resultado.linhaTotal,
          resumoFornecedores: {
            headers: ['Código', 'CNPJ / CPF', 'Fornecedor', 'Qtd. Títulos', 'Total (R$)'],
            rows: resultado.gruposFornecedores.map((g) => [
              g.terceiroCodigo,
              g.terceiroDoc,
              g.terceiroNome,
              g.itens.length,
              Math.round(g.totalCentavos) / 100,
            ]),
            totalRow: [
              'TOTAL GERAL',
              '',
              `${resultado.gruposFornecedores.length} fornecedor(es)`,
              totalItens,
              Math.round(resultado.totalCentavos) / 100,
            ],
          },
        });
      });

      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = resultado.tipo.toLowerCase();
      a.download = `controlfin-${slug}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao exportar .xlsx.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportarPdf = () => {
    if (!resultado) return;
    setErro(null);
    try {
      baixarRelatorioPdf(resultado);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao gerar PDF.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Relatórios Financeiros (Locais)
        </h1>
        <p className="text-sm text-slate-600">
          Com somas por fornecedor, soma geral e exportação local em PDF (modelo fiscal) ou Excel (.xlsx).
        </p>
      </div>

      {erro && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {erro}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tipo de Relatório
            </label>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoRelatorio)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {REPORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Filtrar Fornecedor (opcional)
            </label>
            <TerceiroCombobox value={terceiro} onSelect={setTerceiro} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Data inicial
            </label>
            <DateInput valueISO={dataDe} onChangeISO={setDataDe} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Data final
            </label>
            <DateInput valueISO={dataAte} onChangeISO={setDataAte} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Situação
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="TODAS">Todas</option>
              <option value="ABERTA">Abertas</option>
              <option value="PARCIAL">Parciais</option>
              <option value="QUITADA">Quitadas</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Vencimento (R6)
            </label>
            <select
              value={tipoVencimento}
              onChange={(e) => setTipoVencimento(e.target.value as typeof tipoVencimento)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="VENCIDOS">Somente vencidos</option>
              <option value="A_VENCER">Somente a vencer</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={consolidado}
              onChange={(e) => setConsolidado(e.target.checked)}
              className="rounded border-slate-300"
            />
            Relatório consolidado (todas as empresas) — padrão: apenas empresa selecionada
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleGerar}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {loading ? 'Processando...' : 'Gerar Relatório'}
            </button>
            {resultado && (
              <>
                <button
                  type="button"
                  onClick={handleExportarPdf}
                  className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
                >
                  <FileText className="h-4 w-4" />
                  Exportar PDF (.pdf)
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportarXlsx}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {exporting ? 'Exportando...' : 'Exportar Excel (.xlsx)'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {resultado && (
        <div className="space-y-6">
          {/* Resumo por Fornecedor */}
          {resultado.gruposFornecedores.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <span className="text-sm font-semibold text-slate-900">
                  Resumo por Fornecedor ({resultado.gruposFornecedores.length} fornecedor(es))
                </span>
                <span className="text-sm font-bold tabular-nums text-slate-900">
                  Total Geral: {formatCentsToBRL(resultado.totalCentavos)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Código</th>
                      <th className="px-3 py-2 font-medium">CNPJ / CPF</th>
                      <th className="px-3 py-2 font-medium">Fornecedor</th>
                      <th className="px-3 py-2 text-right font-medium">Qtd. Itens</th>
                      <th className="px-3 py-2 text-right font-medium">Total do Fornecedor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resultado.gruposFornecedores.map((g) => (
                      <tr key={`${g.terceiroCodigo}-${g.terceiroDoc}`} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                          {g.terceiroCodigo || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600">
                          {g.terceiroDoc || '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {g.terceiroNome}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {g.itens.length}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                          {formatCentsToBRL(g.totalCentavos)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 font-bold text-slate-900">
                    <tr>
                      <td className="px-3 py-2.5" colSpan={3}>
                        TOTAL GERAL (TODOS OS FORNECEDORES)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {resultado.gruposFornecedores.reduce(
                          (acc, g) => acc + g.itens.length,
                          0,
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatCentsToBRL(resultado.totalCentavos)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Detalhamento */}
          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <BarChart3 className="h-4 w-4 text-emerald-700" />
                {resultado.titulo} ({resultado.linhas.filter((l) => !l.isSubtotal).length} itens)
              </div>
              <div className="text-sm font-bold tabular-nums text-slate-900">
                Total geral: {formatCentsToBRL(resultado.totalCentavos)}
              </div>
            </div>

            {resultado.linhas.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Nenhum registro encontrado para os filtros informados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      {resultado.colunas.map((c) => (
                        <th key={c} className="px-3 py-2.5 font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resultado.linhas.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          row.isSubtotal
                            ? 'bg-emerald-50/70 font-semibold text-slate-900'
                            : 'hover:bg-slate-50'
                        }
                      >
                        {row.celulas.map((cell, i) => (
                          <td
                            key={i}
                            className={`px-3 py-2 ${
                              typeof cell === 'number'
                                ? 'text-right tabular-nums font-medium'
                                : ''
                            }`}
                          >
                            {typeof cell === 'number'
                              ? cell.toLocaleString('pt-BR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })
                              : cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 font-semibold text-slate-900">
                    <tr>
                      {resultado.linhaTotal.map((cell, i) => (
                        <td
                          key={i}
                          className={`px-3 py-2.5 ${
                            typeof cell === 'number' ? 'text-right tabular-nums' : ''
                          }`}
                        >
                          {typeof cell === 'number'
                            ? cell.toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : cell}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
