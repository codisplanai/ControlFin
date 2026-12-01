import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import { db } from '../src/db/database';
import { parsePlanilhaBancosProsoft } from '../src/utils/bancosProsoftParser';
import {
  DuplicateBancoError,
  alternarAtivoBanco,
  buscarBancosIndexado,
  importarBancosProsoft,
  listarBancosPaginado,
  salvarBancoManual,
} from '../src/services/bancosService';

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

  it('handles semicolon CSV with title banner, header alias priority, and mid-field quotes', () => {
    const withBanner = [
      'Empresa: 001 - ACME, LTDA',
      'Acesso;Nome da conta',
      '11040;Conta 3" Especial',
      '12421;Banco Asaás',
    ].join('\r\n');
    const bannerRes = parsePlanilhaBancosProsoft(
      new TextEncoder().encode(withBanner).buffer,
      'prosoft-banner.csv',
    );
    expect(bannerRes.registros).toEqual([
      { acesso: '11040', nomeConta: 'Conta 3" Especial' },
      { acesso: '12421', nomeConta: 'Banco Asaás' },
    ]);

    const multiCol = [
      'Conta,Código,Acesso,Nome da conta',
      '1.1.01.02.0001,001,11040,BTG Pactual',
      '1.1.01.02.0002,002,11836,Banco Itaú S/A',
    ].join('\n');
    const prioRes = parsePlanilhaBancosProsoft(
      new TextEncoder().encode(multiCol).buffer,
      'plano-contas.csv',
    );
    expect(prioRes.registros).toEqual([
      { acesso: '11040', nomeConta: 'BTG Pactual' },
      { acesso: '11836', nomeConta: 'Banco Itaú S/A' },
    ]);
  });
});

describe('bancosService', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('imports Prosoft rows, updates existing names on reimport while preserving manual origin, notes, inactive flag and extra manual banks', async () => {
    await salvarBancoManual({
      acesso: '99001',
      nomeConta: 'Caixa Matriz',
      observacoes: 'Tesouraria',
    });
    const btg = await salvarBancoManual({
      acesso: '11040',
      nomeConta: 'BTG Antigo',
      observacoes: 'Conta principal',
    });
    await alternarAtivoBanco('11040');

    const res = await importarBancosProsoft(
      [
        { acesso: '11040', nomeConta: 'BTG Pactual' },
        { acesso: '12421', nomeConta: 'Banco Asaás' },
      ],
      'bancos-prosoft.csv',
      1,
    );

    expect(res).toEqual({ novos: 1, atualizados: 1, totalProcessados: 2 });

    const b11040 = await db.bancos.get('11040');
    expect(b11040?.nomeConta).toBe('BTG Pactual');
    expect(b11040?.ativo).toBe(0);
    expect(b11040?.observacoes).toBe('Conta principal');
    expect(b11040?.origem).toBe('MANUAL');
    expect(b11040?.criadoEm).toBe(btg.criadoEm);

    const b12421 = await db.bancos.get('12421');
    expect(b12421?.ativo).toBe(1);
    expect(b12421?.origem).toBe('PROSOFT');

    expect((await db.bancos.get('99001'))?.nomeConta).toBe('Caixa Matriz');

    const meta = await db.meta.get('bancosImportInfo');
    expect(meta?.valor).toMatchObject({
      arquivo: 'bancos-prosoft.csv',
      importados: 2,
      novos: 1,
      atualizados: 1,
      totalErros: 1,
    });
  });

  it('rejects duplicate acesso on manual create with DuplicateBancoError and allows edit mode', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });

    await expect(
      salvarBancoManual({ acesso: '11040', nomeConta: 'Outro Banco' }),
    ).rejects.toBeInstanceOf(DuplicateBancoError);

    try {
      await salvarBancoManual({ acesso: '11040', nomeConta: 'Outro Banco' });
    } catch (err) {
      expect(err).toBeInstanceOf(DuplicateBancoError);
      expect((err as DuplicateBancoError).existing.acesso).toBe('11040');
    }

    const updated = await salvarBancoManual({
      acesso: '11040',
      nomeConta: 'BTG Pactual Empresas',
      modoEdicao: true,
    });
    expect(updated.nomeConta).toBe('BTG Pactual Empresas');
  });

  it('searches indexed by acesso prefix and accent-insensitive name respecting apenasAtivos', async () => {
    await salvarBancoManual({ acesso: '11836', nomeConta: 'Banco Itaú S/A' });
    await salvarBancoManual({ acesso: '11048', nomeConta: 'Banco Itau' });
    await alternarAtivoBanco('11048');

    const ativos = await buscarBancosIndexado('itau', 10, true);
    expect(ativos.map((b) => b.acesso)).toEqual(['11836']);

    const todosPrefixo = await buscarBancosIndexado('110', 10, false);
    expect(todosPrefixo.map((b) => b.acesso)).toEqual(['11048']);

    const pagAtivos = await listarBancosPaginado(1, 10, '', false);
    expect(pagAtivos.total).toBe(1);
    const pagTodos = await listarBancosPaginado(1, 10, '', true);
    expect(pagTodos.total).toBe(2);
  });

  it('finds banks by 2-char tokens, stopwords, 5th+ word, punctuation and across >100 Banco rows', async () => {
    const bulk = Array.from({ length: 110 }, (_, idx) => ({
      acesso: String(20000 + idx),
      nomeConta: `Banco Generico ${idx + 1}`,
    }));
    bulk.push(
      { acesso: '12641', nomeConta: 'Banco do Brasil-CDL' },
      { acesso: '12444', nomeConta: 'Banco XP Investimentos' },
      { acesso: '12644', nomeConta: 'Banco C6' },
      { acesso: '11888', nomeConta: 'Banco Bradesco S/A - Ag 1234 - Conta Caução' },
      { acesso: '11836', nomeConta: 'Banco Itaú S/A' },
    );
    await importarBancosProsoft(bulk, 'prosoft.csv');

    expect((await buscarBancosIndexado('do brasil', 10, true)).map((b) => b.acesso)).toContain('12641');
    expect((await buscarBancosIndexado('xp', 10, true)).map((b) => b.acesso)).toContain('12444');
    expect((await buscarBancosIndexado('c6', 10, true)).map((b) => b.acesso)).toContain('12644');
    expect((await buscarBancosIndexado('caucao', 10, true)).map((b) => b.acesso)).toContain('11888');
    expect((await buscarBancosIndexado('banco-itau', 10, true)).map((b) => b.acesso)).toContain('11836');
    expect((await buscarBancosIndexado('banco caucao', 10, true)).map((b) => b.acesso)).toContain('11888');
  });
});
