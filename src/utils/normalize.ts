const STOPWORDS = new Set([
  'LTDA',
  'EIRELI',
  'EPP',
  'CIA',
  'COM',
  'IND',
  'SERV',
  'DOS',
  'DAS',
  'COMERCIO',
  'SERVICOS',
  'TERCEIRO',
  'IMPORTADO',
  'PELO',
  'SINTEGRA',
]);

export function onlyDigits(input: string): string {
  return String(input || '').replace(/\D+/g, '');
}

export function normalizeText(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSearchTokens(nome: string): string[] {
  const normalized = normalizeText(nome);
  if (!normalized) return [];
  const words = normalized.split(/[^A-Z0-9]+/);
  const unique: string[] = [];
  for (const word of words) {
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    if (!unique.includes(word)) {
      unique.push(word);
      if (unique.length >= 4) break;
    }
  }
  return unique;
}

