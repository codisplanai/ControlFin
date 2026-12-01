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

const ACESSO_ALIASES = new Set([
  'acesso',
  'codigo',
  'cod',
  'cod acesso',
  'codigo acesso',
  'conta acesso',
]);

const NOME_ALIASES = new Set([
  'nome da conta',
  'nome conta',
  'nome',
  'descricao',
  'banco',
  'conta',
]);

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

function countUnquoted(line: string, sep: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === sep) {
      count++;
    }
  }
  return count;
}

function parseCsvRows(text: string): string[][] {
  const firstNonEmpty =
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';
  const sep =
    countUnquoted(firstNonEmpty, ';') > countUnquoted(firstNonEmpty, ',')
      ? ';'
      : ',';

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
    } else if (ch === '"') {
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

function extractSheetRows(buffer: ArrayBuffer, filename: string): unknown[][] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    return parseCsvRows(decodeCsvBuffer(buffer));
  }
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstName = wb.SheetNames[0];
  if (!firstName) return [];
  const sheet = wb.Sheets[firstName];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
}

export function parsePlanilhaBancosProsoft(
  buffer: ArrayBuffer,
  filename: string,
): BancoProsoftParseResult {
  const rows = extractSheetRows(buffer, filename);

  let headerRowIdx = -1;
  let acessoCol = -1;
  let nomeCol = -1;

  const scanLimit = Math.min(rows.length, 10);
  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r] ?? [];
    let foundAcesso = -1;
    let foundNome = -1;
    for (let c = 0; c < cells.length; c++) {
      const h = normalizeHeader(cells[c]);
      if (foundAcesso === -1 && ACESSO_ALIASES.has(h)) foundAcesso = c;
      else if (foundNome === -1 && NOME_ALIASES.has(h)) foundNome = c;
    }
    if (foundAcesso !== -1 && foundNome !== -1) {
      headerRowIdx = r;
      acessoCol = foundAcesso;
      nomeCol = foundNome;
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error(
      'Cabeçalho não reconhecido. A planilha do Prosoft deve conter as colunas "Acesso" e "Nome da conta".',
    );
  }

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
