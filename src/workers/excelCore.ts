import * as XLSX from 'xlsx';
import { db } from '../db/database';
import { buscarTerceiroPorCodigoOuDoc } from '../services/terceirosService';
import { parseDateToISO } from '../utils/dates';
import { parseMoneyToCents, sumCents } from '../utils/money';
import { normalizeText, onlyDigits } from '../utils/normalize';

export interface RawDevolucaoRow {
  linhaPlanilha: number;
  codigoFornecedor: string;
  cnpj: string;
  dataNfRaw: string | number;
  numeroNf: string;
  valorNfRaw: string | number;
  fatura: string;
  vencimentoRaw: string | number;
  valorParcelaRaw: string | number;
  razaoSocial?: string;
  cancelada?: boolean;
}

export type StatusPreviewDevolucao =
  | 'OK'
  | 'FORNECEDOR_NAO_CADASTRADO'
  | 'DUPLICADA'
  | 'ERRO';

export interface PreviewParcelaDevolucao {
  linhaPlanilha: number;
  numeroFatura: string;
  vencimento: string | null;
  valorCentavos: number;
  erro?: string;
}

export interface PreviewGrupoDevolucao {
  chaveGrupo: string;
  codigoInformado: string;
  cnpjInformado: string;
  razaoSocialInformada?: string;
  terceiroCodigo?: string;
  terceiroNome?: string;
  terceiroDoc?: string;
  numeroNf: string;
  dataEmissao: string | null;
  valorTotalCentavos: number;
  parcelas: PreviewParcelaDevolucao[];
  status: StatusPreviewDevolucao;
  mensagens: string[];
}

export interface ResumoFornecedorWorkbook {
  headers: string[];
  rows: Array<Array<string | number>>;
  totalRow: Array<string | number>;
}

type MappedField =
  | 'codigoFornecedor'
  | 'cnpj'
  | 'terceiroGenerico'
  | 'dataNfRaw'
  | 'numeroNf'
  | 'valorNfRaw'
  | 'fatura'
  | 'vencimentoRaw'
  | 'valorParcelaRaw'
  | 'razaoSocial'
  | 'cancelada';

function matchHeaderWithPriority(
  header: string,
): { field: MappedField; priority: number } | null {
  const norm = normalizeText(header).replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return null;

  if (norm === 'TERCEIRO' || norm === 'FORNECEDOR') {
    return { field: 'terceiroGenerico', priority: 2 };
  }
  if ((norm.includes('CODIGO') && norm.includes('FORN')) || norm === 'CODIGO') {
    return { field: 'codigoFornecedor', priority: 2 };
  }
  if (norm === 'CNPJ' || norm === 'CPF' || norm === 'CNPJ CPF' || norm === 'CNPJ/CPF') {
    return { field: 'cnpj', priority: 2 };
  }
  if (norm === 'RAZAO SOCIAL' || norm === 'NOME FORNECEDOR' || norm === 'NOME DO FORNECEDOR') {
    return { field: 'razaoSocial', priority: 2 };
  }
  if (norm === 'CANCEL' || norm === 'CANCELADA' || norm === 'CANCELADO') {
    return { field: 'cancelada', priority: 2 };
  }
  if (norm.includes('ESCRITUR')) {
    return { field: 'dataNfRaw', priority: 3 };
  }
  if (norm === 'DATA NF' || norm === 'DATA DA NF') {
    return { field: 'dataNfRaw', priority: 2 };
  }
  if (norm === 'DATA EMISSAO' || norm === 'DATA DE EMISSAO') {
    return { field: 'dataNfRaw', priority: 1 };
  }
  if (
    norm === 'NUMERO NOTA' ||
    norm === 'NUMERO DA NOTA' ||
    norm === 'NUMERO NF' ||
    norm === 'NR NOTA' ||
    norm === 'NF'
  ) {
    return { field: 'numeroNf', priority: 2 };
  }
  if (norm === 'VALOR CONTABIL' || norm === 'VLR CONTABIL') {
    return { field: 'valorNfRaw', priority: 3 };
  }
  if (norm === 'VALOR NF' || norm === 'VALOR DA NF' || norm === 'VALOR NOTA') {
    return { field: 'valorNfRaw', priority: 2 };
  }
  if ((norm.includes('FATURA') || norm.includes('PARCELA')) && !norm.includes('VALOR')) {
    return { field: 'fatura', priority: 2 };
  }
  if (norm.includes('VENCIMENTO')) {
    return { field: 'vencimentoRaw', priority: 2 };
  }
  if (norm.includes('VALOR') && norm.includes('PARCELA')) {
    return { field: 'valorParcelaRaw', priority: 2 };
  }
  return null;
}

