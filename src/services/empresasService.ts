import { db } from '../db/database';
import type { Empresa } from '../types/domain';
import { normalizeText, onlyDigits } from '../utils/normalize';

const META_EMPRESA_ATIVA = 'empresaAtivaId';

export async function criarEmpresa(input: {
  codigo: string;
  razaoSocial: string;
  cnpj?: string;
  ativo?: 0 | 1;
}): Promise<Empresa> {
  const codigo = normalizeText(input.codigo);
  const razaoSocial = input.razaoSocial.trim();
  const cnpj = input.cnpj ? input.cnpj.trim() : undefined;

  if (!codigo) throw new Error('Informe o código da empresa.');
  if (!razaoSocial) throw new Error('Informe a razão social ou nome da empresa.');

  const existente = await db.empresas.where('codigo').equals(codigo).first();
  if (existente) {
    throw new Error(`Já existe uma empresa cadastrada com o código "${codigo}".`);
  }

  const now = new Date().toISOString();
  const empresa: Empresa = {
    id: crypto.randomUUID(),
    codigo,
    razaoSocial,
    cnpj: cnpj && onlyDigits(cnpj) ? cnpj : cnpj || undefined,
    ativo: input.ativo ?? 1,
    criadoEm: now,
    atualizadoEm: now,
  };

  await db.empresas.add(empresa);

  const ativaAtual = await getEmpresaAtivaId();
  if (!ativaAtual && empresa.ativo === 1) {
    await setEmpresaAtivaId(empresa.id);
  }

  return empresa;
}

export async function atualizarEmpresa(
  id: string,
  input: Partial<Pick<Empresa, 'codigo' | 'razaoSocial' | 'cnpj' | 'ativo'>>,
): Promise<Empresa> {
  const atual = await db.empresas.get(id);
  if (!atual) throw new Error('Empresa não encontrada.');

  const nextCodigo =
    input.codigo !== undefined ? normalizeText(input.codigo) : atual.codigo;
  if (!nextCodigo) throw new Error('Código da empresa não pode ser vazio.');

  if (nextCodigo !== atual.codigo) {
    const dup = await db.empresas.where('codigo').equals(nextCodigo).first();
    if (dup && dup.id !== id) {
      throw new Error(`Já existe uma empresa com o código "${nextCodigo}".`);
    }
  }

  const nextRazao =
    input.razaoSocial !== undefined ? input.razaoSocial.trim() : atual.razaoSocial;
  if (!nextRazao) throw new Error('Razão social não pode ser vazia.');

  const updated: Empresa = {
    ...atual,
    codigo: nextCodigo,
    razaoSocial: nextRazao,
    cnpj: input.cnpj !== undefined ? input.cnpj.trim() || undefined : atual.cnpj,
    ativo: input.ativo !== undefined ? input.ativo : atual.ativo,
    atualizadoEm: new Date().toISOString(),
  };

  await db.empresas.put(updated);
  return updated;
}

export async function listarEmpresas(filtro = ''): Promise<Empresa[]> {
  const todos = await db.empresas.orderBy('codigo').toArray();
  const termo = normalizeText(filtro);
  if (!termo) return todos;
  const termoDigits = onlyDigits(filtro);
  return todos.filter(
    (e) =>
      e.codigo.includes(termo) ||
      normalizeText(e.razaoSocial).includes(termo) ||
      (termoDigits.length > 0 && onlyDigits(e.cnpj || '').includes(termoDigits)),
  );
}

export async function getEmpresaAtivaId(): Promise<string | null> {
  const entry = await db.meta.get(META_EMPRESA_ATIVA);
  if (typeof entry?.valor === 'string' && entry.valor) {
    return entry.valor;
  }
  return null;
}

export async function setEmpresaAtivaId(id: string): Promise<void> {
  const emp = await db.empresas.get(id);
  if (!emp) throw new Error('Empresa selecionada não existe.');
  await db.meta.put({ chave: META_EMPRESA_ATIVA, valor: id });
}

export async function contarLancamentosSemEmpresa(): Promise<number> {
  return db.titulos.where('empresaId').equals('').count();
}

export async function listarLancamentosSemEmpresa() {
  return db.titulos.where('empresaId').equals('').toArray();
}

export async function vincularLancamentosSemEmpresa(
  empresaId: string,
  tituloIds?: string[],
): Promise<number> {
  const empresa = await db.empresas.get(empresaId);
  if (!empresa) throw new Error('Empresa de destino não encontrada.');

  return db.transaction('rw', [db.titulos, db.parcelas, db.baixas], async () => {
    const legados = await db.titulos.where('empresaId').equals('').toArray();
    const alvos = tituloIds
      ? legados.filter((t) => tituloIds.includes(t.id))
      : legados;

    if (alvos.length === 0) return 0;

    const alvoIds = new Set(alvos.map((t) => t.id));
    const now = new Date().toISOString();

    await db.titulos
      .where('id')
      .anyOf([...alvoIds])
      .modify({ empresaId, atualizadoEm: now });

    await db.parcelas
      .where('tituloId')
      .anyOf([...alvoIds])
      .modify({ empresaId, atualizadoEm: now });

    await db.baixas
      .where('tituloId')
      .anyOf([...alvoIds])
      .modify({ empresaId });

    return alvos.length;
  });
}

