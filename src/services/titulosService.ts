import { db } from '../db/database';
import type {
  OrigemTitulo,
  Parcela,
  StatusParcela,
  TipoMovimento,
  Titulo,
} from '../types/domain';
import { sumCents } from '../utils/money';
import { normalizeText } from '../utils/normalize';

export interface ParcelaInput {
  numeroFatura: string;
  vencimento: string;
  valorCentavos: number;
}

export interface CriarTituloInput {
  empresaId: string;
  tipo: TipoMovimento;
  terceiroCodigo: string;
  dataEmissao: string;
  numeroNf: string;
  valorTotalCentavos: number;
  parcelas: ParcelaInput[];
  observacoes?: string;
  origem?: OrigemTitulo;
}

export interface FiltroParcelas {
  empresaId: string;
  tipo: TipoMovimento;
  termo?: string;
  status?: StatusParcela | 'TODAS' | 'PENDENTES' | 'VENCIDAS';
  dataDe?: string;
  dataAte?: string;
  hojeISO?: string;
  ordenarPor?: 'vencimento_asc' | 'vencimento_desc' | 'valor_desc' | 'emissao_desc';
  pagina?: number;
  tamanhoPagina?: number;
}

export interface ParcelaComTitulo {
  parcela: Parcela;
  titulo: Titulo;
}

function validarTituloInput(input: CriarTituloInput): void {
  if (!input.empresaId) throw new Error('Selecione uma empresa ativa.');
  if (!input.terceiroCodigo.trim()) throw new Error('Selecione o fornecedor.');
  if (!input.numeroNf.trim()) throw new Error('Informe o número da nota fiscal.');
  if (!input.dataEmissao) throw new Error('Informe a data de emissão da nota fiscal.');
  if (!Number.isInteger(input.valorTotalCentavos) || input.valorTotalCentavos <= 0) {
    throw new Error('Valor total da nota deve ser maior que zero.');
  }
  if (!input.parcelas || input.parcelas.length === 0) {
    throw new Error('Informe ao menos uma parcela.');
  }
  for (const p of input.parcelas) {
    if (!p.numeroFatura.trim()) throw new Error('Informe o número de todas as faturas.');
    if (!p.vencimento) throw new Error('Informe o vencimento de todas as faturas.');
    if (!Number.isInteger(p.valorCentavos) || p.valorCentavos <= 0) {
      throw new Error('Todas as parcelas devem ter valor maior que zero.');
    }
  }
  const soma = sumCents(input.parcelas.map((p) => p.valorCentavos));
  if (soma !== input.valorTotalCentavos) {
    throw new Error(
      `A soma das parcelas (${(soma / 100).toFixed(2)}) diverge do valor total da nota (${(input.valorTotalCentavos / 100).toFixed(2)}).`,
    );
  }
}

export async function criarTituloComParcelas(
  input: CriarTituloInput,
): Promise<{ titulo: Titulo; parcelas: Parcela[] }> {
  validarTituloInput(input);

  const [empresa, terceiro] = await Promise.all([
    db.empresas.get(input.empresaId),
    db.terceiros.get(input.terceiroCodigo.trim()),
  ]);
  if (!empresa) throw new Error('Empresa não encontrada.');
  if (!terceiro) throw new Error('Fornecedor/terceiro não encontrado no cadastro local.');

  const now = new Date().toISOString();
  const tituloId = crypto.randomUUID();
  const titulo: Titulo = {
    id: tituloId,
    empresaId: empresa.id,
    tipo: input.tipo,
    terceiroCodigo: terceiro.codigo,
    terceiroNomeSnapshot: terceiro.razaoSocial || '(Sem razão social)',
    terceiroDocSnapshot: terceiro.documentoOriginal,
    dataEmissao: input.dataEmissao,
    numeroNf: input.numeroNf.trim(),
    valorTotalCentavos: input.valorTotalCentavos,
    qtdParcelas: input.parcelas.length,
    observacoes: input.observacoes?.trim() || undefined,
    status: 'ATIVO',
    origem: input.origem ?? 'MANUAL',
    criadoEm: now,
    atualizadoEm: now,
  };

  const parcelas: Parcela[] = input.parcelas.map((p, idx) => ({
    id: crypto.randomUUID(),
    tituloId,
    empresaId: empresa.id,
    tipo: input.tipo,
    terceiroCodigo: terceiro.codigo,
    numeroFatura: p.numeroFatura.trim(),
    ordem: idx + 1,
    vencimento: p.vencimento,
    valorCentavos: p.valorCentavos,
    valorBaixadoCentavos: 0,
    saldoCentavos: p.valorCentavos,
    status: 'ABERTA',
    criadoEm: now,
    atualizadoEm: now,
  }));

  await db.transaction('rw', [db.titulos, db.parcelas], async () => {
    await db.titulos.add(titulo);
    await db.parcelas.bulkAdd(parcelas);
  });

  return { titulo, parcelas };
}