function detectHeaderRow(aoa: Array<Array<string | number | undefined>>): {
  headerIndex: number;
  colMap: Map<number, MappedField>;
} {
  const maxScan = Math.min(25, aoa.length);
  for (let rowIdx = 0; rowIdx < maxScan; rowIdx++) {
    const row = aoa[rowIdx];
    if (!row) continue;

    const bestByField = new Map<MappedField, { colIdx: number; priority: number }>();
    row.forEach((cell, colIdx) => {
      const m = matchHeaderWithPriority(String(cell ?? ''));
      if (!m) return;
      const cur = bestByField.get(m.field);
      if (!cur || m.priority > cur.priority) {
        bestByField.set(m.field, { colIdx, priority: m.priority });
      }
    });

    const hasNf = bestByField.has('numeroNf');
    const hasValor = bestByField.has('valorNfRaw');
    const hasData = bestByField.has('dataNfRaw');
    const hasTerc =
      bestByField.has('terceiroGenerico') ||
      bestByField.has('codigoFornecedor') ||
      bestByField.has('cnpj');

    if (hasNf && hasValor && (hasData || hasTerc)) {
      const colMap = new Map<number, MappedField>();
      for (const [field, info] of bestByField.entries()) {
        colMap.set(info.colIdx, field);
      }
      return { headerIndex: rowIdx, colMap };
    }
  }

  throw new Error(
    'Cabeçalhos não reconhecidos. Envie a planilha do sistema (Número Nota, Dt.Escritur., Valor Contábil, Terceiro) ou use a planilha modelo.',
  );
}

export function parseDevolucoesWorkbook(buffer: ArrayBuffer): RawDevolucaoRow[] {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Planilha sem abas legíveis.');
  }
  const sheet = wb.Sheets[firstSheetName];
  const aoa = XLSX.utils.sheet_to_json<Array<string | number | undefined>>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (aoa.length < 2) {
    throw new Error('Planilha vazia ou sem linhas de dados.');
  }

  const { headerIndex, colMap } = detectHeaderRow(aoa);

  const rows: RawDevolucaoRow[] = [];
  for (let i = headerIndex + 1; i < aoa.length; i++) {
    const line = aoa[i];
    if (!line || line.every((c) => String(c ?? '').trim() === '')) continue;

    const record: RawDevolucaoRow = {
      linhaPlanilha: i + 1,
      codigoFornecedor: '',
      cnpj: '',
      dataNfRaw: '',
      numeroNf: '',
      valorNfRaw: '',
      fatura: '',
      vencimentoRaw: '',
      valorParcelaRaw: '',
    };

    for (const [colIdx, field] of colMap.entries()) {
      const val = line[colIdx];
      const strVal = String(val ?? '').trim();

      if (field === 'terceiroGenerico') {
        const digits = onlyDigits(strVal);
        if (digits.length >= 11) {
          if (!record.cnpj) record.cnpj = strVal;
        } else if (strVal && !record.codigoFornecedor) {
          record.codigoFornecedor = strVal;
        }
      } else if (field === 'razaoSocial') {
        record.razaoSocial = strVal;
      } else if (field === 'cancelada') {
        const normCancel = normalizeText(strVal);
        record.cancelada = normCancel === 'SIM' || normCancel === 'S';
      } else if (
        field === 'codigoFornecedor' ||
        field === 'cnpj' ||
        field === 'numeroNf' ||
        field === 'fatura'
      ) {
        record[field] = strVal;
      } else {
        record[field] = val ?? '';
      }
    }

    // Ignora eventuais linhas de totalização no fim da planilha do ERP
    if (!record.numeroNf && !record.codigoFornecedor && !record.cnpj) continue;
    rows.push(record);
  }

  return rows;
}

