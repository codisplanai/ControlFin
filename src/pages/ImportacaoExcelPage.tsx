import { useEffect, useState, type FormEvent } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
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
      reject(new Error(err.message || 'Falha no Web Worker do Excel'));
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
          setErro(err instanceof Error ? err.message : 'Erro ao revalidar planilha'),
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
      setErro(err instanceof Error ? err.message : 'Erro ao gerar modelo');
    }
  };

  const handleFileSelect = async (file: File | undefined) => {
    if (!file) return;
    if (!targetEmpresaId) {
      setErro('Selecione a empresa antes de importar a planilha');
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
      setErro(err instanceof Error ? err.message : 'Erro ao ler planilha Excel');
      setRawRows([]);
      setPreview([]);
    } finally {
      setLoadingParse(false);
    }
  };

  const abrirCadastroFornecedor = (g: PreviewGrupoDevolucao) => {
    setCadastroModal(g);
    setCadCodigo(g.codigoInformado);
    setCadRazao(g.razaoSocialInformada ?? '');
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
      if (rawRows.length > 0 && targetEmpresaId) {
        const updated = await validarGruposDevolucoes(rawRows, targetEmpresaId);
        setPreview(updated);
      }
    } catch (err) {
      setModalErro(err instanceof Error ? err.message : 'Erro ao cadastrar fornecedor');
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
      `Importação concluída: ${importados} devolução(ões) importada(s), ${duplicados} duplicada(s) ignorada(s) e ${erros} com pendência/erro`,
    );
    const revalidado = await validarGruposDevolucoes(rawRows, targetEmpresaId);
    setPreview(revalidado);
    setIsSubmitting(false);
  };

  const qtdOk = preview.filter((g) => g.status === 'OK').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-[#171717]">
            Importação local de devoluções
          </h1>
          <p className="mt-1 text-sm text-[#525252]">
            Leitura local em Web Worker sem alterar lançamentos existentes
          </p>
        </div>

        <button
          type="button"
          onClick={handleBaixarModelo}
          className="btn-secondary text-xs"
        >
          <Download strokeWidth={1.5} className="h-4 w-4 text-[#525252]" />
          Baixar planilha modelo (.xlsx)
        </button>
      </div>

      {erro && (
        <div className="rounded-lg border border-[#dc2626]/20 bg-[#fef2f2] px-4 py-3 text-sm text-[#dc2626]">
          {erro}
        </div>
      )}
      {resumoImportacao && (
        <div className="rounded-lg border border-[#16a34a]/20 bg-[#f0fdf4] px-4 py-3 text-sm text-[#15803d]">
          {resumoImportacao}
        </div>
      )}

      <div className="surface-card space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#525252]">
              Empresa destino *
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
                        err instanceof Error ? err.message : 'Erro ao validar planilha',
                      ),
                    );
                }
              }}
              className="field-control"
            >
              <option value="">Selecione a empresa</option>
              {empresas.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.codigo} — {emp.razaoSocial}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <label className="btn-primary cursor-pointer">
              <Upload strokeWidth={1.5} className="h-4 w-4" />
              {loadingParse ? 'Analisando planilha...' : 'Selecionar planilha (.xls / .xlsx)'}
              <input
                type="file"
                accept=".xlsx,.xls,.XLS,.XLSX"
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

        <p className="text-xs text-[#737373]">
          Aceita planilhas exportadas do sistema (colhe{' '}
          <code className="rounded bg-[#f4f4f5] px-1.5 py-0.5 text-[#171717]">Número Nota</code>,{' '}
          <code className="rounded bg-[#f4f4f5] px-1.5 py-0.5 text-[#171717]">Dt.Escritur.</code>,{' '}
          <code className="rounded bg-[#f4f4f5] px-1.5 py-0.5 text-[#171717]">Valor Contábil</code> e{' '}
          <code className="rounded bg-[#f4f4f5] px-1.5 py-0.5 text-[#171717]">Terceiro</code>) ou a planilha modelo de 8 colunas.
        </p>
      </div>

      {preview.length > 0 && (
        <div className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#171717]/[0.08] p-4">
            <div className="text-sm font-medium text-[#171717]">
              Prévia da importação ({preview.length} nota(s))
            </div>
            <button
              type="button"
              disabled={isSubmitting || qtdOk === 0}
              onClick={handleConfirmarImportacao}
              className="btn-primary text-xs"
            >
              {isSubmitting
                ? 'Importando...'
                : `Confirmar importação (${qtdOk} válida(s))`}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#525252]">
                <tr>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Fornecedor</th>
                  <th className="px-4 py-3 font-medium">NF / Escrituração</th>
                  <th className="px-4 py-3 font-medium">Parcelas</th>
                  <th className="px-4 py-3 text-right font-medium">Valor NF</th>
                  <th className="px-4 py-3 font-medium">Diagnóstico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171717]/[0.06]">
                {preview.map((g) => (
                  <tr
                    key={g.chaveGrupo}
                    className="transition-colors duration-150 hover:bg-[#fafafa]"
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium ${
                          g.status === 'OK'
                            ? 'border-[#16a34a]/20 bg-[#f0fdf4] text-[#15803d]'
                            : g.status === 'DUPLICADA'
                              ? 'border-[#b45309]/20 bg-[#fffbeb] text-[#b45309]'
                              : g.status === 'FORNECEDOR_NAO_CADASTRADO'
                                ? 'border-[#0f5c4d]/20 bg-[#eef5f3] text-[#0f5c4d]'
                                : 'border-[#dc2626]/20 bg-[#fef2f2] text-[#dc2626]'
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
                    <td className="px-4 py-3">
                      {g.terceiroCodigo ? (
                        <div>
                          <div className="font-medium text-[#171717]">
                            {g.terceiroCodigo} — {g.terceiroNome}
                          </div>
                          <div className="font-mono text-xs text-[#737373]">
                            {g.terceiroDoc}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[#525252]">
                          Cód: {g.codigoInformado || '—'} · Doc: {g.cnpjInformado || '—'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono font-medium text-[#171717]">
                        NF {g.numeroNf}
                      </div>
                      <div className="font-mono text-xs tabular-nums text-[#737373]">
                        {g.dataEmissao ? formatDateBR(g.dataEmissao) : 'Data inválida'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {g.parcelas.map((p) => (
                        <div key={p.linhaPlanilha} className="font-mono text-xs tabular-nums text-[#525252]">
                          {p.numeroFatura} · {p.vencimento ? formatDateBR(p.vencimento) : '—'} ·{' '}
                          {formatCentsToBRL(p.valorCentavos)}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-[#171717]">
                      {formatCentsToBRL(g.valorTotalCentavos)}
                    </td>
                    <td className="px-4 py-3">
                      {g.mensagens.length > 0 && (
                        <ul className="list-disc pl-4 text-[#525252]">
                          {g.mensagens.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      )}
                      {g.status === 'FORNECEDOR_NAO_CADASTRADO' && (
                        <button
                          type="button"
                          onClick={() => abrirCadastroFornecedor(g)}
                          className="btn-secondary mt-2 px-3 py-1 text-xs"
                        >
                          <Plus strokeWidth={1.5} className="h-4 w-4 text-[#0f5c4d]" />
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#171717]/40 p-4">
          <form
            onSubmit={handleSalvarFornecedorInline}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#171717]/[0.1] bg-white p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
          >
            <h3 className="text-base font-medium text-[#171717]">
              Cadastrar fornecedor ausente
            </h3>
            {modalErro && (
              <div className="rounded-lg border border-[#dc2626]/20 bg-[#fef2f2] px-3 py-2 text-xs text-[#dc2626]">
                {modalErro}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Código
              </label>
              <input
                type="text"
                value={cadCodigo}
                onChange={(e) => setCadCodigo(e.target.value)}
                className="field-control font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                Razão social / Nome *
              </label>
              <input
                type="text"
                required
                value={cadRazao}
                onChange={(e) => setCadRazao(e.target.value)}
                className="field-control"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#525252]">
                CNPJ / CPF *
              </label>
              <input
                type="text"
                required
                value={cadDoc}
                onChange={(e) => setCadDoc(e.target.value)}
                className="field-control font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCadastroModal(null)}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary"
              >
                {isSubmitting ? 'Salvando...' : 'Salvar e revalidar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
