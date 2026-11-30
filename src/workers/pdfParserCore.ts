export interface PdfTextItemCoord {
  str: string;
  x: number;
  topY: number;
}

export interface ParsedTerceiroRow {
  codigo: string;
  documentoOriginal: string;
  razaoSocial: string;
  telefone?: string;
}

export function parsePdfPageItems(items: PdfTextItemCoord[]): {
  rows: ParsedTerceiroRow[];
  semNome: number;
} {
  const byLine = new Map<number, Array<{ x: number; str: string }>>();

  for (const item of items) {
    const text = item.str.trim();
    if (!text) continue;
    if (item.topY < 60 || item.topY > 815) continue;
    const bucketY = Math.round(item.topY / 4) * 4;
    let bucket = byLine.get(bucketY);
    if (!bucket) {
      bucket = [];
      byLine.set(bucketY, bucket);
    }
    bucket.push({ x: item.x, str: text });
  }

  const sortedY = [...byLine.keys()].sort((a, b) => a - b);
  const rows: ParsedTerceiroRow[] = [];
  let semNome = 0;

  for (const y of sortedY) {
    const cols = byLine.get(y)!.sort((a, b) => a.x - b.x);
    let codigo = '';
    let doc = '';
    const nomeParts: string[] = [];
    const telParts: string[] = [];

    for (const col of cols) {
      if (col.x < 80) {
        codigo = codigo ? `${codigo} ${col.str}` : col.str;
      } else if (col.x < 180) {
        doc = doc ? `${doc} ${col.str}` : col.str;
      } else if (col.x < 440) {
        nomeParts.push(col.str);
      } else {
        telParts.push(col.str);
      }
    }

    const cleanCode = codigo.trim();
    if (!cleanCode || cleanCode === 'Código') continue;

    const razaoSocial = nomeParts.join(' ').trim();
    if (!razaoSocial) semNome++;

    rows.push({
      codigo: cleanCode,
      documentoOriginal: doc.trim(),
      razaoSocial,
      telefone: telParts.length > 0 ? telParts.join(' ').trim() : undefined,
    });
  }

  return { rows, semNome };
}

