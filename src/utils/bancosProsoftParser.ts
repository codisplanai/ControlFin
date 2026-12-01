import * as XLSX from 'xlsx';
import { normalizeText } from './normalize';

export interface BancoProsoftRow {
  acesso: string;
  nomeConta: string;
}

export interface BancoProsoftParseError {
  linha: number;
  motivo: string;
}

export interface BancoProsoftParseResult {
  registros: BancoProsoftRow[];
  erros: BancoProsoftParseError[];
  totalLinhasLidas: number;
  duplicadosNoArquivo: number;
}

const ACESSO_PRIORITY: Record<string, number> = {
  acesso: 100,
  'cod acesso': 90,
  'codigo acesso': 90,
  'conta acesso': 85,
  codigo: 50,
  cod: 40,
};

const NOME_PRIORITY: Record<string, number> = {
  'nome da conta': 100,
  'nome conta': 95,
  descricao: 70,
  banco: 65,
  nome: 55,
  conta: 30,
};

function normalizeHeader(cell: unknown): string {
  return normalizeText(String(cell ?? ''))
    .toLowerCase()
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

function parseCsvWithDelimiter(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

interface HeaderMatch {
  headerRowIdx: number;
  acessoCol: number;
  nomeCol: number;
  score: number;
}

function findHeader(rows: unknown[][]): HeaderMatch | null {
  const scanLimit = Math.min(rows.length, 10);
  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r] ?? [];
    let bestAcessoCol = -1;
    let bestAcessoPrio = 0;
    let bestNomeCol = -1;
    let bestNomePrio = 0;

    for (let c = 0; c < cells.length; c++) {
      const h = normalizeHeader(cells[c]);
      const aPrio = ACESSO_PRIORITY[h] ?? 0;
      const nPrio = NOME_PRIORITY[h] ?? 0;
      if (aPrio > bestAcessoPrio) {
        bestAcessoPrio = aPrio;
        bestAcessoCol = c;
      }
      if (nPrio > bestNomePrio && c !== bestAcessoCol) {
        bestNomePrio = nPrio;
        bestNomeCol = c;
      }
    }

    // Re-evaluate nomeCol in case bestAcessoCol shifted later in the same row
    if (bestAcessoCol !== -1) {
      bestNomeCol = -1;
      bestNomePrio = 0;
      for (let c = 0; c < cells.length; c++) {
        if (c === bestAcessoCol) continue;
        const h = normalizeHeader(cells[c]);
        const nPrio = NOME_PRIORITY[h] ?? 0;
        if (nPrio > bestNomePrio) {
          bestNomePrio = nPrio;
          bestNomeCol = c;
        }
      }
    }

    if (bestAcessoCol !== -1 && bestNomeCol !== -1) {
      return {
        headerRowIdx: r,
        acessoCol: bestAcessoCol,
        nomeCol: bestNomeCol,
        score: bestAcessoPrio + bestNomePrio,
      };
    }
  }
  return null;
}

function extractRowsAndHeader(
  buffer: ArrayBuffer,
  filename: string,
): { rows: unknown[][]; header: HeaderMatch | null } {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const text = decodeCsvBuffer(buffer);
    const semiRows = parseCsvWithDelimiter(text, ';');
    const commaRows = parseCsvWithDelimiter(text, ',');
    const semiHeader = findHeader(semiRows);
    const commaHeader = findHeader(commaRows);

    if (semiHeader && (!commaHeader || semiHeader.score >= commaHeader.score)) {
      return { rows: semiRows, header: semiHeader };
    }
    if (commaHeader) {
      return { rows: commaRows, header: commaHeader };
    }
    return { rows: commaRows, header: null };
  }

  const wb = XLSX.read(buffer, { type: 'array' });
  const firstName = wb.SheetNames[0];
  if (!firstName) return { rows: [], header: null };
  const sheet = wb.Sheets[firstName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  return { rows, header: findHeader(rows) };
}

export function parsePlanilhaBancosProsoft(
  buffer: ArrayBuffer,
  filename: string,
): BancoProsoftParseResult {
  const { rows, header } = extractRowsAndHeader(buffer, filename);

  if (!header) {
    throw new Error(
      'Cabeçalho não reconhecido. A planilha do Prosoft deve conter as colunas "Acesso" e "Nome da conta".',
    );
  }

  const { headerRowIdx, acessoCol, nomeCol } = header;
  const map = new Map<string, BancoProsoftRow>();
  const erros: BancoProsoftParseError[] = [];
  let totalLinhasLidas = 0;
  let duplicadosNoArquivo = 0;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const cells = rows[r] ?? [];
    const allEmpty = cells.every((c) => String(c ?? '').trim() === '');
    if (allEmpty) continue;

    totalLinhasLidas++;
    const acesso = String(cells[acessoCol] ?? '').trim();
    const nomeConta = String(cells[nomeCol] ?? '')
      .trim()
      .replace(/\s+/g, ' ');

    if (!acesso || !nomeConta) {
      erros.push({
        linha: r + 1,
        motivo: !acesso
          ? 'Código "Acesso" ausente.'
          : 'Coluna "Nome da conta" ausente.',
      });
      continue;
    }

    if (map.has(acesso)) {
      duplicadosNoArquivo++;
      map.get(acesso)!.nomeConta = nomeConta;
    } else {
      map.set(acesso, { acesso, nomeConta });
    }
  }

  return {
    registros: [...map.values()],
    erros,
    totalLinhasLidas,
    duplicadosNoArquivo,
  };
}
