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

function matchHeaderKey(header: string): keyof Omit<RawDevolucaoRow, 'linhaPlanilha'> | null {
  const norm = normalizeText(header);
  if (norm.includes('CODIGO') && norm.includes('FORN')) return 'codigoFornecedor';
  if (norm === 'CODIGO') return 'codigoFornecedor';
  if (norm.includes('CNPJ') || norm.includes('CPF')) return 'cnpj';
  if (norm.includes('DATA') && norm.includes('NF')) return 'dataNfRaw';
  if (norm.includes('NUMERO') && norm.includes('NF')) return 'numeroNf';
  if (norm === 'NF') return 'numeroNf';
  if (norm.includes('VALOR') && norm.includes('NF')) return 'valorNfRaw';
  if (norm.includes('FATURA') || norm.includes('PARCELA') && !norm.includes('VALOR')) return 'fatura';
  if (norm.includes('VENCIMENTO')) return 'vencimentoRaw';
  if (norm.includes('VALOR') && norm.includes('PARCELA')) return 'valorParcelaRaw';
  return null;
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

  const headerRow = aoa[0];
  const colMap = new Map<number, keyof Omit<RawDevolucaoRow, 'linhaPlanilha'>>();
  headerRow.forEach((cell, idx) => {
    const mapped = matchHeaderKey(String(cell ?? ''));
    if (mapped) colMap.set(idx, mapped);
  });

  if (!colMap.size || ![...colMap.values()].includes('numeroNf')) {
    throw new Error(
      'Cabeçalhos não reconhecidos. Use o modelo: Código fornecedor | CNPJ | Data NF | Número NF | Valor NF | Fatura | Vencimento | Valor parcela.',
    );
  }

  const rows: RawDevolucaoRow[] = [];
  for (let i = 1; i < aoa.length; i++) {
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
      if (field === 'codigoFornecedor' || field === 'cnpj' || field === 'numeroNf' || field === 'fatura') {
        record[field] = String(val ?? '').trim();
      } else {
        record[field] = val ?? '';
      }
    }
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

    const terceiro = await buscarTerceiroPorCodigoOuDoc(
      first.codigoFornecedor,
      first.cnpj,
    );

    const dataEmissao = parseDateToISO(first.dataNfRaw);
    if (!dataEmissao) mensagens.push('Data da NF inválida.');

    let valorTotalCentavos = 0;
    try {
      valorTotalCentavos = parseMoneyToCents(first.valorNfRaw);
      if (valorTotalCentavos <= 0) mensagens.push('Valor da NF deve ser maior que zero.');
    } catch {
      mensagens.push('Valor da NF inválido.');
    }

    if (!first.numeroNf) mensagens.push('Número da NF vazio.');

    const parcelas: PreviewParcelaDevolucao[] = [];
    for (const row of groupRows) {
      const vencimento = parseDateToISO(row.vencimentoRaw);
      let valorParcela = 0;
      let erroParcela: string | undefined;

      if (!vencimento) erroParcela = 'Vencimento inválido';
      try {
        valorParcela = parseMoneyToCents(row.valorParcelaRaw);
        if (valorParcela <= 0) erroParcela = 'Valor da parcela deve ser > 0';
      } catch {
        erroParcela = 'Valor da parcela inválido';
      }

      if (!row.fatura) erroParcela = erroParcela ?? 'Fatura vazia';
      if (erroParcela) mensagens.push(`Linha ${row.linhaPlanilha}: ${erroParcela}`);

      parcelas.push({
        linhaPlanilha: row.linhaPlanilha,
        numeroFatura: row.fatura || '001/001',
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

export function buildRelatorioWorkbook(
  tituloAba: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  totalRow?: Array<string | number>,
): ArrayBuffer {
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

  const safeSheetName = tituloAba.slice(0, 31).replace(/[\\/?*[\]]/g, '_');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

