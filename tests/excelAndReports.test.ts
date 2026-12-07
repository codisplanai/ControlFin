import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import { db } from '../src/db/database';
import { criarEmpresa } from '../src/services/empresasService';
import { salvarTerceiroManual } from '../src/services/terceirosService';
import { salvarBancoManual } from '../src/services/bancosService';
import { criarTituloComParcelas } from '../src/services/titulosService';
import { registrarBaixa } from '../src/services/baixasService';
import {
  parseDevolucoesWorkbook,
  validarGruposDevolucoes,
  buildModeloDevolucoesWorkbook,
  buildRelatorioWorkbook,
} from '../src/workers/excelCore';
import {
  gerarRelatorio,
  buildR3ProsoftExport,
  buildRelatorioFilename,
} from '../src/services/relatoriosService';
import { gerarRelatorioPdfBuffer } from '../src/utils/reportPdf';

describe('excelCore and relatoriosService', () => {
  let desingId: string;
  let mercadaoId: string;

  beforeEach(async () => {
    await db.delete();
    await db.open();
    desingId = (await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' })).id;
    mercadaoId = (await criarEmpresa({ codigo: '002', razaoSocial: 'MERCADÃO' })).id;
    await salvarTerceiroManual({
      codigo: '001234',
      razaoSocial: 'FORNECEDOR EXCEL LTDA',
      documentoOriginal: '00.000.000/0001-00',
    });
  });

  it('parses multi-installment .xlsx devolutions, detects sum errors, missing supplier and duplicates', async () => {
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
      ['001234', '00.000.000/0001-00', '10/11/2026', '1254', '2500,00', '001/002', '10/12/2026', '1250,00'],
      ['001234', '00.000.000/0001-00', '10/11/2026', '1254', '2500,00', '002/002', '10/01/2027', '1250,00'],
      ['001234', '00.000.000/0001-00', '10/11/2026', '9999', '1000,00', '001/001', '10/12/2026', '900,00'],
      ['998877', '99.888.777/0001-66', '10/11/2026', '7777', '500,00', '001/001', '10/12/2026', '500,00'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Devolucoes');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const rows = parseDevolucoesWorkbook(buf);
    expect(rows).toHaveLength(4);

    const preview1 = await validarGruposDevolucoes(rows, desingId);
    const nf1254 = preview1.find((g) => g.numeroNf === '1254')!;
    const nf9999 = preview1.find((g) => g.numeroNf === '9999')!;
    const nf7777 = preview1.find((g) => g.numeroNf === '7777')!;

    expect(nf1254.status).toBe('OK');
    expect(nf1254.parcelas).toHaveLength(2);
    expect(nf9999.status).toBe('ERRO');
    expect(nf7777.status).toBe('FORNECEDOR_NAO_CADASTRADO');

    // Import NF 1254, then re-validate -> must flag DUPLICADA
    await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'RECEBER',
      terceiroCodigo: nf1254.terceiroCodigo!,
      dataEmissao: nf1254.dataEmissao!,
      numeroNf: nf1254.numeroNf,
      valorTotalCentavos: nf1254.valorTotalCentavos,
      parcelas: nf1254.parcelas.map((p) => ({
        numeroFatura: p.numeroFatura,
        vencimento: p.vencimento!,
        valorCentavos: p.valorCentavos,
      })),
      origem: 'EXCEL',
    });

    const preview2 = await validarGruposDevolucoes(rows, desingId);
    expect(preview2.find((g) => g.numeroNf === '1254')!.status).toBe('DUPLICADA');

    // Template workbook has expected headers
    const tplBuf = buildModeloDevolucoesWorkbook();
    const tplWb = XLSX.read(tplBuf, { type: 'array' });
    expect(tplWb.SheetNames).toContain('Modelo Devolucoes');
  });

  it('generates all 6 isolated and consolidated reports and exports numeric .xlsx', async () => {
    const tPagar = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-01',
      numeroNf: '100',
      valorTotalCentavos: 300000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-11-15', valorCentavos: 300000 }],
    });
    await registrarBaixa({
      parcelaId: tPagar.parcelas[0].id,
      dataOperacao: '2026-11-16',
      valorCentavos: 100000,
    });

    const tReceber = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'RECEBER',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-05',
      numeroNf: '200',
      valorTotalCentavos: 450000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-12-20', valorCentavos: 450000 }],
    });
    await registrarBaixa({
      parcelaId: tReceber.parcelas[0].id,
      dataOperacao: '2026-11-20',
      valorCentavos: 150000,
    });

    await criarTituloComParcelas({
      empresaId: mercadaoId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-02',
      numeroNf: '300',
      valorTotalCentavos: 700000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-12-30', valorCentavos: 700000 }],
    });

    const r1 = await gerarRelatorio('R1_A_PAGAR', { empresaId: desingId, consolidado: false });
    expect(r1.linhas.filter((l) => !l.isSubtotal)).toHaveLength(1);
    expect(r1.totalCentavos).toBe(200000);

    const r1Cons = await gerarRelatorio('R1_A_PAGAR', { empresaId: desingId, consolidado: true });
    expect(r1Cons.linhas.filter((l) => !l.isSubtotal)).toHaveLength(2);
    expect(r1Cons.totalCentavos).toBe(900000);

    const r2 = await gerarRelatorio('R2_A_RECEBER', { empresaId: desingId });
    expect(r2.totalCentavos).toBe(300000);

    const r3 = await gerarRelatorio('R3_PAGAS', { empresaId: desingId });
    expect(r3.totalCentavos).toBe(100000);

    const r4 = await gerarRelatorio('R4_RECEBIDAS', { empresaId: desingId });
    expect(r4.totalCentavos).toBe(150000);

    const r5 = await gerarRelatorio('R5_POSICAO_FORNECEDOR', {
      empresaId: desingId,
      terceiroCodigo: '001234',
    });
    expect(r5.linhas.filter((l) => !l.isSubtotal).length).toBe(2);
    expect(r5.linhas.filter((l) => l.isSubtotal).length).toBe(1);
    // R5 linhaTotal columns: 7=Valor Original (7500), 8=Baixado (2500), 9=Saldo Total (5000)
    expect(r5.linhaTotal[7]).toBe(7500);
    expect(r5.linhaTotal[8]).toBe(2500);
    expect(r5.linhaTotal[9]).toBe(5000);

    const r6 = await gerarRelatorio('R6_VENCIMENTOS', { empresaId: desingId });
    expect(r6.linhas.map((l) => l.celulas[4])).toEqual(['15/11/2026', '20/12/2026']);

    const xlsxBuf = buildRelatorioWorkbook(
      r1.tituloAba,
      r1.colunas,
      r1.linhas.map((l) => l.celulas),
      r1.linhaTotal,
    );
    const outWb = XLSX.read(xlsxBuf, { type: 'array', cellNF: true });
    const outSheet = outWb.Sheets[r1.tituloAba];
    const valorCell = outSheet['H2'];
    expect(typeof valorCell.v).toBe('number');
    expect(valorCell.v).toBe(2000);
  });

  it('parses Prosoft 76-col ERP spreadsheet with header on row 4, extra cols and missing installment cols', async () => {
    await salvarTerceiroManual({
      codigo: '009948',
      razaoSocial: 'AGRO COMERCIAL SHIMIZU 3K LTDA',
      documentoOriginal: '00.994.870/0002-04',
    });

    const header = [
      'Número Nota', 'Dt.Escritur.', 'Série', 'SubSér', 'CFOP', 'Terceiro', 'UF', 'Espécie',
      'Desdob', 'Valor Contábil', 'Base ICMS', 'Valor ICMS', 'Cancel', 'Chave', 'Razão Social',
      'Data Emissão', 'Valor Total DFe',
    ];
    const aoa = [
      ['Consulta de Notas Fiscais de Saída'],
      ['Empresa: 0093 - MERCADAO DE CARNES CARMO LTDA'],
      [''],
      header,
      ['0000026699   ', '01/10/2026', '006', '', '5202', '00.994.870/0002-04', 'BA', 'NF-E', '0', 16.5, 16.5, 3.38, 'NÃO', '292610', 'AGRO COMERCIAL SHIMIZU 3K LTDA', '01/10/2026', 0],
      ['0000026700   ', '02/10/2026', '006', '', '5202', '00.994.870/0002-04', 'BA', 'NF-E', '0', 99.9, 0, 0, 'SIM', '292611', 'AGRO COMERCIAL SHIMIZU 3K LTDA', '02/10/2026', 0],
      ['0000026713   ', '05/10/2026', '006', '', '5202', '14.273.817/0010-39', 'BA', 'NF-E', '0', 504, 296.47, 80.05, 'NÃO', '292612', 'CABRAL & SOUSA LTDA   ', '04/10/2026', 0],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Notas');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const rows = parseDevolucoesWorkbook(buf);
    expect(rows).toHaveLength(3);

    const preview = await validarGruposDevolucoes(rows, desingId);
    const okRow = preview.find((g) => g.numeroNf === '0000026699')!;
    const cancelRow = preview.find((g) => g.numeroNf === '0000026700')!;
    const missingRow = preview.find((g) => g.numeroNf === '0000026713')!;

    expect(okRow.status).toBe('OK');
    expect(okRow.terceiroCodigo).toBe('009948');
    expect(okRow.dataEmissao).toBe('2026-10-01');
    expect(okRow.valorTotalCentavos).toBe(1650);
    expect(okRow.parcelas).toEqual([
      expect.objectContaining({
        numeroFatura: '001/001',
        vencimento: '2026-10-01',
        valorCentavos: 1650,
      }),
    ]);

    expect(cancelRow.status).toBe('ERRO');
    expect(missingRow.status).toBe('FORNECEDOR_NAO_CADASTRADO');
    expect(missingRow.dataEmissao).toBe('2026-10-05'); // Dt.Escritur. prioritized over Data Emissão
    expect(missingRow.razaoSocialInformada).toBe('CABRAL & SOUSA LTDA');
  });

  it('computes per-supplier subtotals, grand total, 2-sheet xlsx and valid fiscal PDF', async () => {
    await salvarTerceiroManual({
      codigo: '005678',
      razaoSocial: 'BRAVO CAMINHOES LTDA',
      documentoOriginal: '00.251.951/0002-14',
    });

    await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-10-20',
      numeroNf: '101',
      valorTotalCentavos: 200000,
      parcelas: [
        { numeroFatura: '001/002', vencimento: '2026-11-20', valorCentavos: 100000 },
        { numeroFatura: '002/002', vencimento: '2026-12-20', valorCentavos: 100000 },
      ],
    });
    await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '005678',
      dataEmissao: '2026-10-28',
      numeroNf: '182019',
      valorTotalCentavos: 337000,
      parcelas: [
        { numeroFatura: '001/002', vencimento: '2026-11-26', valorCentavos: 168500 },
        { numeroFatura: '002/002', vencimento: '2026-12-26', valorCentavos: 168500 },
      ],
    });

    const r1 = await gerarRelatorio('R1_A_PAGAR', { empresaId: desingId });
    expect(r1.gruposFornecedores).toHaveLength(2);
    expect(r1.gruposFornecedores.map((g) => g.totalCentavos)).toEqual([200000, 337000]);
    expect(r1.totalCentavos).toBe(537000);
    expect(r1.linhas.filter((l) => l.isSubtotal)).toHaveLength(2);

    const xlsxBuf = buildRelatorioWorkbook(
      r1.tituloAba,
      r1.colunas,
      r1.linhas.map((l) => l.celulas),
      r1.linhaTotal,
      {
        headers: ['Código', 'CNPJ/CPF', 'Fornecedor', 'Qtd. Itens', 'Total (R$)'],
        rows: r1.gruposFornecedores.map((g) => [
          g.terceiroCodigo,
          g.terceiroDoc,
          g.terceiroNome,
          g.itens.length,
          g.totalCentavos / 100,
        ]),
        totalRow: ['TOTAL GERAL', '', '', 4, r1.totalCentavos / 100],
      },
    );
    const outWb = XLSX.read(xlsxBuf, { type: 'array', cellNF: true });
    expect(outWb.SheetNames).toContain('Resumo por Fornecedor');

    const pdfBuf = gerarRelatorioPdfBuffer(r1);
    const headerAscii = new TextDecoder('ascii').decode(new Uint8Array(pdfBuf).slice(0, 5));
    expect(headerAscii).toBe('%PDF-');
  });

  it('includes Banco column and codigoCtb in R3_PAGAS/R4_RECEBIDAS with consistent column counts', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    const t = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-01',
      numeroNf: '810',
      valorTotalCentavos: 300000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-12-01', valorCentavos: 300000 }],
    });

    await registrarBaixa({
      parcelaId: t.parcelas[0].id,
      dataOperacao: '2026-11-10',
      valorCentavos: 100000,
      bancoAcesso: '11040',
    });
    await registrarBaixa({
      parcelaId: t.parcelas[0].id,
      dataOperacao: '2026-11-12',
      valorCentavos: 50000,
    });

    const r3 = await gerarRelatorio('R3_PAGAS', { empresaId: desingId });
    const bancoIdx = r3.colunas.indexOf('Banco');
    expect(bancoIdx).toBeGreaterThan(-1);
    expect(r3.linhaTotal).toHaveLength(r3.colunas.length);
    for (const l of r3.linhas) {
      expect(l.celulas).toHaveLength(r3.colunas.length);
    }

    const detailRows = r3.linhas.filter((l) => !l.isSubtotal);
    expect(detailRows[0].celulas[bancoIdx]).toBe('11040 — BTG Pactual');
    expect(detailRows[1].celulas[bancoIdx]).toBe('');
    expect(r3.gruposFornecedores[0].itens.map((i) => i.codigoCtb)).toEqual(['11040', '']);
  });

  it('builds Prosoft R3 workbook with single Plan1 sheet, fixed debit 20100, Caixa 11002 fallback and no totals', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    const t = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-01',
      numeroNf: '182019',
      valorTotalCentavos: 300000,
      parcelas: [
        { numeroFatura: '001/002', vencimento: '2026-11-26', valorCentavos: 150000 },
        { numeroFatura: '002/002', vencimento: '2026-12-26', valorCentavos: 150000 },
      ],
    });

    await registrarBaixa({
      parcelaId: t.parcelas[0].id,
      dataOperacao: '2026-11-10',
      valorCentavos: 100000,
      bancoAcesso: '11040',
    });
    await registrarBaixa({
      parcelaId: t.parcelas[1].id,
      dataOperacao: '2026-11-12',
      valorCentavos: 50000,
    });

    const r3 = await gerarRelatorio('R3_PAGAS', { empresaId: desingId });
    const prosoft = buildR3ProsoftExport(r3.gruposFornecedores);
    const xlsxBuf = buildRelatorioWorkbook(prosoft.tituloAba, prosoft.headers, prosoft.rows);
    const outWb = XLSX.read(xlsxBuf, { type: 'array', cellNF: true });

    expect(outWb.SheetNames).toEqual(['Plan1']);
    const ws = outWb.Sheets['Plan1'];
    const aoa = XLSX.utils.sheet_to_json<Array<string | number>>(ws, { header: 1, defval: '' });

    expect(aoa).toEqual([
      [
        'Data',
        'Conta Debito (fixa)',
        'Terceiro (codigo de terceiro)',
        'Conta Credito (banco ou caixa)',
        'Historico (Pago dupl.n. "completa com numero da duplicata")',
        'Valor',
      ],
      ['10/11/2026', '20100', '001234', '11040', 'Pago dupl.n. 182019/1', 1000],
      ['12/11/2026', '20100', '001234', '11002', 'Pago dupl.n. 182019/2', 500],
    ]);

    expect(ws['B2'].t).toBe('s');
    expect(ws['C2'].t).toBe('s');
    expect(ws['D2'].t).toBe('s');
    expect(ws['D3'].t).toBe('s');
    expect(ws['F2'].t).toBe('n');
    expect(ws['F2'].z).toBe('#,##0.00');
  });

  it('formats report download filenames with company code, CONSOLIDADO fallback and sanitization', async () => {
    const r3 = await gerarRelatorio('R3_PAGAS', { empresaId: desingId });
    expect(r3.empresaCabecalho.codigo).toBe('001');
    expect(buildRelatorioFilename(r3, 'xlsx', '2026-12-07')).toBe('001 - r3_pagas-2026-12-07.xlsx');
    expect(buildRelatorioFilename(r3, 'pdf', '2026-12-07')).toBe('001 - r3_pagas-2026-12-07.pdf');

    const r3Cons = await gerarRelatorio('R3_PAGAS', { empresaId: desingId, consolidado: true });
    expect(r3Cons.empresaCabecalho.codigo).toBeUndefined();
    expect(buildRelatorioFilename(r3Cons, 'xlsx', '2026-12-07')).toBe(
      'CONSOLIDADO - r3_pagas-2026-12-07.xlsx',
    );

    expect(
      buildRelatorioFilename(
        { tipo: 'R1_A_PAGAR', empresaCabecalho: { codigo: '00/93:*', label: '' } },
        'pdf',
        '2026-12-07',
      ),
    ).toBe('00_93_ - r1_a_pagar-2026-12-07.pdf');
  });
});