export async function validarGruposDevolucoes(
  rows: RawDevolucaoRow[],
  empresaId: string,
): Promise<PreviewGrupoDevolucao[]> {
  if (!empresaId) throw new Error('Selecione a empresa antes de validar a importação.');

  const groupsMap = new Map<string, RawDevolucaoRow[]>();
  for (const r of rows) {
    const idFornecedor = r.codigoFornecedor || onlyDigits(r.cnpj) || `LINHA_${r.linhaPlanilha}`;
    const key = `${idFornecedor}::${r.numeroNf || `LINHA_${r.linhaPlanilha}`}`;
    const arr = groupsMap.get(key) ?? [];
    arr.push(r);
    groupsMap.set(key, arr);
  }

  const result: PreviewGrupoDevolucao[] = [];

  for (const [chaveGrupo, groupRows] of groupsMap.entries()) {
    const first = groupRows[0];
    const mensagens: string[] = [];

    if (groupRows.some((r) => r.cancelada)) {
      mensagens.push('Nota marcada como cancelada na planilha (Cancel = SIM).');
    }

    const terceiro = await buscarTerceiroPorCodigoOuDoc(
      first.codigoFornecedor,
      first.cnpj,
    );

    const dataEmissao = parseDateToISO(first.dataNfRaw);
    if (!dataEmissao) mensagens.push('Data da NF / escrituração inválida.');

    let valorTotalCentavos = 0;
    try {
      valorTotalCentavos = parseMoneyToCents(first.valorNfRaw);
      if (valorTotalCentavos <= 0) mensagens.push('Valor contábil / NF deve ser maior que zero.');
    } catch {
      mensagens.push('Valor contábil / NF inválido.');
    }

    if (!first.numeroNf) mensagens.push('Número da NF vazio.');

    const parcelas: PreviewParcelaDevolucao[] = [];
    const padQtd = String(groupRows.length).padStart(3, '0');

    for (let idx = 0; idx < groupRows.length; idx++) {
      const row = groupRows[idx];
      const hasVencCol = String(row.vencimentoRaw ?? '').trim() !== '';
      const hasValParcelaCol = String(row.valorParcelaRaw ?? '').trim() !== '';

      const vencimento = hasVencCol
        ? parseDateToISO(row.vencimentoRaw)
        : dataEmissao;

      let valorParcela = 0;
      let erroParcela: string | undefined;

      if (!vencimento) erroParcela = 'Vencimento inválido';

      try {
        const rawVal = hasValParcelaCol ? row.valorParcelaRaw : row.valorNfRaw;
        valorParcela = parseMoneyToCents(rawVal);
        if (valorParcela <= 0) erroParcela = erroParcela ?? 'Valor da parcela deve ser > 0';
      } catch {
        erroParcela = erroParcela ?? 'Valor da parcela inválido';
      }

      const numeroFatura =
        row.fatura || `${String(idx + 1).padStart(3, '0')}/${padQtd}`;
      if (erroParcela) mensagens.push(`Linha ${row.linhaPlanilha}: ${erroParcela}`);

      parcelas.push({
        linhaPlanilha: row.linhaPlanilha,
        numeroFatura,
        vencimento,
        valorCentavos: valorParcela,
        erro: erroParcela,
      });
    }

    const somaParcelas = sumCents(parcelas.map((p) => p.valorCentavos));
    if (valorTotalCentavos > 0 && somaParcelas !== valorTotalCentavos) {
      mensagens.push(
        `Soma das parcelas (${(somaParcelas / 100).toFixed(2)}) diverge do Valor NF (${(valorTotalCentavos / 100).toFixed(2)}).`,
      );
    }

    let duplicada = false;
    if (terceiro && first.numeroNf) {
      const existentes = await db.titulos
        .where('[empresaId+tipo+terceiroCodigo+numeroNf]')
        .equals([empresaId, 'RECEBER', terceiro.codigo, first.numeroNf])
        .filter((t) => t.status !== 'CANCELADO')
        .toArray();

      if (existentes.length > 0) {
        const existingParcelas = await db.parcelas
          .where('tituloId')
          .anyOf(existentes.map((e) => e.id))
          .toArray();
        const faturasExistentes = new Set(existingParcelas.map((p) => p.numeroFatura));
        if (parcelas.some((p) => faturasExistentes.has(p.numeroFatura))) {
          duplicada = true;
          mensagens.push('NF/fatura já importada nesta empresa.');
        }
      }
    }

    let status: StatusPreviewDevolucao = 'OK';
    if (mensagens.length > 0 && !duplicada) {
      status = 'ERRO';
    } else if (!terceiro) {
      status = 'FORNECEDOR_NAO_CADASTRADO';
      mensagens.push('Fornecedor não encontrado no cadastro local.');
    } else if (duplicada) {
      status = 'DUPLICADA';
    }

    result.push({
      chaveGrupo,
      codigoInformado: first.codigoFornecedor,
      cnpjInformado: first.cnpj,
      razaoSocialInformada: first.razaoSocial || undefined,
      terceiroCodigo: terceiro?.codigo,
      terceiroNome: terceiro?.razaoSocial,
      terceiroDoc: terceiro?.documentoOriginal,
      numeroNf: first.numeroNf,
      dataEmissao,
      valorTotalCentavos,
      parcelas,
      status,
      mensagens,
    });
  }

  return result;
}

