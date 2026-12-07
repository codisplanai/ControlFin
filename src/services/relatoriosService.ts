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
  isSubtotal?: boolean;
}

export interface RelatorioItemFornecedor {
  codigoCtb: string;
  nFatura: string;
  esp: string;
  entrada: string;
  vencimento: string;
  valorCentavos: number;
  pagamento: string;
}

export interface RelatorioGrupoFornecedor {
  terceiroCodigo: string;
  terceiroDoc: string;
  terceiroNome: string;
  itens: RelatorioItemFornecedor[];
  totalCentavos: number;
}

export interface RelatorioResultado {
  tipo: TipoRelatorio;
  titulo: string;
  tituloPdf: string;
  tituloAba: string;
  periodoTexto: string;
  empresaCabecalho: { codigo?: string; label: string; cnpj?: string };
  rotuloTotalFornecedor: string;
  rotuloTotalGeral: string;
  colunas: string[];
  linhas: RelatorioLinha[];
  gruposFornecedores: RelatorioGrupoFornecedor[];
  totalCentavos: number;
  linhaTotal: Array<string | number>;
}

function statusLabel(
  tipo: TipoMovimento,
  status: StatusParcela,
  vencimento: string,
  hoje: string,
): string {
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

const PROSOFT_R3_CONTA_DEBITO = '20100';
const PROSOFT_R3_CONTA_CAIXA = '11002';
const PROSOFT_R3_HEADERS = [
  'Data',
  'Conta Debito (fixa)',
  'Terceiro (codigo de terceiro)',
  'Conta Credito (banco ou caixa)',
  'Historico (Pago dupl.n. "completa com numero da duplicata")',
  'Valor',
];

export function buildR3ProsoftExport(gruposFornecedores: RelatorioGrupoFornecedor[]): {
  tituloAba: string;
  headers: string[];
  rows: Array<Array<string | number>>;
} {
  const rows: Array<Array<string | number>> = [];
  for (const grupo of gruposFornecedores) {
    for (const item of grupo.itens) {
      rows.push([
        item.pagamento,
        PROSOFT_R3_CONTA_DEBITO,
        grupo.terceiroCodigo,
        item.codigoCtb || PROSOFT_R3_CONTA_CAIXA,
        item.nFatura ? `Pago dupl.n. ${item.nFatura}` : 'Pago dupl.n.',
        centsToExcelNum(item.valorCentavos),
      ]);
    }
  }
  return {
    tituloAba: 'Plan1',
    headers: [...PROSOFT_R3_HEADERS],
    rows,
  };
}

export function buildRelatorioFilename(
  resultado: Pick<RelatorioResultado, 'tipo' | 'empresaCabecalho'>,
  ext: 'xlsx' | 'pdf',
  dateStr = todayISO(),
): string {
  const rawPrefix = resultado.empresaCabecalho.codigo?.trim();
  const prefix = rawPrefix
    ? rawPrefix.replace(/[\\/:*?"<>|]+/g, '_')
    : 'CONSOLIDADO';
  return `${prefix} - ${resultado.tipo.toLowerCase()}-${dateStr}.${ext}`;
}

function formatNFatura(numeroNf: string, fatura: string): string {
  const nf = numeroNf.trim();
  const fat = fatura.trim();
  const slashIdx = fat.indexOf('/');
  const parcelaPart = slashIdx >= 0 ? String(Number(fat.slice(0, slashIdx)) || fat.slice(0, slashIdx)) : fat;
  if (!nf) return fat;
  if (!parcelaPart) return nf;
  return `${nf}/${parcelaPart}`;
}

function buildPeriodoTexto(dataDe?: string, dataAte?: string): string {
  if (dataDe && dataAte) {
    return `Período de ${formatDateBR(dataDe)} até ${formatDateBR(dataAte)}`;
  }
  if (dataDe) return `A partir de ${formatDateBR(dataDe)}`;
  if (dataAte) return `Até ${formatDateBR(dataAte)}`;
  return `Emitido em ${formatDateBR(todayISO())}`;
}

function buildGruposOrdenados(
  entries: Array<{
    terceiroCodigo: string;
    terceiroDoc: string;
    terceiroNome: string;
    item: RelatorioItemFornecedor;
    linha: RelatorioLinha;
    sortKey: string;
  }>,
  insertSubtotalsInLinhas: boolean,
  buildSubtotalRow: (grupo: RelatorioGrupoFornecedor) => RelatorioLinha,
): {
  gruposFornecedores: RelatorioGrupoFornecedor[];
  linhasAgrupadas: RelatorioLinha[];
} {
  const map = new Map<
    string,
    {
      grupo: RelatorioGrupoFornecedor;
      items: Array<{ item: RelatorioItemFornecedor; linha: RelatorioLinha; sortKey: string }>;
    }
  >();

  for (const e of entries) {
    const key = e.terceiroCodigo || e.terceiroDoc || e.terceiroNome;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        grupo: {
          terceiroCodigo: e.terceiroCodigo,
          terceiroDoc: e.terceiroDoc,
          terceiroNome: e.terceiroNome || '(Sem razão social)',
          itens: [],
          totalCentavos: 0,
        },
        items: [],
      };
      map.set(key, bucket);
    }
    bucket.items.push({ item: e.item, linha: e.linha, sortKey: e.sortKey });
    bucket.grupo.totalCentavos += e.item.valorCentavos;
  }

  const buckets = [...map.values()].sort((a, b) =>
    (a.grupo.terceiroDoc || a.grupo.terceiroNome).localeCompare(
      b.grupo.terceiroDoc || b.grupo.terceiroNome,
    ),
  );

  const gruposFornecedores: RelatorioGrupoFornecedor[] = [];
  const linhasAgrupadas: RelatorioLinha[] = [];

  for (const b of buckets) {
    b.items.sort((x, y) => x.sortKey.localeCompare(y.sortKey));
    b.grupo.itens = b.items.map((x) => x.item);
    gruposFornecedores.push(b.grupo);

    if (insertSubtotalsInLinhas) {
      for (const x of b.items) {
        linhasAgrupadas.push(x.linha);
      }
      linhasAgrupadas.push(buildSubtotalRow(b.grupo));
    }
  }

  return { gruposFornecedores, linhasAgrupadas };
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
  const empresaAtiva = empresasMap.get(filtro.empresaId);
  const empresaCabecalho = consolidado
    ? { label: 'TODAS AS EMPRESAS (CONSOLIDADO)', cnpj: undefined }
    : {
        codigo: empresaAtiva?.codigo,
        label: empresaAtiva
          ? `${empresaAtiva.codigo} - ${empresaAtiva.razaoSocial}`
          : 'Empresa não identificada',
        cnpj: empresaAtiva?.cnpj,
      };
  const periodoTexto = buildPeriodoTexto(filtro.dataDe, filtro.dataAte);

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

    const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
    const titulosMap = new Map<string, Titulo>(
      titulos.filter((t): t is Titulo => Boolean(t)).map((t) => [t.id, t]),
    );

    let totalCentavos = 0;
    const entries = parcelas.map((p) => {
      const t = titulosMap.get(p.tituloId);
      totalCentavos += p.saldoCentavos;
      return {
        terceiroCodigo: p.terceiroCodigo,
        terceiroDoc: t?.terceiroDocSnapshot || '',
        terceiroNome: t?.terceiroNomeSnapshot || '',
        sortKey: `${p.vencimento}::${t?.numeroNf || ''}::${p.ordem}`,
        item: {
          codigoCtb: '',
          nFatura: formatNFatura(t?.numeroNf || '', p.numeroFatura),
          esp: 'NF',
          entrada: t ? formatDateBR(t.dataEmissao) : '',
          vencimento: formatDateBR(p.vencimento),
          valorCentavos: p.saldoCentavos,
          pagamento: '___/___/___',
        },
        linha: {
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
        },
      };
    });

    const { gruposFornecedores, linhasAgrupadas } = buildGruposOrdenados(
      entries,
      true,
      (g) => ({
        id: `sub-${g.terceiroCodigo}`,
        isSubtotal: true,
        celulas: [
          '',
          g.terceiroCodigo,
          `Subtotal — ${g.terceiroNome}`,
          '',
          '',
          '',
          '',
          centsToExcelNum(g.totalCentavos),
          `${g.itens.length} título(s)`,
        ],
      }),
    );

    const colSaldo = mov === 'PAGAR' ? 'Saldo a Pagar (R$)' : 'Saldo a Receber (R$)';
    return {
      tipo,
      titulo:
        mov === 'PAGAR'
          ? 'Relatório 1 — Duplicatas a Pagar'
          : 'Relatório 2 — Devoluções a Receber',
      tituloPdf: mov === 'PAGAR' ? 'CONTAS A PAGAR' : 'DEVOLUÇÕES A RECEBER',
      tituloAba: mov === 'PAGAR' ? 'Duplicatas a Pagar' : 'Devolucoes a Receber',
      periodoTexto,
      empresaCabecalho,
      rotuloTotalFornecedor:
        mov === 'PAGAR'
          ? 'Total a pagar para o Fornecedor ---->'
          : 'Total a receber do Fornecedor ---->',
      rotuloTotalGeral:
        mov === 'PAGAR' ? 'Total a pagar Geral ---->' : 'Total a receber Geral ---->',
      colunas: [
        'Empresa',
        'Código',
        'Fornecedor',
        'NF',
        'Fatura',
        'Emissão',
        'Vencimento',
        colSaldo,
        'Situação',
      ],
      linhas: linhasAgrupadas,
      gruposFornecedores,
      totalCentavos,
      linhaTotal: ['TOTAL GERAL', '', '', '', '', '', '', centsToExcelNum(totalCentavos), ''],
    };
  }

  if (tipo === 'R3_PAGAS' || tipo === 'R4_RECEBIDAS') {
    const mov: TipoMovimento = tipo === 'R3_PAGAS' ? 'PAGAR' : 'RECEBER';
    let baixas = consolidado
      ? await db.baixas.filter((b) => b.tipo === mov && b.empresaId !== '').toArray()
      : await db.baixas
          .where('[empresaId+tipo+dataOperacao]')
          .between([filtro.empresaId, mov, ''], [filtro.empresaId, mov, '\uffff'])
          .toArray();

    baixas = baixas.filter((b) => b.tipoOperacao !== 'ESTORNO' && b.estornada === 0);
    if (filtro.dataDe) baixas = baixas.filter((b) => b.dataOperacao >= filtro.dataDe!);
    if (filtro.dataAte) baixas = baixas.filter((b) => b.dataOperacao <= filtro.dataAte!);

    const [titulos, parcelas] = await Promise.all([
      db.titulos.bulkGet([...new Set(baixas.map((b) => b.tituloId))]),
      db.parcelas.bulkGet([...new Set(baixas.map((b) => b.parcelaId))]),
    ]);
    const tMap = new Map<string, Titulo>(
      titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]),
    );
    const pMap = new Map<string, Parcela>(
      parcelas.filter((x): x is Parcela => Boolean(x)).map((x) => [x.id, x]),
    );

    if (filtro.terceiroCodigo) {
      baixas = baixas.filter((b) => tMap.get(b.tituloId)?.terceiroCodigo === filtro.terceiroCodigo);
    }

    let totalCentavos = 0;
    const entries = baixas.map((b) => {
      const t = tMap.get(b.tituloId);
      const p = pMap.get(b.parcelaId);
      totalCentavos += b.valorCentavos;
      return {
        terceiroCodigo: t?.terceiroCodigo || '',
        terceiroDoc: t?.terceiroDocSnapshot || '',
        terceiroNome: t?.terceiroNomeSnapshot || '',
        sortKey: `${b.dataOperacao}::${t?.numeroNf || ''}::${p?.ordem || 0}`,
        item: {
          codigoCtb: b.bancoAcesso || '',
          nFatura: formatNFatura(t?.numeroNf || '', p?.numeroFatura || ''),
          esp: 'NF',
          entrada: t ? formatDateBR(t.dataEmissao) : '',
          vencimento: p ? formatDateBR(p.vencimento) : '',
          valorCentavos: b.valorCentavos,
          pagamento: formatDateBR(b.dataOperacao),
        },
        linha: {
          id: b.id,
          celulas: [
            empresaLabel(b.empresaId),
            t?.terceiroCodigo || '',
            t?.terceiroNomeSnapshot || '',
            t?.numeroNf || '',
            p?.numeroFatura || '',
            formatDateBR(b.dataOperacao),
            b.bancoAcesso
              ? `${b.bancoAcesso}${b.bancoNomeSnapshot ? ` — ${b.bancoNomeSnapshot}` : ''}`
              : '',
            centsToExcelNum(b.valorCentavos),
            b.tipoOperacao,
            b.observacao || '',
          ],
        },
      };
    });

    const { gruposFornecedores, linhasAgrupadas } = buildGruposOrdenados(
      entries,
      true,
      (g) => ({
        id: `sub-${g.terceiroCodigo}`,
        isSubtotal: true,
        celulas: [
          '',
          g.terceiroCodigo,
          `Subtotal — ${g.terceiroNome}`,
          '',
          '',
          '',
          '',
          centsToExcelNum(g.totalCentavos),
          `${g.itens.length} baixa(s)`,
          '',
        ],
      }),
    );

    return {
      tipo,
      titulo:
        mov === 'PAGAR'
          ? 'Relatório 3 — Duplicatas Pagas'
          : 'Relatório 4 — Devoluções Recebidas',
      tituloPdf: mov === 'PAGAR' ? 'DUPLICATAS PAGAS' : 'DEVOLUÇÕES RECEBIDAS',
      tituloAba: mov === 'PAGAR' ? 'Duplicatas Pagas' : 'Devolucoes Recebidas',
      periodoTexto,
      empresaCabecalho,
      rotuloTotalFornecedor:
        mov === 'PAGAR'
          ? 'Total pago ao Fornecedor ---->'
          : 'Total recebido do Fornecedor ---->',
      rotuloTotalGeral:
        mov === 'PAGAR' ? 'Total pago Geral ---->' : 'Total recebido Geral ---->',
      colunas: [
        'Empresa',
        'Código',
        'Fornecedor',
        'NF',
        'Fatura',
        'Data Operação',
        'Banco',
        'Valor Baixado (R$)',
        'Tipo',
        'Observação',
      ],
      linhas: linhasAgrupadas,
      gruposFornecedores,
      totalCentavos,
      linhaTotal: ['TOTAL GERAL', '', '', '', '', '', '', centsToExcelNum(totalCentavos), '', ''],
    };
  }

  if (tipo === 'R5_POSICAO_FORNECEDOR') {
    let parcelas = consolidado
      ? await db.parcelas.filter((p) => p.empresaId !== '' && p.status !== 'CANCELADA').toArray()
      : await db.parcelas
          .where('empresaId')
          .equals(filtro.empresaId)
          .filter((p) => p.status !== 'CANCELADA')
          .toArray();

    if (filtro.terceiroCodigo) parcelas = parcelas.filter((p) => p.terceiroCodigo === filtro.terceiroCodigo);
    if (filtro.dataDe) parcelas = parcelas.filter((p) => p.vencimento >= filtro.dataDe!);
    if (filtro.dataAte) parcelas = parcelas.filter((p) => p.vencimento <= filtro.dataAte!);

    const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
    const tMap = new Map<string, Titulo>(
      titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]),
    );

    let totalOriginal = 0;
    let totalBaixado = 0;
    let totalPagar = 0;
    let totalReceber = 0;

    const extrasByGrupo = new Map<string, { orig: number; baix: number; saldo: number }>();

    const entries = parcelas.map((p) => {
      const t = tMap.get(p.tituloId);
      totalOriginal += p.valorCentavos;
      totalBaixado += p.valorBaixadoCentavos;
      if (p.tipo === 'PAGAR') totalPagar += p.saldoCentavos;
      else totalReceber += p.saldoCentavos;

      const cur = extrasByGrupo.get(p.terceiroCodigo) ?? { orig: 0, baix: 0, saldo: 0 };
      cur.orig += p.valorCentavos;
      cur.baix += p.valorBaixadoCentavos;
      cur.saldo += p.saldoCentavos;
      extrasByGrupo.set(p.terceiroCodigo, cur);

      return {
        terceiroCodigo: p.terceiroCodigo,
        terceiroDoc: t?.terceiroDocSnapshot || '',
        terceiroNome: t?.terceiroNomeSnapshot || '',
        sortKey: `${p.vencimento}::${t?.numeroNf || ''}::${p.ordem}`,
        item: {
          codigoCtb: p.tipo === 'PAGAR' ? 'PAG' : 'REC',
          nFatura: formatNFatura(t?.numeroNf || '', p.numeroFatura),
          esp: 'NF',
          entrada: t ? formatDateBR(t.dataEmissao) : '',
          vencimento: formatDateBR(p.vencimento),
          valorCentavos: p.saldoCentavos,
          pagamento: p.status === 'QUITADA' ? 'QUITADA' : '___/___/___',
        },
        linha: {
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
        },
      };
    });

    const { gruposFornecedores, linhasAgrupadas } = buildGruposOrdenados(
      entries,
      true,
      (g) => {
        const ext = extrasByGrupo.get(g.terceiroCodigo) ?? { orig: 0, baix: 0, saldo: 0 };
        return {
          id: `sub-${g.terceiroCodigo}`,
          isSubtotal: true,
          celulas: [
            '',
            '',
            g.terceiroCodigo,
            `Subtotal — ${g.terceiroNome}`,
            '',
            '',
            '',
            centsToExcelNum(ext.orig),
            centsToExcelNum(ext.baix),
            centsToExcelNum(ext.saldo),
            `${g.itens.length} parcela(s)`,
          ],
        };
      },
    );

    const totalSaldo = totalPagar + totalReceber;
    return {
      tipo,
      titulo: 'Relatório 5 — Posição por Fornecedor',
      tituloPdf: 'POSIÇÃO POR FORNECEDOR',
      tituloAba: 'Posicao Fornecedor',
      periodoTexto,
      empresaCabecalho,
      rotuloTotalFornecedor: 'Saldo total do Fornecedor ---->',
      rotuloTotalGeral: 'Saldo total Geral ---->',
      colunas: [
        'Empresa',
        'Carteira',
        'Código',
        'Fornecedor',
        'NF',
        'Fatura',
        'Vencimento',
        'Valor Original (R$)',
        'Baixado (R$)',
        'Saldo (R$)',
        'Situação',
      ],
      linhas: linhasAgrupadas,
      gruposFornecedores,
      totalCentavos: totalSaldo,
      linhaTotal: [
        'TOTAL GERAL',
        '',
        '',
        '',
        '',
        '',
        '',
        centsToExcelNum(totalOriginal),
        centsToExcelNum(totalBaixado),
        centsToExcelNum(totalSaldo),
        `Pagar: ${centsToExcelNum(totalPagar).toFixed(2)} | Receber: ${centsToExcelNum(totalReceber).toFixed(2)}`,
      ],
    };
  }

  // R6_VENCIMENTOS (detalhe ordenado por vencimento + grupos por fornecedor para totais/PDF)
  let parcelas = consolidado
    ? await db.parcelas
        .filter((p) => p.empresaId !== '' && (p.status === 'ABERTA' || p.status === 'PARCIAL'))
        .toArray()
    : await db.parcelas
        .where('empresaId')
        .equals(filtro.empresaId)
        .filter((p) => p.status === 'ABERTA' || p.status === 'PARCIAL')
        .toArray();

  if (filtro.terceiroCodigo) parcelas = parcelas.filter((p) => p.terceiroCodigo === filtro.terceiroCodigo);
  if (filtro.dataDe) parcelas = parcelas.filter((p) => p.vencimento >= filtro.dataDe!);
  if (filtro.dataAte) parcelas = parcelas.filter((p) => p.vencimento <= filtro.dataAte!);
  if (filtro.tipoVencimento === 'VENCIDOS') parcelas = parcelas.filter((p) => p.vencimento < hoje);
  if (filtro.tipoVencimento === 'A_VENCER') parcelas = parcelas.filter((p) => p.vencimento >= hoje);

  parcelas.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const titulos = await db.titulos.bulkGet([...new Set(parcelas.map((p) => p.tituloId))]);
  const tMap = new Map<string, Titulo>(
    titulos.filter((x): x is Titulo => Boolean(x)).map((x) => [x.id, x]),
  );

  let totalCentavos = 0;
  const entries = parcelas.map((p) => {
    const t = tMap.get(p.tituloId);
    totalCentavos += p.saldoCentavos;
    return {
      terceiroCodigo: p.terceiroCodigo,
      terceiroDoc: t?.terceiroDocSnapshot || '',
      terceiroNome: t?.terceiroNomeSnapshot || '',
      sortKey: `${p.vencimento}::${t?.numeroNf || ''}::${p.ordem}`,
      item: {
        codigoCtb: p.tipo === 'PAGAR' ? 'PAG' : 'REC',
        nFatura: formatNFatura(t?.numeroNf || '', p.numeroFatura),
        esp: 'NF',
        entrada: t ? formatDateBR(t.dataEmissao) : '',
        vencimento: formatDateBR(p.vencimento),
        valorCentavos: p.saldoCentavos,
        pagamento: '___/___/___',
      },
      linha: {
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
      },
    };
  });

  const { gruposFornecedores } = buildGruposOrdenados(
    entries,
    false,
    () => ({ id: '', celulas: [] }),
  );

  return {
    tipo,
    titulo: 'Relatório 6 — Vencimentos',
    tituloPdf: 'VENCIMENTOS EM ABERTO',
    tituloAba: 'Vencimentos',
    periodoTexto,
    empresaCabecalho,
    rotuloTotalFornecedor: 'Total do Fornecedor ---->',
    rotuloTotalGeral: 'Total Geral ---->',
    colunas: [
      'Empresa',
      'Tipo',
      'Fornecedor',
      'NF / Fatura',
      'Vencimento',
      'Valor Original (R$)',
      'Saldo (R$)',
      'Situação',
    ],
    linhas: entries.map((e) => e.linha),
    gruposFornecedores,
    totalCentavos,
    linhaTotal: ['TOTAL GERAL', '', '', '', '', '', centsToExcelNum(totalCentavos), ''],
  };
}
