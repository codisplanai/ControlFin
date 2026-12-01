import { db } from '../db/database';
import type { Baixa, Parcela, StatusParcela, TipoOperacaoBaixa } from '../types/domain';

export interface RegistrarBaixaInput {
  parcelaId: string;
  dataOperacao: string;
  valorCentavos: number;
  tipoOperacao?: Extract<TipoOperacaoBaixa, 'BAIXA' | 'AJUSTE'>;
  bancoAcesso?: string;
  observacao?: string;
}

async function recalcularParcelaTx(parcela: Parcela): Promise<Parcela> {
  const todas = await db.baixas.where('parcelaId').equals(parcela.id).toArray();
  let baixado = 0;
  for (const b of todas) {
    if ((b.tipoOperacao === 'BAIXA' || b.tipoOperacao === 'AJUSTE') && b.estornada === 0) {
      baixado += b.valorCentavos;
    }
  }

  const saldo = Math.max(0, parcela.valorCentavos - baixado);
  let status: StatusParcela = 'ABERTA';
  if (parcela.status === 'CANCELADA') {
    status = 'CANCELADA';
  } else if (baixado === 0) {
    status = 'ABERTA';
  } else if (baixado < parcela.valorCentavos) {
    status = 'PARCIAL';
  } else {
    status = 'QUITADA';
  }

  const updated: Parcela = {
    ...parcela,
    valorBaixadoCentavos: baixado,
    saldoCentavos: saldo,
    status,
    atualizadoEm: new Date().toISOString(),
  };

  await db.parcelas.put(updated);
  return updated;
}

export async function registrarBaixa(input: RegistrarBaixaInput): Promise<Parcela> {
  if (!input.dataOperacao) throw new Error('Informe a data da operação.');
  if (!Number.isInteger(input.valorCentavos) || input.valorCentavos <= 0) {
    throw new Error('Valor da baixa deve ser maior que zero.');
  }
  const tipoOp = input.tipoOperacao ?? 'BAIXA';
  const obs = input.observacao?.trim() || undefined;

  if (tipoOp === 'AJUSTE' && !obs) {
    throw new Error(
      'Operação de ajuste controlada exige observação/justificativa obrigatória.',
    );
  }

  const bancoAcessoInput = input.bancoAcesso?.trim() || undefined;

  return db.transaction('rw', [db.parcelas, db.baixas, db.bancos], async () => {
    const parcela = await db.parcelas.get(input.parcelaId);
    if (!parcela) throw new Error('Parcela não encontrada.');
    if (parcela.status === 'CANCELADA') {
      throw new Error('Não é possível baixar uma parcela cancelada.');
    }
    if (tipoOp !== 'AJUSTE' && input.valorCentavos > parcela.saldoCentavos) {
      throw new Error(
        `Valor informado excede o saldo em aberto (${(parcela.saldoCentavos / 100).toFixed(2)}). Utilize Ajuste Controlado se necessário.`,
      );
    }

    let bancoAcesso: string | undefined;
    let bancoNomeSnapshot: string | undefined;
    if (bancoAcessoInput) {
      const banco = await db.bancos.get(bancoAcessoInput);
      if (!banco) {
        throw new Error('Banco selecionado não encontrado no cadastro.');
      }
      bancoAcesso = banco.acesso;
      bancoNomeSnapshot = banco.nomeConta;
    }

    const baixa: Baixa = {
      id: crypto.randomUUID(),
      parcelaId: parcela.id,
      tituloId: parcela.tituloId,
      empresaId: parcela.empresaId,
      tipo: parcela.tipo,
      dataOperacao: input.dataOperacao,
      valorCentavos: input.valorCentavos,
      tipoOperacao: tipoOp,
      estornada: 0,
      bancoAcesso,
      bancoNomeSnapshot,
      observacao: obs,
      criadoEm: new Date().toISOString(),
    };

    await db.baixas.add(baixa);
    return recalcularParcelaTx(parcela);
  });
}

export async function estornarBaixa(
  baixaId: string,
  dataEstorno: string,
  observacao: string,
): Promise<Parcela> {
  const obs = observacao.trim();
  if (!dataEstorno) throw new Error('Informe a data do estorno.');
  if (!obs) throw new Error('Informe o motivo/observação do estorno.');

  return db.transaction('rw', [db.parcelas, db.baixas], async () => {
    const original = await db.baixas.get(baixaId);
    if (!original) throw new Error('Baixa não encontrada.');
    if (original.tipoOperacao === 'ESTORNO') {
      throw new Error('Não é possível estornar um registro de estorno.');
    }
    if (original.estornada === 1) {
      throw new Error('Esta baixa já foi estornada anteriormente.');
    }

    const parcela = await db.parcelas.get(original.parcelaId);
    if (!parcela) throw new Error('Parcela vinculada não encontrada.');

    await db.baixas.update(original.id, { estornada: 1 });
    await db.baixas.add({
      id: crypto.randomUUID(),
      parcelaId: original.parcelaId,
      tituloId: original.tituloId,
      empresaId: original.empresaId,
      tipo: original.tipo,
      dataOperacao: dataEstorno,
      valorCentavos: original.valorCentavos,
      tipoOperacao: 'ESTORNO',
      referenciaBaixaId: original.id,
      estornada: 0,
      bancoAcesso: original.bancoAcesso,
      bancoNomeSnapshot: original.bancoNomeSnapshot,
      observacao: obs,
      criadoEm: new Date().toISOString(),
    });

    return recalcularParcelaTx(parcela);
  });
}

export async function listarHistoricoParcela(parcelaId: string): Promise<Baixa[]> {
  const list = await db.baixas.where('parcelaId').equals(parcelaId).toArray();
  return list.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
}

