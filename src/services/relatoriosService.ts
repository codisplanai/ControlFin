import { db } from '../db/database';
import type { Empresa, Parcela, StatusParcela, TipoMovimento, Titulo } from '../types/domain';
import { formatDateBR, todayISO } from '../utils/dates';

export type TipoRelatorio =
  | 'R1_A_PAGAR'
  | 'R2_A_RECEBER'
  | 'R3_PAGAS'
  | 'R4_RECEBIDAS'
  | 'R5_POSICAO_FORNECEDOR'
  | 'R6_VENCIMENTOS';

export interface FiltroRelatorio {
  empresaId: string;
  consolidado?: boolean;
  terceiroCodigo?: string;
  dataDe?: string;
  dataAte?: string;
  status?: StatusParcela | 'TODAS';
  tipoVencimento?: 'TODOS' | 'VENCIDOS' | 'A_VENCER';
}

export interface RelatorioLinha {
  id: string;
  celulas: Array<string | number>;
}

export interface RelatorioResultado {
  tipo: TipoRelatorio;
  titulo: string;
  tituloAba: string;
  colunas: string[];
  linhas: RelatorioLinha[];
  totalCentavos: number;
  linhaTotal: Array<string | number>;
}

function statusLabel(tipo: TipoMovimento, status: StatusParcela, vencimento: string, hoje: string): string {
  if (status === 'CANCELADA') return 'Cancelada';
  if (status === 'QUITADA') return tipo === 'PAGAR' ? 'Quitada' : 'Recebida / Quitada';
  if (status === 'PARCIAL') {
    return tipo === 'PAGAR' ? 'Parcialmente paga' : 'Parcialmente recebida';
  }
  return vencimento < hoje ? 'Vencida' : 'Aberta';
}

function centsToExcelNum(cents: number): number {
  return Math.round(cents) / 100;
}