export function buildModeloDevolucoesWorkbook(): ArrayBuffer {
  const aoa = [
    [
      'Código fornecedor',
      'CNPJ',
      'Data NF',
      'Número NF',
      'Valor NF',
      'Fatura',
      'Vencimento',
      'Valor parcela',
    ],
    ['001234', '00.000.000/0001-00', '10/11/2026', '1254', 2500.0, '001/002', '10/12/2026', 1250.0],
    ['001234', '00.000.000/0001-00', '10/11/2026', '1254', 2500.0, '002/002', '10/01/2027', 1250.0],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 18 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
  ];
  for (const addr of ['E2', 'H2', 'E3', 'H3']) {
    if (ws[addr]) ws[addr].z = '#,##0.00';
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Modelo Devolucoes');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

function buildStyledSheet(
  headers: string[],
  rows: Array<Array<string | number>>,
  totalRow?: Array<string | number>,
): XLSX.WorkSheet {
  const aoa: Array<Array<string | number>> = [headers, ...rows];
  if (totalRow) aoa.push(totalRow);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');

  for (let R = 1; R <= range.e.r; R++) {
    for (let C = 0; C <= range.e.c; C++) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[addr];
      if (cell && cell.t === 'n') {
        cell.z = '#,##0.00';
      }
    }
  }

  ws['!cols'] = headers.map((h, colIdx) => {
    let maxLen = h.length;
    for (const r of rows) {
      const v = r[colIdx];
      const len = String(v ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
  });

  return ws;
}

export function buildRelatorioWorkbook(
  tituloAba: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  totalRow?: Array<string | number>,
  resumoFornecedores?: ResumoFornecedorWorkbook,
): ArrayBuffer {
  const safeSheetName = tituloAba.slice(0, 31).replace(/[\\/?*[\]]/g, '_');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(headers, rows, totalRow),
    safeSheetName,
  );

  if (resumoFornecedores) {
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(
        resumoFornecedores.headers,
        resumoFornecedores.rows,
        resumoFornecedores.totalRow,
      ),
      'Resumo por Fornecedor',
    );
  }

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
