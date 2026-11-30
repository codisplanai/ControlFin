import { describe, it, expect } from 'vitest';
import {
  parseMoneyToCents,
  formatCentsToBRL,
  splitCentsEvenly,
  sumCents,
} from '../src/utils/money';
import { parseDateToISO, formatDateBR, todayISO } from '../src/utils/dates';
import {
  extractSearchTokens,
  onlyDigits,
  normalizeText,
} from '../src/utils/normalize';

describe('money utilities', () => {
  it('parses BR and numeric values without float drift', () => {
    expect(parseMoneyToCents('R$ 2.500,00')).toBe(250000);
    expect(parseMoneyToCents('19,99')).toBe(1999);
    expect(parseMoneyToCents(19.99)).toBe(1999);
    expect(parseMoneyToCents('9000')).toBe(900000);
    expect(parseMoneyToCents('1250.5')).toBe(125050);
  });

  it('rejects malformed dot decimals and sign-only inputs', () => {
    expect(() => parseMoneyToCents('1.2345')).toThrow();
    expect(() => parseMoneyToCents('-')).toThrow();
    expect(() => parseMoneyToCents(',')).toThrow();
    expect(() => parseMoneyToCents('.')).toThrow();
    expect(() => parseMoneyToCents(1.234)).toThrow();
    expect(parseMoneyToCents('1.000')).toBe(100000);
  });

  it('splits uneven totals evenly with remainder on last installment', () => {
    const parts = splitCentsEvenly(10000, 3);
    expect(parts).toEqual([3333, 3333, 3334]);
    expect(sumCents(parts)).toBe(10000);
  });

  it('formats BRL currency', () => {
    expect(formatCentsToBRL(123456)).toBe('R$\u00a01.234,56');
  });
});

describe('date and normalize utilities', () => {
  it('parses DD/MM/AAAA, ISO and Excel serial dates', () => {
    expect(parseDateToISO('10/12/2026')).toBe('2026-12-10');
    expect(parseDateToISO('2026-12-10')).toBe('2026-12-10');
    expect(parseDateToISO(46366)).toBe('2026-12-10');
    expect(formatDateBR('2026-12-10')).toBe('10/12/2026');
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('extracts search tokens excluding stopwords and normalizes digits', () => {
    expect(onlyDigits('17.755.498/0001-03')).toBe('17755498000103');
    expect(normalizeText('Calçados São João')).toBe('CALCADOS SAO JOAO');
    expect(extractSearchTokens('ZAFER LOGISTICA E TRANSPORTE LTDA')).toEqual([
      'ZAFER',
      'LOGISTICA',
      'TRANSPORTE',
    ]);
  });
});

