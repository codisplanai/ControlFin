const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Converte texto monetario (BR ou US) ou numero para centavos inteiros sem erro de ponto flutuante.
 */
export function parseMoneyToCents(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('Valor monetário numérico inválido.');
    }
    const asStr = String(input);
    if (!/[eE]/.test(asStr)) {
      const dotIdx = asStr.indexOf('.');
      if (dotIdx !== -1 && asStr.length - dotIdx - 1 > 2) {
        throw new Error(`Valor com mais de duas casas decimais: ${input}`);
      }
      return parseMoneyToCents(asStr);
    }
    return parseMoneyToCents(input.toFixed(2));
  }

  const raw = input.trim().replace(/R\$/gi, '').replace(/\s+/g, '');
  if (!raw) {
    throw new Error('Valor monetário vazio.');
  }

  const negative = raw.startsWith('-');
  const unsigned = raw.replace(/^[+-]/, '');
  if (!unsigned || !/\d/.test(unsigned)) {
    throw new Error(`Valor monetário inválido: ${input}`);
  }

  const hasComma = unsigned.includes(',');
  const hasDot = unsigned.includes('.');

  let intPart = '';
  let decPart = '';

  if (hasComma && hasDot) {
    if (unsigned.lastIndexOf(',') > unsigned.lastIndexOf('.')) {
      // BR: 1.234,56
      const parts = unsigned.split(',');
      if (parts.length !== 2 || !/^\d{1,3}(\.\d{3})*$/.test(parts[0])) {
        throw new Error(`Valor monetário inválido: ${input}`);
      }
      intPart = parts[0].replace(/\./g, '');
      decPart = parts[1];
    } else {
      // US: 1,234.56
      const parts = unsigned.split('.');
      if (parts.length !== 2 || !/^\d{1,3}(,\d{3})*$/.test(parts[0])) {
        throw new Error(`Valor monetário inválido: ${input}`);
      }
      intPart = parts[0].replace(/,/g, '');
      decPart = parts[1];
    }
  } else if (hasComma) {
    const parts = unsigned.split(',');
    if (parts.length !== 2 || (!parts[0] && !parts[1])) {
      throw new Error(`Valor monetário inválido: ${input}`);
    }
    [intPart, decPart] = parts;
  } else if (hasDot) {
    const parts = unsigned.split('.');
    if (parts.length === 2 && parts[1].length <= 2 && (parts[0] || parts[1])) {
      [intPart, decPart] = parts;
    } else if (/^\d{1,3}(\.\d{3})+$/.test(unsigned)) {
      intPart = unsigned.replace(/\./g, '');
      decPart = '00';
    } else {
      throw new Error(`Valor monetário inválido: ${input}`);
    }
  } else {
    intPart = unsigned;
    decPart = '00';
  }

  if (!/^\d+$/.test(intPart || '0') || !/^\d*$/.test(decPart)) {
    throw new Error(`Valor monetário inválido: ${input}`);
  }

  const decNormalized = (decPart + '00').slice(0, 2);
  if (decPart.length > 2 && Number(decPart.slice(2)) > 0) {
    throw new Error(`Valor com mais de duas casas decimais: ${input}`);
  }

  const cents = Number(intPart || '0') * 100 + Number(decNormalized);
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Valor monetário fora do limite seguro: ${input}`);
  }
  return negative ? -cents : cents;
}

export function formatCentsToBRL(cents: number): string {
  return BRL_FORMATTER.format(Math.round(cents) / 100);
}

export function formatCentsPlainBR(cents: number): string {
  return (Math.round(cents) / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    total += Math.trunc(v);
  }
  return total;
}

/**
 * Divide totalCentavos em N parcelas inteiras somando a diferenca residual na ultima parcela.
 */
export function splitCentsEvenly(totalCents: number, count: number): number[] {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    throw new Error('Total em centavos deve ser um inteiro positivo.');
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Quantidade de parcelas deve ser pelo menos 1.');
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const result = new Array<number>(count).fill(base);
  result[count - 1] += remainder;
  return result;
}
