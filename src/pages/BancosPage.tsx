import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Edit2, FileUp, Plus, Power, Search } from 'lucide-react';
import { db } from '../db/database';
import type { Banco } from '../types/domain';
import {
  DuplicateBancoError,
  alternarAtivoBanco,
  importarBancosProsoft,
  listarBancosPaginado,
  salvarBancoManual,
  type BancosImportInfo,
} from '../services/bancosService';
import { Pagination } from '../components/ui/Pagination';
import { logSistema } from '../services/logger';

export function BancosPage() {
  const [termo, setTermo] = useState('');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [pagina, setPagina] = useState(1);
  const pageSize = 50;

  const [modoEdicao, setModoEdicao] = useState(false);
  const [acesso, setAcesso] = useState('');
  const [nomeConta, setNomeConta] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [duplicadoExistente, setDuplicadoExistente] = useState<Banco | null>(null);
  const [sucessoForm, setSucessoForm] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [importErrors, setImportErrors] = useState<
    Array<{ linha: number; motivo: string }>
  >([]);

  const listagem = useLiveQuery(
    () => listarBancosPaginado(pagina, pageSize, termo, incluirInativos),
    [pagina, termo, incluirInativos],
    { itens: [], total: 0 },
  );

  const contagens = useLiveQuery(async () => {
    const [total, ativos] = await Promise.all([
      db.bancos.count(),
      db.bancos.where('ativo').equals(1).count(),
    ]);
    return { total, ativos };
  }, [], { total: 0, ativos: 0 });

  const importMeta = useLiveQuery(
    () => db.meta.get('bancosImportInfo'),
    [],
    undefined,
  );
  const lastImport = importMeta?.valor as BancosImportInfo | undefined;

  const limparForm = () => {
    setModoEdicao(false);
    setAcesso('');
    setNomeConta('');
    setObservacoes('');
    setErroForm(null);
    setDuplicadoExistente(null);
  };

  const abrirEdicao = (b: Banco) => {
    setModoEdicao(true);
    setAcesso(b.acesso);
    setNomeConta(b.nomeConta);
    setObservacoes(b.observacoes ?? '');
    setErroForm(null);
    setDuplicadoExistente(null);
    setSucessoForm(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErroForm(null);
    setDuplicadoExistente(null);
    setSucessoForm(null);
    try {
      const saved = await salvarBancoManual({
        acesso,
        nomeConta,
        observacoes,
        modoEdicao,
      });
      setSucessoForm(`Banco "${saved.acesso} — ${saved.nomeConta}" salvo`);
      limparForm();
    } catch (err) {
      if (err instanceof DuplicateBancoError) {
        setDuplicadoExistente(err.existing);
      }
      setErroForm(err instanceof Error ? err.message : 'Erro ao salvar banco');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleAtivo = async (b: Banco) => {
    setErroForm(null);
    setSucessoForm(null);
    try {
      const updated = await alternarAtivoBanco(b.acesso);
      setSucessoForm(
        `Banco "${updated.acesso} — ${updated.nomeConta}" marcado como ${updated.ativo === 1 ? 'ativo' : 'inativo'}`,
      );
    } catch (err) {
      setErroForm(err instanceof Error ? err.message : 'Erro ao alterar situação do banco');
    }
  };

  const handleFileSelect = async (file: File | undefined) => {
    if (!file || importing) return;
    setImportMessage(null);
    setImportErrors([]);
    setImporting(true);
    try {
      const [{ parsePlanilhaBancosProsoft }, buffer] = await Promise.all([
        import('../utils/bancosProsoftParser'),
        file.arrayBuffer(),
      ]);
      const parsed = parsePlanilhaBancosProsoft(buffer, file.name);
      setImportErrors(parsed.erros);
      if (parsed.registros.length === 0) {
        throw new Error('Nenhum banco válido encontrado na planilha selecionada.');
      }
      const res = await importarBancosProsoft(
        parsed.registros,
        file.name,
        parsed.erros.length,
      );
      const detalhesExtras: string[] = [];
      if (parsed.duplicadosNoArquivo > 0) {
        detalhesExtras.push(`${parsed.duplicadosNoArquivo} acesso(s) duplicado(s) no arquivo`);
      }
      if (parsed.erros.length > 0) {
        detalhesExtras.push(`${parsed.erros.length} linha(s) ignorada(s)`);
      }
      const extraSuffix = detalhesExtras.length ? ` (${detalhesExtras.join(' · ')})` : '';
      const texto = `Importação concluída: ${res.novos} novo(s), ${res.atualizados} atualizado(s)${extraSuffix}`;
      setImportMessage({ tone: 'ok', text: texto });
      const logDetalhes =
        parsed.erros.length > 0
          ? `${file.name} — ${parsed.erros
              .slice(0, 10)
              .map((e) => `Linha ${e.linha}: ${e.motivo}`)
              .join('; ')}`
          : file.name;
      await logSistema('INFO', 'bancos-prosoft', texto, logDetalhes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao importar planilha de bancos';
      setImportMessage({ tone: 'error', text: msg });
      await logSistema('ERROR', 'bancos-prosoft', msg, file.name);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-ink">
            Cadastro de bancos
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Base compartilhada entre empresas —{' '}
            <span className="tabular-nums">{contagens.total.toLocaleString('pt-BR')}</span>{' '}
            cadastrado(s) ({contagens.ativos.toLocaleString('pt-BR')} ativo(s))
          </p>
        </div>
      </div>

      {/* Cartão Importação Prosoft */}
      <div className="surface-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-medium text-ink">
              Importar planilha de bancos (Prosoft)
            </h2>
            <p className="mt-0.5 text-xs text-ink-2">
              Leitura 100% local de arquivos .csv, .xlsx ou .xls com colunas{' '}
              <code className="font-mono text-ink">Acesso</code> e{' '}
              <code className="font-mono text-ink">Nome da conta</code>. Preserva cadastros manuais e inativos.
            </p>
            {lastImport && (
              <p className="mt-1.5 font-mono text-xs text-accent-text">
                Última importação: {lastImport.importados} registro(s) ({lastImport.novos} novo(s),{' '}
                {lastImport.atualizados} atualizado(s)) de {lastImport.arquivo}
              </p>
            )}
          </div>
          <label
            className={`btn-secondary cursor-pointer text-xs ${
              importing ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <FileUp strokeWidth={1.5} className="h-4 w-4 text-ink-2" />
            {importing ? 'Importando...' : 'Selecionar planilha Prosoft'}
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.txt,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={importing}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                handleFileSelect(file);
              }}
            />
          </label>
        </div>

        {importMessage && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs ${
              importMessage.tone === 'ok'
                ? 'border-success/20 bg-success-soft text-success-text'
                : 'border-danger/20 bg-danger-soft text-danger-text'
            }`}
          >
            {importMessage.text}
          </div>
        )}

        {importErrors.length > 0 && (
          <div className="space-y-1 rounded-lg border border-warn/25 bg-warn-soft px-4 py-3 text-xs text-warn-text">
            <div className="font-medium">Linhas ignoradas na importação:</div>
            <ul className="space-y-0.5 font-mono">
              {importErrors.slice(0, 10).map((err, idx) => (
                <li key={`${err.linha}-${idx}`}>
                  Linha {err.linha}: {err.motivo}
                </li>
              ))}
            </ul>
            {importErrors.length > 10 && (
              <div>... e mais {importErrors.length - 10} linha(s)</div>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Formulário manual */}
        <form
          onSubmit={handleSubmit}
          className="surface-card space-y-4 p-6 lg:col-span-4 lg:self-start"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-ink">
              {modoEdicao ? `Editar acesso ${acesso}` : 'Novo banco manual'}
            </h2>
            {modoEdicao && (
              <button
                type="button"
                onClick={limparForm}
                className="text-xs font-medium text-ink-2 hover:text-ink"
              >
                Cancelar
              </button>
            )}
          </div>

          {erroForm && (
            <div className="space-y-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-xs text-danger-text">
              <div>{erroForm}</div>
              {duplicadoExistente && (
                <button
                  type="button"
                  onClick={() => abrirEdicao(duplicadoExistente)}
                  className="btn-secondary py-1 text-xs"
                >
                  Editar acesso {duplicadoExistente.acesso}
                </button>
              )}
            </div>
          )}

          {sucessoForm && (
            <div className="rounded-lg border border-success/20 bg-success-soft px-3 py-2 text-xs text-success-text">
              {sucessoForm}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Código de acesso (Prosoft) *
            </label>
            <input
              type="text"
              required
              disabled={modoEdicao}
              value={acesso}
              onChange={(e) => setAcesso(e.target.value)}
              placeholder="Ex: 11040"
              className="field-control font-mono"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Nome da conta *
            </label>
            <input
              type="text"
              required
              value={nomeConta}
              onChange={(e) => setNomeConta(e.target.value)}
              placeholder="Ex: Banco Bradesco S/A"
              className="field-control"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-2">
              Observações (opcional)
            </label>
            <input
              type="text"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Ex: Conta movimento principal"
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
                : 'Cadastrar banco'}
          </button>
        </form>

        {/* Tabela paginada */}
        <div className="surface-card overflow-hidden lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/[0.08] px-6 py-4">
            <div className="relative min-w-[220px] flex-1">
              <Search
                strokeWidth={1.5}
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
              />
              <input
                type="text"
                value={termo}
                onChange={(e) => {
                  setTermo(e.target.value);
                  setPagina(1);
                }}
                placeholder="Pesquisar por acesso ou nome do banco"
                className="w-full rounded-lg border border-ink/[0.14] bg-surface pl-9 pr-3 py-2 text-sm text-ink placeholder:text-ink-3 transition-colors duration-150 focus:border-accent-text focus:outline-none focus:ring-1 focus:ring-accent-text"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-ink-2">
              <input
                type="checkbox"
                checked={incluirInativos}
                onChange={(e) => {
                  setIncluirInativos(e.target.checked);
                  setPagina(1);
                }}
                className="rounded border-ink/20 accent-accent dark:accent-accent-text"
              />
              Mostrar inativos
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas text-ink-2">
                <tr>
                  <th className="px-4 py-3 font-medium">Acesso</th>
                  <th className="px-4 py-3 font-medium">Nome da conta</th>
                  <th className="px-4 py-3 font-medium">Origem</th>
                  <th className="px-4 py-3 font-medium">Situação</th>
                  <th className="px-4 py-3 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.06]">
                {listagem.itens.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-sm text-ink-3">
                      {termo.trim()
                        ? `Nenhum banco encontrado para "${termo}"`
                        : 'Nenhum banco cadastrado. Importe a planilha do Prosoft acima ou cadastre manualmente.'}
                    </td>
                  </tr>
                ) : (
                  listagem.itens.map((b) => (
                    <tr
                      key={b.acesso}
                      className={`transition-colors duration-150 hover:bg-canvas ${
                        b.ativo === 0 ? 'text-ink-3' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono font-medium text-ink">
                        {b.acesso}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">{b.nomeConta}</div>
                        {b.observacoes && (
                          <div className="text-xs text-ink-3">{b.observacoes}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-ink-2">{b.origem}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              b.ativo === 1 ? 'bg-success' : 'bg-ink-3'
                            }`}
                          />
                          {b.ativo === 1 ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => abrirEdicao(b)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
                          >
                            <Edit2 strokeWidth={1.5} className="h-4 w-4" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAtivo(b)}
                            title={b.ativo === 1 ? 'Inativar banco' : 'Reativar banco'}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-2 transition-colors duration-150 hover:bg-raised hover:text-ink"
                          >
                            <Power strokeWidth={1.5} className="h-4 w-4" />
                            {b.ativo === 1 ? 'Inativar' : 'Ativar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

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

