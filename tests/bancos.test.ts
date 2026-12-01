import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parsePlanilhaBancosProsoft } from '../src/utils/bancosProsoftParser';

describe('bancosProsoftParser', () => {
  it('parses Prosoft UTF-8 CSV with BOM, duplicate names across distinct Acesso codes and duplicate Acesso dedup', () => {
    const csv = [
      '\uFEFFAcesso,Nome da conta',
      '11040,BTG Pactual',
      '12421,Banco Asaás',
      '11053,Banco Bradesco S/A',
      '11043,Banco Bradesco S/A',
      '11040,"BTG Pactual, Conta Principal"',
      ',Sem acesso',
      '19999,',
    ].join('\r\n');
    const buf = new TextEncoder().encode(csv).buffer;
    const res = parsePlanilhaBancosProsoft(buf, 'bancos.csv');

    expect(res.registros).toEqual([
      { acesso: '11040', nomeConta: 'BTG Pactual, Conta Principal' },
      { acesso: '12421', nomeConta: 'Banco Asaás' },
      { acesso: '11053', nomeConta: 'Banco Bradesco S/A' },
      { acesso: '11043', nomeConta: 'Banco Bradesco S/A' },
    ]);
    expect(res.duplicadosNoArquivo).toBe(1);
    expect(res.erros).toHaveLength(2);
    expect(res.erros[0].linha).toBe(7);
    expect(res.erros[1].linha).toBe(8);
  });

  it('decodes Windows-1252 semicolon CSV preserving accents and parses XLSX', () => {
    const raw =
      'Acesso;Nome da conta\r\n11836;Banco Ita\u00fa S/A\r\n11888;Tribanco - Cau\u00e7\u00e3o\r\n';
    const bytes = new Uint8Array([...raw].map((c) => c.charCodeAt(0)));
    const csvRes = parsePlanilhaBancosProsoft(bytes.buffer, 'prosoft.csv');
    expect(csvRes.registros).toEqual([
      { acesso: '11836', nomeConta: 'Banco Itaú S/A' },
      { acesso: '11888', nomeConta: 'Tribanco - Caução' },
    ]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Relatório Prosoft - Plano de Contas'],
      ['Acesso', 'Nome da conta'],
      [11040, 'BTG Pactual'],
      ['12437', 'Nubank'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Bancos');
    const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const xlsxRes = parsePlanilhaBancosProsoft(xlsxBuf, 'bancos.xlsx');
    expect(xlsxRes.registros).toEqual([
      { acesso: '11040', nomeConta: 'BTG Pactual' },
      { acesso: '12437', nomeConta: 'Nubank' },
    ]);
  });

  it('throws clear error when required Prosoft headers are missing', () => {
    const buf = new TextEncoder().encode('ColunaA,ColunaB\n1,Teste\n').buffer;
    expect(() => parsePlanilhaBancosProsoft(buf, 'invalido.csv')).toThrow(
      /Acesso.*Nome da conta/i,
    );
  });
});