export async function gerarRelatorio(
  tipo: TipoRelatorio,
  filtro: FiltroRelatorio,
): Promise<RelatorioResultado> {
  const consolidado = Boolean(filtro.consolidado);
  if (!consolidado && !filtro.empresaId) {
    throw new Error('Selecione uma empresa ativa ou marque o relatório consolidado.');
  }

  const hoje = todayISO();
  const empresasList = await db.empresas.toArray();
  const empresasMap = new Map<string, Empresa>(empresasList.map((e) => [e.id, e]));
  const empresaLabel = (id: string) => {
    const e = empresasMap.get(id);
    return e ? `${e.codigo} - ${e.razaoSocial}` : 'Sem empresa';
  };

  if (tipo === 'R1_A_PAGAR' || tipo === 'R2_A_RECEBER') {
    const mov: TipoMovimento = tipo === 'R1_A_PAGAR' ? 'PAGAR' : 'RECEBER';
    let parcelas = consolidado
      ? await db.parcelas.filter((p) => p.tipo === mov && p.empresaId !== '').toArray()
      : await db.parcelas.where('[empresaId+tipo]').equals([filtro.empresaId, mov]).toArray();

    parcelas = parcelas.filter((p) => p.saldoCentavos > 0 && p.status !== 'CANCELADA');
    if (filtro.terceiroCodigo) parcelas = parcelas.filter((p) => p.terceiroCodigo === filtro.terceiroCodigo);
    if (filtro.status && filtro.status !== 'TODAS') parcelas = parcelas.filter((p) => p.status === filtro.status);
    if (filtro.dataDe) parcelas = parcelas.filter((p) => p.vencimento >= filtro.dataDe!);
    if (filtro.dataAte) parcelas = parcelas.filter((p) => p.vencimento <= filtro.dataAte!);

    parcelas.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
    const titulosMap = new Map<string, Titulo>(
      titulos.filter((t): t is Titulo => Boolean(t)).map((t) => [t.id, t]),
    );

    let totalCentavos = 0;
    const linhas: RelatorioLinha[] = parcelas.map((p) => {
      const t = titulosMap.get(p.tituloId);
      totalCentavos += p.saldoCentavos;
      return {
        id: p.id,
        celulas: [
          empresaLabel(p.empresaId),
          p.terceiroCodigo,
          t?.terceiroNomeSnapshot || '',
          t?.numeroNf || '',
          p.numeroFatura,
          t ? formatDateBR(t.dataEmissao) : '',
          formatDateBR(p.vencimento),
          centsToExcelNum(p.saldoCentavos),
          statusLabel(mov, p.status, p.vencimento, hoje),
        ],
      };
    });

    const colSaldo = mov === 'PAGAR' ? 'Saldo a Pagar (R$)' : 'Saldo a Receber (R$)';
    return {
      tipo,
      titulo: mov === 'PAGAR' ? 'Relatório 1 — Duplicatas a Pagar' : 'Relatório 2 — Devoluções a Receber',
      tituloAba: mov === 'PAGAR' ? 'Duplicatas a Pagar' : 'Devolucoes a Receber',
      colunas: ['Empresa', 'Código', 'Fornecedor', 'NF', 'Fatura', 'Emissão', 'Vencimento', colSaldo, 'Situação'],
      linhas,
      totalCentavos,
      linhaTotal: ['TOTAL', '', '', '', '', '', '', centsToExcelNum(totalCentavos), ''],
    };
  }

  if (tipo === 'R3_PAGAS' || tipo === 'R4_RECEBIDAS') {
    const mov: TipoMovimento = tipo === 'R3_PAGAS' ? 'PAGAR' : 'RECEBER';
    let baixas = consolidado
      ? await db.baixas.filter((b) => b.tipo === mov && b.empresaId !== '').toArray()
      : await db.baixas.where('[empresaId+tipo+dataOperacao]').between([filtro.empresaId, mov, ''], [filtro.empresaId, mov, '\uffff']).toArray();

    baixas = baixas.filter((b) => b.tipoOperacao !== 'ESTORNO' && b.estornada === 0);
    if (filtro.dataDe) baixas = baixas.filter((b) => b.dataOperacao >= filtro.dataDe!);
    if (filtro.dataAte) baixas = baixas.filter((b) => b.dataOperacao <= filtro.dataAte!);

    baixas.sort((a, b) => a.dataOperacao.localeCompare(b.dataOperacao));
    const [titulos, parcelas] = await Promise.all([
      db.titulos.bulkGet([...new Set(baixas.map((b) => b.tituloId))]),
      db.parcelas.bulkGet([...new Set(baixas.map((b) => b.parcelaId))]),
    ]);
    const tMap = new Map<string, Titulo>(titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]));
    const pMap = new Map<string, Parcela>(parcelas.filter((x): x is Parcela => Boolean(x)).map((x) => [x.id, x]));

    if (filtro.terceiroCodigo) {
      baixas = baixas.filter((b) => tMap.get(b.tituloId)?.terceiroCodigo === filtro.terceiroCodigo);
    }

    let totalCentavos = 0;
    const linhas: RelatorioLinha[] = baixas.map((b) => {
      const t = tMap.get(b.tituloId);
      const p = pMap.get(b.parcelaId);
      totalCentavos += b.valorCentavos;
      return {
        id: b.id,
        celulas: [
          empresaLabel(b.empresaId),
          t?.terceiroCodigo || '',
          t?.terceiroNomeSnapshot || '',
          t?.numeroNf || '',
          p?.numeroFatura || '',
          formatDateBR(b.dataOperacao),
          centsToExcelNum(b.valorCentavos),
          b.tipoOperacao,
          b.observacao || '',
        ],
      };
    });

    return {
      tipo,
      titulo: mov === 'PAGAR' ? 'Relatório 3 — Duplicatas Pagas' : 'Relatório 4 — Devoluções Recebidas',
      tituloAba: mov === 'PAGAR' ? 'Duplicatas Pagas' : 'Devolucoes Recebidas',
      colunas: ['Empresa', 'Código', 'Fornecedor', 'NF', 'Fatura', 'Data Operação', 'Valor Baixado (R$)', 'Tipo', 'Observação'],
      linhas,
      totalCentavos,
      linhaTotal: ['TOTAL', '', '', '', '', '', centsToExcelNum(totalCentavos), '', ''],
    };
  }

  if (tipo === 'R5_POSICAO_FORNECEDOR') {
    let parcelas = consolidado
      ? await db.parcelas.filter((p) => p.empresaId !== '' && p.status !== 'CANCELADA').toArray()
      : await db.parcelas.where('empresaId').equals(filtro.empresaId).filter((p) => p.status !== 'CANCELADA').toArray();

    if (filtro.terceiroCodigo) parcelas = parcelas.filter((p) => p.terceiroCodigo === filtro.terceiroCodigo);
    if (filtro.dataDe) parcelas = parcelas.filter((p) => p.vencimento >= filtro.dataDe!);
    if (filtro.dataAte) parcelas = parcelas.filter((p) => p.vencimento <= filtro.dataAte!);

    parcelas.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
    const tMap = new Map<string, Titulo>(titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]));

    let totalOriginal = 0;
    let totalBaixado = 0;
    let totalPagar = 0;
    let totalReceber = 0;
    const linhas: RelatorioLinha[] = parcelas.map((p) => {
      const t = tMap.get(p.tituloId);
      totalOriginal += p.valorCentavos;
      totalBaixado += p.valorBaixadoCentavos;
      if (p.tipo === 'PAGAR') totalPagar += p.saldoCentavos;
      else totalReceber += p.saldoCentavos;
      return {
        id: p.id,
        celulas: [
          empresaLabel(p.empresaId),
          p.tipo === 'PAGAR' ? 'A Pagar' : 'A Receber',
          p.terceiroCodigo,
          t?.terceiroNomeSnapshot || '',
          t?.numeroNf || '',
          p.numeroFatura,
          formatDateBR(p.vencimento),
          centsToExcelNum(p.valorCentavos),
          centsToExcelNum(p.valorBaixadoCentavos),
          centsToExcelNum(p.saldoCentavos),
          statusLabel(p.tipo, p.status, p.vencimento, hoje),
        ],
      };
    });

    const totalSaldo = totalPagar + totalReceber;
    return {
      tipo,
      titulo: 'Relatório 5 — Posição por Fornecedor',
      tituloAba: 'Posicao Fornecedor',
      colunas: ['Empresa', 'Carteira', 'Código', 'Fornecedor', 'NF', 'Fatura', 'Vencimento', 'Valor Original (R$)', 'Baixado (R$)', 'Saldo (R$)', 'Situação'],
      linhas,
      totalCentavos: totalSaldo,
      linhaTotal: [
        'TOTAIS',
        '', '', '', '', '', '',
        centsToExcelNum(totalOriginal),
        centsToExcelNum(totalBaixado),
        centsToExcelNum(totalSaldo),
        `Pagar: ${centsToExcelNum(totalPagar).toFixed(2)} | Receber: ${centsToExcelNum(totalReceber).toFixed(2)}`,
      ],
    };
  }

  // R6_VENCIMENTOS
  let parcelas = consolidado
    ? await db.parcelas.filter((p) => p.empresaId !== '' && (p.status === 'ABERTA' || p.status === 'PARCIAL')).toArray()
    : await db.parcelas.where('empresaId').equals(filtro.empresaId).filter((p) => p.status === 'ABERTA' || p.status === 'PARCIAL').toArray();

  if (filtro.terceiroCodigo) parcelas = parcelas.filter((p) => p.terceiroCodigo === filtro.terceiroCodigo);
  if (filtro.dataDe) parcelas = parcelas.filter((p) => p.vencimento >= filtro.dataDe!);
  if (filtro.dataAte) parcelas = parcelas.filter((p) => p.vencimento <= filtro.dataAte!);
  if (filtro.tipoVencimento === 'VENCIDOS') parcelas = parcelas.filter((p) => p.vencimento < hoje);
  if (filtro.tipoVencimento === 'A_VENCER') parcelas = parcelas.filter((p) => p.vencimento >= hoje);

  parcelas.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
  const tMap = new Map<string, Titulo>(titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]));

  let totalCentavos = 0;
  const linhas: RelatorioLinha[] = parcelas.map((p) => {
    const t = tMap.get(p.tituloId);
    totalCentavos += p.saldoCentavos;
    return {
      id: p.id,
      celulas: [
        empresaLabel(p.empresaId),
        p.tipo === 'PAGAR' ? 'Duplicata a Pagar' : 'Devolução a Receber',
        `${p.terceiroCodigo} - ${t?.terceiroNomeSnapshot || ''}`,
        `${t?.numeroNf || ''} / ${p.numeroFatura}`,
        formatDateBR(p.vencimento),
        centsToExcelNum(p.valorCentavos),
        centsToExcelNum(p.saldoCentavos),
        p.vencimento < hoje ? 'Vencido' : 'A vencer',
      ],
    };
  });

  return {
    tipo,
    titulo: 'Relatório 6 — Vencimentos',
    tituloAba: 'Vencimentos',
    colunas: ['Empresa', 'Tipo', 'Fornecedor', 'NF / Fatura', 'Vencimento', 'Valor Original (R$)', 'Saldo (R$)', 'Situação'],
    linhas,
    totalCentavos,
    linhaTotal: ['TOTAL', '', '', '', '', '', centsToExcelNum(totalCentavos), ''],
  };
}