export async function atualizarTituloComParcelas(
  tituloId: string,
  input: CriarTituloInput,
): Promise<{ titulo: Titulo; parcelas: Parcela[] }> {
  validarTituloInput(input);

  const terceiro = await db.terceiros.get(input.terceiroCodigo.trim());
  if (!terceiro) throw new Error('Fornecedor/terceiro não encontrado.');

  return db.transaction('rw', [db.titulos, db.parcelas, db.baixas], async () => {
    const [atual, qtdBaixas] = await Promise.all([
      db.titulos.get(tituloId),
      db.baixas.where('tituloId').equals(tituloId).count(),
    ]);

    if (!atual) throw new Error('Lançamento não encontrado.');
    if (atual.empresaId !== input.empresaId) {
      throw new Error('Lançamento não pertence à empresa selecionada.');
    }
    if (atual.status === 'CANCELADO') {
      throw new Error('Não é possível editar um lançamento cancelado.');
    }
    if (qtdBaixas > 0) {
      throw new Error(
        'Este lançamento já possui baixas vinculadas. Estorne as baixas antes de alterar parcelas ou excluir.',
      );
    }

    const now = new Date().toISOString();
    const tituloAtualizado: Titulo = {
      ...atual,
      terceiroCodigo: terceiro.codigo,
      terceiroNomeSnapshot: terceiro.razaoSocial || '(Sem razão social)',
      terceiroDocSnapshot: terceiro.documentoOriginal,
      dataEmissao: input.dataEmissao,
      numeroNf: input.numeroNf.trim(),
      valorTotalCentavos: input.valorTotalCentavos,
      qtdParcelas: input.parcelas.length,
      observacoes: input.observacoes?.trim() || undefined,
      atualizadoEm: now,
    };

    const novasParcelas: Parcela[] = input.parcelas.map((p, idx) => ({
      id: crypto.randomUUID(),
      tituloId,
      empresaId: atual.empresaId,
      tipo: atual.tipo,
      terceiroCodigo: terceiro.codigo,
      numeroFatura: p.numeroFatura.trim(),
      ordem: idx + 1,
      vencimento: p.vencimento,
      valorCentavos: p.valorCentavos,
      valorBaixadoCentavos: 0,
      saldoCentavos: p.valorCentavos,
      status: 'ABERTA',
      criadoEm: now,
      atualizadoEm: now,
    }));

    await db.titulos.put(tituloAtualizado);
    await db.parcelas.where('tituloId').equals(tituloId).delete();
    await db.parcelas.bulkAdd(novasParcelas);

    return { titulo: tituloAtualizado, parcelas: novasParcelas };
  });
}

export async function excluirTituloSemBaixas(tituloId: string): Promise<void> {
  await db.transaction('rw', [db.titulos, db.parcelas, db.baixas], async () => {
    const [atual, qtdBaixas] = await Promise.all([
      db.titulos.get(tituloId),
      db.baixas.where('tituloId').equals(tituloId).count(),
    ]);
    if (!atual) throw new Error('Lançamento não encontrado.');
    if (qtdBaixas > 0) {
      throw new Error(
        'Exclusão bloqueada: existem baixas registradas no histórico deste lançamento. Utilize o estorno ou cancelamento.',
      );
    }

    await db.parcelas.where('tituloId').equals(tituloId).delete();
    await db.titulos.delete(tituloId);
  });
}

