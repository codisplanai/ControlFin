import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Edit2, FileUp, Plus, Search, Square } from 'lucide-react';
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

  const workerRef = useRef<Worker | null>(null);
  const [pdfRunning, setPdfRunning] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{
    paginaAtual: number;
    totalPaginas: number;
    importados: number;
    semNome: number;
  } | null>(null);
  const [pdfMessage, setPdfMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);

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
      setSucessoForm(`Terceiro "${saved.codigo} — ${saved.razaoSocial}" salvo`);
      limparForm();
    } catch (err) {
      if (err instanceof DuplicateTerceiroError) {
        setDuplicadoExistente(err.existing);
      }
      setErroForm(err instanceof Error ? err.message : 'Erro ao salvar terceiro');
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
          setPdfMessage({
            tone: 'ok',
            text: `Importação concluída: ${msg.importados.toLocaleString('pt-BR')} terceiros gravados localmente (${msg.semNome} sem razão social)`,
          });
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'CANCELLED') {
          setPdfRunning(false);
          setPdfMessage({
            tone: 'error',
            text: `Importação cancelada (${msg.importados.toLocaleString('pt-BR')} registros gravados)`,
          });
          worker.terminate();
          workerRef.current = null;
        } else if (msg.type === 'ERROR') {
          setPdfRunning(false);
          setPdfMessage({ tone: 'error', text: `Erro ao ler PDF: ${msg.message}` });
          logSistema('ERROR', 'pdf-import', 'Falha na importação do PDF', msg.message);
          worker.terminate();
          workerRef.current = null;
        }
      };

      worker.onerror = (err) => {
        setPdfRunning(false);
        setPdfMessage({
          tone: 'error',
          text: `Erro no Worker do PDF: ${err.message || 'falha inesperada'}`,
        });
        logSistema('ERROR', 'pdf-import', 'Worker crash no processamento do PDF', err.message);
        worker.terminate();
        workerRef.current = null;
      };

      worker.postMessage({ type: 'START', buffer }, [buffer]);
    } catch (err) {
      setPdfRunning(false);
      setPdfMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível iniciar leitura do PDF',
      });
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
      <div>
        <h1 className="text-[28px] font-medium leading-[1.15] text-ink">
          Cadastro de terceiros
        </h1>
        <p className="mt-1 text-sm text-ink-2 tabular-nums">
          Base compartilhada entre empresas — {totalTerceiros.toLocaleString('pt-BR')}{' '}
          registros no IndexedDB
        </p>
      </div>

      {/* Importação Local do PDF */}
      <div className="surface-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-medium text-ink">
              Importar base local de cadtercsimples.pdf
            </h2>
            <p className="mt-1 text-xs text-ink-2">
              Leitura local em Web Worker preservando códigos originais e documentos
            </p>
            {pdfInfo?.importados && !pdfRunning && (
              <p className="mt-2 font-mono text-xs tabular-nums text-accent-text">
                Última importação: {pdfInfo.importados.toLocaleString('pt-BR')} registros em{' '}
                {pdfInfo.totalPaginas} páginas
              </p>
            )}
          </div>

          <div>
            {pdfRunning ? (
              <button
                type="button"
                onClick={handleCancelPdf}
                className="btn-danger text-xs"
              >
                <Square strokeWidth={1.5} className="h-4 w-4" />
                Cancelar importação
              </button>
            ) : (
              <label className="btn-secondary cursor-pointer text-xs">
                <FileUp strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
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
          <div className="mt-4 space-y-2">
            <div className="flex justify-between text-xs tabular-nums text-ink-2">
              <span>
                Página {pdfProgress.paginaAtual} de {pdfProgress.totalPaginas || '...'}
              </span>
              <span>
                {pdfProgress.importados.toLocaleString('pt-BR')} terceiros processados
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded bg-raised">
              <div
                className="h-full bg-accent-text transition-[width] duration-150"
                style={{
                  width: pdfProgress.totalPaginas
                    ? `${Math.min(
                        100,
                        Math.round(
                          (pdfProgress.paginaAtual / pdfProgress.totalPaginas) * 100,
                        ),
                      )}%`
                    : '8%',
                }}
              />
            </div>
          </div>
        )}

        {pdfMessage && (
          <div
            className={`mt-4 rounded-lg border px-4 py-3 text-xs ${
              pdfMessage.tone === 'ok'
                ? 'border-success/20 bg-success-soft text-success-text'
                : 'border-danger/20 bg-danger-soft text-danger-text'
            }`}
          >
            {pdfMessage.text}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleSubmit}
          className="surface-card h-fit space-y-4 p-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-ink">
              {modoEdicao ? 'Editar terceiro' : 'Novo terceiro'}
            </h2>
            {modoEdicao && (
              <button
                type="button"
                onClick={limparForm}
                className="text-xs text-ink-2 hover:underline"
              >
                Cancelar
              </button>
            )}
          </div>

          {erroForm && (
            <div className="rounded-lg border border-danger/20 bg-danger-soft p-3 text-xs text-danger-text">
              <p>{erroForm}</p>
              {duplicadoExistente && (
                <button
                  type="button"
                  onClick={() => abrirEdicao(duplicadoExistente)}
                  className="mt-2 font-medium underline"
                >
                  Editar cadastro existente ({duplicadoExistente.codigo})
                </button>
              )}
            </div>
          )}

          {sucessoForm && (
            <div className="rounded-lg border border-success/20 bg-success-soft p-3 text-xs text-success-text">
              {sucessoForm}
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-medium text-ink-2">
                Código do terceiro
              </label>
              {!modoEdicao && (
                <button
                  type="button"
                  onClick={handleGerarCodigo}
                  className="text-xs font-medium text-accent-text hover:underline"
                >
                  Gerar automático
                </button>
              )}
            </div>
            <input
              type="text"
              disabled={modoEdicao}
              placeholder="Automático se vazio"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              className="field-control font-mono"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Razão social / Nome *
            </label>
            <input
              type="text"
              required
              value={razaoSocial}
              onChange={(e) => setRazaoSocial(e.target.value)}
              className="field-control"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              CNPJ / CPF *
            </label>
            <input
              type="text"
              required
              placeholder="00.000.000/0000-00"
              value={documentoOriginal}
              onChange={(e) => setDocumentoOriginal(e.target.value)}
              className="field-control font-mono"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Telefone (opcional)
            </label>
            <input
              type="text"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              className="field-control"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              className="field-control"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary w-full"
          >
            <Plus strokeWidth={1.5} className="h-4 w-4" />
            {isSubmitting
              ? 'Salvando...'
              : modoEdicao
                ? 'Salvar alterações'
                : 'Cadastrar fornecedor'}
          </button>
        </form>

        <div className="surface-card overflow-hidden lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/[0.08] p-4">
            <div className="relative min-w-[240px] flex-1">
              <Search
                strokeWidth={1.5}
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
              />
              <input
                type="text"
                placeholder="Buscar por código, razão social ou CNPJ/CPF"
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setPagina(1);
                }}
                className="field-control pl-9"
              />
            </div>
            <span className="font-mono text-xs text-ink-3">
              50 por página
            </span>
          </div>

          {listagem.itens.length === 0 ? (
            <div className="p-8 text-center text-sm text-ink-3">
              Nenhum terceiro encontrado
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-canvas text-ink-2">
                  <tr>
                    <th className="px-4 py-3 font-medium">Código</th>
                    <th className="px-4 py-3 font-medium">CNPJ / CPF</th>
                    <th className="px-4 py-3 font-medium">Razão social / Nome</th>
                    <th className="px-4 py-3 font-medium">Origem</th>
                    <th className="px-4 py-3 text-right font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.06]">
                  {listagem.itens.map((t) => (
                    <tr
                      key={t.codigo}
                      className="transition-colors duration-150 hover:bg-canvas"
                    >
                      <td className="px-4 py-2 font-mono font-medium text-ink">
                        {t.codigo}
                      </td>
                      <td className="px-4 py-2 font-mono text-ink-2">
                        {t.documentoOriginal}
                      </td>
                      <td className="px-4 py-2 text-ink">
                        {t.razaoSocial || (
                          <span className="text-ink-3">(Sem razão social)</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <span className="rounded bg-raised px-2 py-0.5 font-mono text-xs text-ink-2">
                          {t.origem}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => abrirEdicao(t)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-ink/[0.12] bg-surface px-3 py-1 text-xs font-medium text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
                        >
                          <Edit2 strokeWidth={1.5} className="h-4 w-4" />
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
