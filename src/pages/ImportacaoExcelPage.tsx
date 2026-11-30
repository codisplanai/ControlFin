import { useEffect, useState, type FormEvent } from 'react';
import { Download, FileSpreadsheet, Plus, Upload } from 'lucide-react';
import type { Empresa } from '../types/domain';
import {
  validarGruposDevolucoes,
  type PreviewGrupoDevolucao,
  type RawDevolucaoRow,
} from '../workers/excelCore';
import type { ExcelWorkerResponse } from '../workers/excel.worker';
import { criarTituloComParcelas } from '../services/titulosService';
import { salvarTerceiroManual } from '../services/terceirosService';
import { formatCentsToBRL } from '../utils/money';
import { formatDateBR } from '../utils/dates';

interface ImportacaoExcelPageProps {
  empresas: Empresa[];
  empresaAtiva: Empresa | null;
}

function runExcelWorker<T>(msg: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('../workers/excel.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (ev: MessageEvent<ExcelWorkerResponse>) => {
      worker.terminate();
      if (ev.data.ok) resolve(ev.data.data as T);
      else reject(new Error(ev.data.error));
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Falha no Web Worker do Excel.'));
    };
    worker.postMessage(msg);
  });
}

function downloadArrayBuffer(buffer: ArrayBuffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportacaoExcelPage({
  empresas,
  empresaAtiva,
}: ImportacaoExcelPageProps) {
  const [empresaId, setEmpresaId] = useState(empresaAtiva?.id ?? '');
  const [rawRows, setRawRows] = useState<RawDevolucaoRow[]>([]);
  const [preview, setPreview] = useState<PreviewGrupoDevolucao[]>([]);
  const [loadingParse, setLoadingParse] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [modalErro, setModalErro] = useState<string | null>(null);
  const [resumoImportacao, setResumoImportacao] = useState<string | null>(null);

  // Modal inline para cadastrar fornecedor ausente sem perder prévia
  const [cadastroModal, setCadastroModal] = useState<PreviewGrupoDevolucao | null>(null);
  const [cadCodigo, setCadCodigo] = useState('');
  const [cadRazao, setCadRazao] = useState('');
  const [cadDoc, setCadDoc] = useState('');

  const targetEmpresaId = empresaId;

  useEffect(() => {
    const nextId = empresaAtiva?.id ?? '';
    setEmpresaId(nextId);
    setResumoImportacao(null);
    if (!nextId) {
      setPreview([]);
      return;
    }
    if (rawRows.length > 0) {
      validarGruposDevolucoes(rawRows, nextId)
        .then(setPreview)
        .catch((err) =>
          setErro(err instanceof Error ? err.message : 'Erro ao revalidar planilha.'),
        );
    }
  }, [empresaAtiva?.id]);

  const handleBaixarModelo = async () => {
    setErro(null);
    try {
      const buffer = await runExcelWorker<ArrayBuffer>({
        id: crypto.randomUUID(),
        type: 'BUILD_TEMPLATE',
      });
      downloadArrayBuffer(buffer, 'modelo-devolucoes.xlsx');
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao gerar modelo.');
    }
  };

  const handleFileSelect = async (file: File | undefined) => {
    if (!file) return;
    if (!targetEmpresaId) {
      setErro('Selecione a empresa antes de importar a planilha.');
      return;
    }
    setLoadingParse(true);
    setErro(null);
    setResumoImportacao(null);
    try {
      const buffer = await file.arrayBuffer();
      const res = await runExcelWorker<{
        raw: RawDevolucaoRow[];
        preview: PreviewGrupoDevolucao[];
      }>({
        id: crypto.randomUUID(),
        type: 'PARSE_AND_VALIDATE',
        buffer,
        empresaId: targetEmpresaId,
      });
      setRawRows(res.raw);
      setPreview(res.preview);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao ler planilha Excel.');
      setRawRows([]);
      setPreview([]);
    } finally {
      setLoadingParse(false);
    }
  };

  const abrirCadastroFornecedor = (g: PreviewGrupoDevolucao) => {
    setCadastroModal(g);
    setCadCodigo(g.codigoInformado);
    setCadRazao('');
    setCadDoc(g.cnpjInformado);
    setModalErro(null);
  };

  const handleSalvarFornecedorInline = async (e: FormEvent) => {
    e.preventDefault();
    if (!cadastroModal || isSubmitting) return;
    setIsSubmitting(true);
    setModalErro(null);
    try {
      await salvarTerceiroManual({
        codigo: cadCodigo.trim() || undefined,
        razaoSocial: cadRazao,
        documentoOriginal: cadDoc,
        origem: 'EXCEL',
      });
      setCadastroModal(null);
      // Revalida a prévia mantendo todas as linhas da planilha carregada
      if (rawRows.length > 0 && targetEmpresaId) {
        const updated = await validarGruposDevolucoes(rawRows, targetEmpresaId);
        setPreview(updated);
      }
    } catch (err) {
      setModalErro(err instanceof Error ? err.message : 'Erro ao cadastrar fornecedor.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmarImportacao = async () => {
    if (isSubmitting || !targetEmpresaId) return;
    const validos = preview.filter((g) => g.status === 'OK');
    if (validos.length === 0) return;

    setIsSubmitting(true);
    setErro(null);
    let importados = 0;
    let falhas = 0;

    for (const g of validos) {
      try {
        await criarTituloComParcelas({
          empresaId: targetEmpresaId,
          tipo: 'RECEBER',
          terceiroCodigo: g.terceiroCodigo!,
          dataEmissao: g.dataEmissao!,
          numeroNf: g.numeroNf,
          valorTotalCentavos: g.valorTotalCentavos,
          parcelas: g.parcelas.map((p) => ({
            numeroFatura: p.numeroFatura,
            vencimento: p.vencimento!,
            valorCentavos: p.valorCentavos,
          })),
          origem: 'EXCEL',
        });
        importados++;
      } catch {
        falhas++;
      }
    }

    const duplicados = preview.filter((g) => g.status === 'DUPLICADA').length;
    const erros =
      preview.filter(
        (g) => g.status === 'ERRO' || g.status === 'FORNECEDOR_NAO_CADASTRADO',
      ).length + falhas;

    setResumoImportacao(
      `Importação concluída: ${importados} nota(s) de devolução importada(s), ${duplicados} duplicada(s) ignorada(s) e ${erros} com pendência/erro.`,
    );
    const revalidado = await validarGruposDevolucoes(rawRows, targetEmpresaId);
    setPreview(revalidado);
    setIsSubmitting(false);
  };

  const qtdOk = preview.filter((g) => g.status === 'OK').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Importação Local de Devoluções (.xlsx)
          </h1>
          <p className="text-sm text-slate-600">
            Processamento 100% local via SheetJS em Web Worker. Nenhum lançamento anterior é apagado.
          </p>
        </div>

        <button
          type="button"
          onClick={handleBaixarModelo}
          className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" />
          Baixar planilha modelo (.xlsx)
        </button>
      </div>

      {erro && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {erro}
        </div>
      )}
      {resumoImportacao && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {resumoImportacao}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              1. Empresa destino *
            </label>
            <select
              value={targetEmpresaId}
              onChange={(e) => {
                const nextId = e.target.value;
                setEmpresaId(nextId);
                if (!nextId) {
                  setPreview([]);
                  return;
                }
                if (rawRows.length > 0) {
                  validarGruposDevolucoes(rawRows, nextId)
                    .then(setPreview)
                    .catch((err) =>
                      setErro(
                        err instanceof Error ? err.message : 'Erro ao validar planilha.',
                      ),
                    );
                }
              }}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Selecione a empresa...</option>
              {empresas.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.codigo} — {emp.razaoSocial}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
              <Upload className="h-4 w-4" />
              {loadingParse ? 'Analisando planilha...' : '2. Selecionar arquivo .xlsx'}
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  handleFileSelect(file);
                }}
              />
            </label>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Colunas esperadas: <code className="rounded bg-slate-100 px-1">Código fornecedor</code> |{' '}
          <code className="rounded bg-slate-100 px-1">CNPJ</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Data NF</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Número NF</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Valor NF</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Fatura</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Vencimento</code> |{' '}
          <code className="rounded bg-slate-100 px-1">Valor parcela</code>
        </p>
      </div>

      {preview.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Prévia da Importação ({preview.length} nota(s) agrupada(s))
            </div>
            <button
              type="button"
              disabled={isSubmitting || qtdOk === 0}
              onClick={handleConfirmarImportacao}
              className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {isSubmitting
                ? 'Importando...'
                : `Confirmar Importação (${qtdOk} válida(s))`}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Fornecedor</th>
                  <th className="px-3 py-2.5 font-medium">NF / Emissão</th>
                  <th className="px-3 py-2.5 font-medium">Parcelas</th>
                  <th className="px-3 py-2.5 text-right font-medium">Valor NF</th>
                  <th className="px-3 py-2.5 font-medium">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.map((g) => (
                  <tr key={g.chaveGrupo} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          g.status === 'OK'
                            ? 'bg-emerald-50 text-emerald-700'
                            : g.status === 'DUPLICADA'
                              ? 'bg-amber-50 text-amber-800'
                              : g.status === 'FORNECEDOR_NAO_CADASTRADO'
                                ? 'bg-sky-50 text-sky-800'
                                : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {g.status === 'OK'
                          ? 'Pronta'
                          : g.status === 'DUPLICADA'
                            ? 'Duplicada'
                            : g.status === 'FORNECEDOR_NAO_CADASTRADO'
                              ? 'Sem cadastro'
                              : 'Erro'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {g.terceiroCodigo ? (
                        <div>
                          <div className="font-medium text-slate-900">
                            {g.terceiroCodigo} — {g.terceiroNome}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {g.terceiroDoc}
                          </div>
                        </div>
                      ) : (
                        <div className="text-slate-700">
                          Cód: {g.codigoInformado || '—'} | Doc: {g.cnpjInformado || '—'}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold">NF {g.numeroNf}</div>
                      <div className="text-[11px] text-slate-500">
                        {g.dataEmissao ? formatDateBR(g.dataEmissao) : 'Data inválida'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {g.parcelas.map((p) => (
                        <div key={p.linhaPlanilha} className="font-mono text-[11px]">
                          {p.numeroFatura} | {p.vencimento ? formatDateBR(p.vencimento) : '—'} |{' '}
                          {formatCentsToBRL(p.valorCentavos)}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatCentsToBRL(g.valorTotalCentavos)}
                    </td>
                    <td className="px-3 py-2.5">
                      {g.mensagens.length > 0 && (
                        <ul className="list-disc pl-4 text-slate-600">
                          {g.mensagens.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      )}
                      {g.status === 'FORNECEDOR_NAO_CADASTRADO' && (
                        <button
                          type="button"
                          onClick={() => abrirCadastroFornecedor(g)}
                          className="mt-1 inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-700"
                        >
                          <Plus className="h-3 w-3" />
                          Cadastrar fornecedor
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {cadastroModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSalvarFornecedorInline}
            className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl space-y-3"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Cadastrar Fornecedor Ausente
            </h3>
            {modalErro && (
              <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {modalErro}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700">Código</label>
              <input
                type="text"
                value={cadCodigo}
                onChange={(e) => setCadCodigo(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Razão social / Nome *
              </label>
              <input
                type="text"
                required
                value={cadRazao}
                onChange={(e) => setCadRazao(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">CNPJ / CPF *</label>
              <input
                type="text"
                required
                value={cadDoc}
                onChange={(e) => setCadDoc(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCadastroModal(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {isSubmitting ? 'Salvando...' : 'Salvar e Revalidar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