export async function cancelarTitulo(
  tituloId: string,
  motivo: string,
): Promise<void> {
  const motivoLimpo = motivo.trim();
  if (!motivoLimpo) throw new Error('Informe o motivo do cancelamento.');

  await db.transaction('rw', [db.titulos, db.parcelas, db.baixas], async () => {
    const titulo = await db.titulos.get(tituloId);
    if (!titulo) throw new Error('Lançamento não encontrado.');
    if (titulo.status === 'CANCELADO') return;

    const baixasAtivas = await db.baixas
      .where('tituloId')
      .equals(tituloId)
      .filter((b) => b.tipoOperacao !== 'ESTORNO' && b.estornada === 0)
      .count();

    if (baixasAtivas > 0) {
      throw new Error(
        'Existem baixas ativas (não estornadas) neste título. Estorne os pagamentos/recebimentos antes de cancelar.',
      );
    }

    const now = new Date().toISOString();
    await db.titulos.update(tituloId, {
      status: 'CANCELADO',
      canceladoEm: now,
      canceladoMotivo: motivoLimpo,
      atualizadoEm: now,
    });

    await db.parcelas
      .where('tituloId')
      .equals(tituloId)
      .modify({ status: 'CANCELADA', saldoCentavos: 0, atualizadoEm: now });
  });
}

export async function listarParcelasDoTitulo(tituloId: string): Promise<Parcela[]> {
  const rows = await db.parcelas.where('tituloId').equals(tituloId).toArray();
  return rows.sort((a, b) => a.ordem - b.ordem);
}

export async function listarParcelasFiltradas(
  filtro: FiltroParcelas,
): Promise<{ itens: ParcelaComTitulo[]; total: number }> {
  if (!filtro.empresaId) return { itens: [], total: 0 };

  const parcelas = await db.parcelas
    .where('[empresaId+tipo]')
    .equals([filtro.empresaId, filtro.tipo])
    .toArray();

  if (parcelas.length === 0) return { itens: [], total: 0 };

  const tituloIds = [...new Set(parcelas.map((p) => p.tituloId))];
  const titulosList = await db.titulos.bulkGet(tituloIds);
  const titulosMap = new Map<string, Titulo>();
  for (const t of titulosList) {
    if (t) titulosMap.set(t.id, t);
  }

  const hoje = filtro.hojeISO ?? new Date().toISOString().slice(0, 10);
  const termoNorm = normalizeText(filtro.termo || '');

  let combinados: ParcelaComTitulo[] = [];
  for (const p of parcelas) {
    const t = titulosMap.get(p.tituloId);
    if (!t) continue;

    if (filtro.status && filtro.status !== 'TODAS') {
      if (filtro.status === 'PENDENTES') {
        if (p.status !== 'ABERTA' && p.status !== 'PARCIAL') continue;
      } else if (filtro.status === 'VENCIDAS') {
        if ((p.status !== 'ABERTA' && p.status !== 'PARCIAL') || p.vencimento >= hoje) {
          continue;
        }
      } else if (p.status !== filtro.status) {
        continue;
      }
    }

    if (filtro.dataDe && p.vencimento < filtro.dataDe) continue;
    if (filtro.dataAte && p.vencimento > filtro.dataAte) continue;

    if (termoNorm) {
      const hay = normalizeText(
        `${t.terceiroCodigo} ${t.terceiroNomeSnapshot} ${t.terceiroDocSnapshot} ${t.numeroNf} ${p.numeroFatura}`,
      );
      if (!hay.includes(termoNorm)) continue;
    }

    combinados.push({ parcela: p, titulo: t });
  }

  const ord = filtro.ordenarPor ?? 'vencimento_asc';
  combinados.sort((a, b) => {
    if (ord === 'vencimento_asc') {
      return a.parcela.vencimento.localeCompare(b.parcela.vencimento) || a.parcela.ordem - b.parcela.ordem;
    }
    if (ord === 'vencimento_desc') {
      return b.parcela.vencimento.localeCompare(a.parcela.vencimento) || a.parcela.ordem - b.parcela.ordem;
    }
    if (ord === 'valor_desc') {
      return b.parcela.valorCentavos - a.parcela.valorCentavos;
    }
    return b.titulo.dataEmissao.localeCompare(a.titulo.dataEmissao);
  });

  const total = combinados.length;
  if (filtro.pagina && filtro.tamanhoPagina) {
    const start = (filtro.pagina - 1) * filtro.tamanhoPagina;
    combinados = combinados.slice(start, start + filtro.tamanhoPagina);
  }

  return { itens: combinados, total };
}

