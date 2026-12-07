import { useEffect, useState } from 'react';
import { Download, FileText, Play } from 'lucide-react';
import type { Empresa, StatusParcela, Terceiro } from '../types/domain';
import {
  buildR3ProsoftExport,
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
      setErro(err instanceof Error ? err.message : 'Erro ao gerar relatório');
    } finally {
      setLoading(false);
    }
  };

  const handleExportarXlsx = async () => {
    if (!resultado || exporting) return;
    setExporting(true);
    setErro(null);
    try {
      const payload =
        resultado.tipo === 'R3_PAGAS'
          ? buildR3ProsoftExport(resultado.gruposFornecedores)
          : {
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
                  resultado.gruposFornecedores.reduce((acc, g) => acc + g.itens.length, 0),
                  Math.round(resultado.totalCentavos) / 100,
                ],
              },
            };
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
          reject(new Error(err.message || 'Falha ao exportar Excel'));
        };
        worker.postMessage({
          id: crypto.randomUUID(),
          type: 'BUILD_REPORT',
          ...payload,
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
      setErro(err instanceof Error ? err.message : 'Erro ao exportar .xlsx');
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
      setErro(err instanceof Error ? err.message : 'Erro ao gerar PDF');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-medium leading-[1.15] text-ink">
          Relatórios financeiros
        </h1>
        <p className="mt-1 text-sm text-ink-2">
          Somas por fornecedor, total geral e exportação local em PDF ou Excel (.xlsx)
        </p>
      </div>

      {erro && (
        <div className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger-text">
          {erro}
        </div>
      )}

      <div className="surface-card space-y-4 p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Tipo de relatório
            </label>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoRelatorio)}
              className="field-control"
            >
              {REPORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Filtrar fornecedor (opcional)
            </label>
            <TerceiroCombobox value={terceiro} onSelect={setTerceiro} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Data inicial
            </label>
            <DateInput valueISO={dataDe} onChangeISO={setDataDe} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Data final
            </label>
            <DateInput valueISO={dataAte} onChangeISO={setDataAte} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Situação
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="field-control"
            >
              <option value="TODAS">Todas</option>
              <option value="ABERTA">Abertas</option>
              <option value="PARCIAL">Parciais</option>
              <option value="QUITADA">Quitadas</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Vencimento (R6)
            </label>
            <select
              value={tipoVencimento}
              onChange={(e) => setTipoVencimento(e.target.value as typeof tipoVencimento)}
              className="field-control"
            >
              <option value="TODOS">Todos</option>
              <option value="VENCIDOS">Somente vencidos</option>
              <option value="A_VENCER">Somente a vencer</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <label className="flex items-center gap-2 text-xs font-medium text-ink-2">
            <input
              type="checkbox"
              checked={consolidado}
              onChange={(e) => setConsolidado(e.target.checked)}
              className="rounded border-ink/20 accent-accent dark:accent-accent-text"
            />
            Relatório consolidado (todas as empresas)
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleGerar}
              className="btn-primary text-xs"
            >
              <Play strokeWidth={1.5} className="h-4 w-4" />
              {loading ? 'Processando...' : 'Gerar relatório'}
            </button>
            {resultado && (
              <>
                <button
                  type="button"
                  onClick={handleExportarPdf}
                  className="btn-secondary text-xs"
                >
                  <FileText strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
                  Exportar PDF (.pdf)
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportarXlsx}
                  className="btn-secondary text-xs"
                >
                  <Download strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
                  {exporting ? 'Exportando...' : 'Exportar Excel (.xlsx)'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {resultado && (
        <div className="space-y-6">
          {resultado.gruposFornecedores.length > 0 && (
            <div className="surface-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/[0.08] px-6 py-4">
                <span className="text-sm font-medium text-ink">
                  Resumo por fornecedor ({resultado.gruposFornecedores.length})
                </span>
                <span className="text-sm font-medium tabular-nums text-ink">
                  Total geral: {formatCentsToBRL(resultado.totalCentavos)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-ink-2">
                    <tr>
                      <th className="px-4 py-3 font-medium">Código</th>
                      <th className="px-4 py-3 font-medium">CNPJ / CPF</th>
                      <th className="px-4 py-3 font-medium">Fornecedor</th>
                      <th className="px-4 py-3 text-right font-medium">Qtd. itens</th>
                      <th className="px-4 py-3 text-right font-medium">Total do fornecedor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.06]">
                    {resultado.gruposFornecedores.map((g) => (
                      <tr
                        key={`${g.terceiroCodigo}-${g.terceiroDoc}`}
                        className="transition-colors duration-150 hover:bg-canvas"
                      >
                        <td className="px-4 py-3 font-mono font-medium text-ink">
                          {g.terceiroCodigo || '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-ink-2">
                          {g.terceiroDoc || '—'}
                        </td>
                        <td className="px-4 py-3 font-medium text-ink">
                          {g.terceiroNome}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-ink-2">
                          {g.itens.length}
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums text-ink">
                          {formatCentsToBRL(g.totalCentavos)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-raised font-medium text-ink">
                    <tr>
                      <td className="px-4 py-3" colSpan={3}>
                        TOTAL GERAL (TODOS OS FORNECEDORES)
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {resultado.gruposFornecedores.reduce(
                          (acc, g) => acc + g.itens.length,
                          0,
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCentsToBRL(resultado.totalCentavos)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          <div className="surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/[0.08] px-6 py-4">
              <div className="text-sm font-medium text-ink">
                {resultado.titulo} ({resultado.linhas.filter((l) => !l.isSubtotal).length} itens)
              </div>
              <div className="text-sm font-medium tabular-nums text-ink">
                Total geral: {formatCentsToBRL(resultado.totalCentavos)}
              </div>
            </div>

            {resultado.linhas.length === 0 ? (
              <div className="p-8 text-center text-sm text-ink-3">
                Nenhum registro encontrado para os filtros informados
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-canvas text-ink-2">
                    <tr>
                      {resultado.colunas.map((c) => (
                        <th key={c} className="px-4 py-3 font-medium">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.06]">
                    {resultado.linhas.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          row.isSubtotal
                            ? 'bg-accent-soft/70 font-medium text-accent-text'
                            : 'transition-colors duration-150 hover:bg-canvas'
                        }
                      >
                        {row.celulas.map((cell, i) => (
                          <td
                            key={i}
                            className={`px-4 py-2 ${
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
                  <tfoot className="bg-raised font-medium text-ink">
                    <tr>
                      {resultado.linhaTotal.map((cell, i) => (
                        <td
                          key={i}
                          className={`px-4 py-3 ${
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
