import { describe, it, expect, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import { db } from '../src/db/database';
import { criarEmpresa } from '../src/services/empresasService';
import { salvarTerceiroManual } from '../src/services/terceirosService';
import { criarTituloComParcelas } from '../src/services/titulosService';
import { registrarBaixa } from '../src/services/baixasService';
import {
  parseDevolucoesWorkbook,
  validarGruposDevolucoes,
  buildModeloDevolucoesWorkbook,
  buildRelatorioWorkbook,
} from '../src/workers/excelCore';
import { gerarRelatorio } from '../src/services/relatoriosService';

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
    expect(r1.linhas).toHaveLength(1);
    expect(r1.totalCentavos).toBe(200000);

    const r1Cons = await gerarRelatorio('R1_A_PAGAR', { empresaId: desingId, consolidado: true });
    expect(r1Cons.linhas).toHaveLength(2);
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
    expect(r5.linhas.length).toBe(2);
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
    const outWb = XLSX.read(xlsxBuf, { type: 'array' });
    const outSheet = outWb.Sheets[r1.tituloAba];
    const valorCell = outSheet['H2'];
    expect(typeof valorCell.v).toBe('number');
    expect(valorCell.v).toBe(2000);
  });
});

