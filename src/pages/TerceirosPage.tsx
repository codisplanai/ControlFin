import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Edit2, FileUp, Plus, Search, Square, Users } from 'lucide-react';
import { db } from '../db/database';
import type { Terceiro } from '../types/domain';
import {
  DuplicateTerceiroError,
  gerarProximoCodigoTerceiro,
  listarTerceirosPaginado,
  salvarTerceiroManual,
} from '../services/terceirosService';
import type { PdfWorkerOutMessage } from '../workers/pdfImport.worker';
import { Pagination } from '../components/ui/Pagination';
import { logSistema } from '../services/logger';

export function TerceirosPage() {
  const [termo, setTermo] = useState('');
  const [pagina, setPagina] = useState(1);
  const pageSize = 50;

  // Formulário manual
  const [modoEdicao, setModoEdicao] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [razaoSocial, setRazaoSocial] = useState('');
  const [documentoOriginal, setDocumentoOriginal] = useState('');
  const [telefone, setTelefone] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [duplicadoExistente, setDuplicadoExistente] = useState<Terceiro | null>(null);
  const [sucessoForm, setSucessoForm] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Importador PDF Worker
  const workerRef = useRef<Worker | null>(null);
  const [pdfRunning, setPdfRunning] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{
    paginaAtual: number;
    totalPaginas: number;
    importados: number;
    semNome: number;
  } | null>(null);
  const [pdfMessage, setPdfMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  const listagem = useLiveQuery(
    () => listarTerceirosPaginado(pagina, pageSize, termo),
    [pagina, termo],
    { itens: [], total: 0 },
  );

  const totalTerceiros = useLiveQuery(() => db.terceiros.count(), [], 0);
  const pdfMeta = useLiveQuery(() => db.meta.get('pdfImportInfo'), [], undefined);

  const limparForm = () => {
    setModoEdicao(false);
    setCodigo('');
    setRazaoSocial('');
    setDocumentoOriginal('');
    setTelefone('');
    setObservacoes('');
    setErroForm(null);
    setDuplicadoExistente(null);
  };

  const abrirEdicao = (t: Terceiro) => {
    setModoEdicao(true);
    setCodigo(t.codigo);
    setRazaoSocial(t.razaoSocial);
    setDocumentoOriginal(t.documentoOriginal);
    setTelefone(t.telefone ?? '');
    setObservacoes(t.observacoes ?? '');
    setErroForm(null);
    setDuplicadoExistente(null);
    setSucessoForm(null);
  };

  const handleGerarCodigo = async () => {
    const prox = await gerarProximoCodigoTerceiro();
    setCodigo(prox);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErroForm(null);
    setDuplicadoExistente(null);
    setSucessoForm(null);
    try {
      const saved = await salvarTerceiroManual({
        codigo: codigo.trim() || undefined,
        razaoSocial,
        documentoOriginal,
        telefone,
        observacoes,
        modoEdicao,
      });
      setSucessoForm(
        `Terceiro "${saved.codigo} — ${saved.razaoSocial}" salvo com sucesso.`,
      );
      limparForm();
    } catch (err) {
      if (err instanceof DuplicateTerceiroError) {
        setDuplicadoExistente(err.existing);
      }
      setErroForm(err instanceof Error ? err.message : 'Erro ao salvar terceiro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePdfSelect = async (file: File | undefined) => {
    if (!file || pdfRunning) return;
    setPdfMessage(null);
    setPdfRunning(true);
    setPdfProgress({ paginaAtual: 0, totalPaginas: 0, importados: 0, semNome: 0 });

    try {
      const buffer = await file.arrayBuffer();
      const worker = new Worker(
        new URL('../workers/pdfImport.worker.ts', import.meta.url),
        { type: 'module' },
      );
      workerRef.current = worker;

      worker.onmessage = (ev: MessageEvent<PdfWorkerOutMessage>) => {
        const msg = ev.data;
        if (msg.type === 'PROGRESS') {
          setPdfProgress({
            paginaAtual: msg.paginaAtual,
            totalPaginas: msg.totalPaginas,
            importados: msg.importados,
            semNome: msg.semNome,
          });
        } else if (msg.type === 'DONE') {
          setPdfRunning(false);
          setPdfProgress({
            paginaAtual: msg.totalPaginas,
            totalPaginas: msg.totalPaginas,
            importados: msg.importados,
            semNome: msg.semNome,
          });
          setPdfMessage(
            `Importação concluída: ${msg.importados.toLocaleString('pt-BR')} terceiros gravados localmente (${msg.semNome} sem razão social no PDF).`,
          );
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'CANCELLED') {
          setPdfRunning(false);
          setPdfMessage(
            `Importação cancelada pelo usuário (${msg.importados.toLocaleString('pt-BR')} registros já gravados).`,
          );
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'ERROR') {
          setPdfRunning(false);
          setPdfMessage(`Erro ao ler PDF: ${msg.message}`);
          logSistema('ERROR', 'pdf-import', 'Falha na importação do PDF', msg.message);
          worker.terminate();
          workerRef.current = null;
        }
      };

      worker.onerror = (err) => {
        setPdfRunning(false);
        setPdfMessage(`Erro no Worker do PDF: ${err.message || 'falha inesperada.'}`);
        logSistema('ERROR', 'pdf-import', 'Worker crash no processamento do PDF', err.message);
        worker.terminate();
        workerRef.current = null;
      };

      worker.postMessage({ type: 'START', buffer }, [buffer]);
    } catch (err) {
      setPdfRunning(false);
      setPdfMessage(
        err instanceof Error ? err.message : 'Não foi possível iniciar leitura do PDF.',
      );
    }
  };

  const handleCancelPdf = () => {
    workerRef.current?.postMessage({ type: 'CANCEL' });
  };

  const pdfInfo = pdfMeta?.valor as
    | { totalPaginas?: number; importados?: number; importadoEm?: string }
    | undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Cadastro de Terceiros / Fornecedores
          </h1>
          <p className="text-sm text-slate-600">
            Base compartilhada entre empresas ({totalTerceiros.toLocaleString('pt-BR')}{' '}
            registros locais no IndexedDB).
          </p>
        </div>
      </div>

      {/* Importação Local do PDF */}
      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Importar base local do PDF (cadtercsimples.pdf)
            </h2>
            <p className="text-xs text-slate-600">
              Processamento 100% local via Web Worker (pdf.js) preservando os códigos originais, sem travar a interface.
            </p>
            {pdfInfo?.importados && !pdfRunning && (
              <p className="mt-1 text-[11px] text-emerald-700">
                Última importação: {pdfInfo.importados.toLocaleString('pt-BR')} registros em{' '}
                {pdfInfo.totalPaginas} páginas.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {pdfRunning ? (
              <button
                type="button"
                onClick={handleCancelPdf}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-700"
              >
                <Square className="h-3.5 w-3.5" />
                Cancelar importação
              </button>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800">
                <FileUp className="h-4 w-4" />
                Selecionar cadtercsimples.pdf
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    handlePdfSelect(file);
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {pdfProgress && pdfRunning && (
          <div className="mt-3 space-y-1.5">
            <div className="flex justify-between text-xs text-slate-600">
              <span>
                Lendo página {pdfProgress.paginaAtual} de {pdfProgress.totalPaginas || '...'}
              </span>
              <span>
                {pdfProgress.importados.toLocaleString('pt-BR')} terceiros processados
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{
                  width: pdfProgress.totalPaginas
                    ? `${Math.min(
                        100,
                        Math.round(
                          (pdfProgress.paginaAtual / pdfProgress.totalPaginas) * 100,
                        ),
                      )}%`
                    : '10%',
                }}
              />
            </div>
          </div>
        )}

        {pdfMessage && (
          <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {pdfMessage}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Cadastro Manual */}
        <form
          onSubmit={handleSubmit}
          className="h-fit space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {modoEdicao ? 'Editar Terceiro' : 'Novo Terceiro / Fornecedor'}
            </h2>
            {modoEdicao && (
              <button
                type="button"
                onClick={limparForm}
                className="text-xs text-slate-500 hover:underline"
              >
                Cancelar
              </button>
            )}
          </div>

          {erroForm && (
            <div className="rounded border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
              <p>{erroForm}</p>
              {duplicadoExistente && (
                <button
                  type="button"
                  onClick={() => abrirEdicao(duplicadoExistente)}
                  className="mt-1.5 font-semibold text-rose-900 underline"
                >
                  Editar cadastro existente ({duplicadoExistente.codigo})
                </button>
              )}
            </div>
          )}

          {sucessoForm && (
            <div className="rounded border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
              {sucessoForm}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-700">
                Código do terceiro
              </label>
              {!modoEdicao && (
                <button
                  type="button"
                  onClick={handleGerarCodigo}
                  className="text-[11px] font-medium text-emerald-700 hover:underline"
                >
                  Gerar automático
                </button>
              )}
            </div>
            <input
              type="text"
              disabled={modoEdicao}
              placeholder="Deixe vazio para gerar automático"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Razão social / Nome *
            </label>
            <input
              type="text"
              required
              value={razaoSocial}
              onChange={(e) => setRazaoSocial(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              CNPJ / CPF *
            </label>
            <input
              type="text"
              required
              placeholder="00.000.000/0000-00 ou CPF"
              value={documentoOriginal}
              onChange={(e) => setDocumentoOriginal(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Telefone (opcional)
            </label>
            <input
              type="text"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {isSubmitting
              ? 'Salvando...'
              : modoEdicao
                ? 'Salvar Alterações'
                : 'Cadastrar Fornecedor'}
          </button>
        </form>

        {/* Consulta Paginada */}
        <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Pesquisar por código, razão social ou CNPJ/CPF (com ou sem pontuação)..."
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setPagina(1);
                }}
                className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Users className="h-4 w-4" />
              <span>50 por página</span>
            </div>
          </div>

          {listagem.itens.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Nenhum terceiro encontrado. Importe o `cadtercsimples.pdf` ou cadastre manualmente.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Código</th>
                    <th className="px-4 py-2.5 font-medium">CNPJ / CPF</th>
                    <th className="px-4 py-2.5 font-medium">Razão Social / Nome</th>
                    <th className="px-4 py-2.5 font-medium">Origem</th>
                    <th className="px-4 py-2.5 text-right font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listagem.itens.map((t) => (
                    <tr key={t.codigo} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono font-semibold text-slate-900">
                        {t.codigo}
                      </td>
                      <td className="px-4 py-2 font-mono text-slate-700">
                        {t.documentoOriginal}
                      </td>
                      <td className="px-4 py-2 text-slate-800">
                        {t.razaoSocial || (
                          <span className="italic text-slate-400">(Sem razão social)</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {t.origem}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => abrirEdicao(t)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit2 className="h-3 w-3" />
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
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
      </div>
    </div>
  );
}

