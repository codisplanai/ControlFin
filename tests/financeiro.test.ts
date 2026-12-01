import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/database';
import { criarEmpresa } from '../src/services/empresasService';
import { salvarTerceiroManual } from '../src/services/terceirosService';
import { alternarAtivoBanco, salvarBancoManual } from '../src/services/bancosService';
import {
  criarTituloComParcelas,
  atualizarTituloComParcelas,
  cancelarTitulo,
  excluirTituloSemBaixas,
  listarParcelasFiltradas,
} from '../src/services/titulosService';
import {
  registrarBaixa,
  estornarBaixa,
  listarHistoricoParcela,
} from '../src/services/baixasService';

describe('titulosService e baixasService', () => {
  let desingId: string;
  let mercadaoId: string;

  beforeEach(async () => {
    await db.delete();
    await db.open();
    desingId = (await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' })).id;
    mercadaoId = (await criarEmpresa({ codigo: '002', razaoSocial: 'MERCADÃO' })).id;
    await salvarTerceiroManual({
      codigo: '001234',
      razaoSocial: 'FORNECEDOR ALPHA LTDA',
      documentoOriginal: '11.222.333/0001-44',
    });
  });

  it('validates 3-installment sum strictly and isolates DESING vs MERCADÃO', async () => {
    // Reject sum mismatch by 1 cent
    await expect(
      criarTituloComParcelas({
        empresaId: desingId,
        tipo: 'PAGAR',
        terceiroCodigo: '001234',
        dataEmissao: '2026-11-10',
        numeroNf: '1254',
        valorTotalCentavos: 900000,
        parcelas: [
          { numeroFatura: '001/003', vencimento: '2026-12-10', valorCentavos: 300000 },
          { numeroFatura: '002/003', vencimento: '2027-01-10', valorCentavos: 300000 },
          { numeroFatura: '003/003', vencimento: '2027-02-10', valorCentavos: 299999 },
        ],
      }),
    ).rejects.toThrow(/soma das parcelas/i);

    // Valid 3-installment NF in DESING
    const desingTitulo = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '1254',
      valorTotalCentavos: 900000,
      parcelas: [
        { numeroFatura: '001/003', vencimento: '2026-12-10', valorCentavos: 300000 },
        { numeroFatura: '002/003', vencimento: '2027-01-10', valorCentavos: 300000 },
        { numeroFatura: '003/003', vencimento: '2027-02-10', valorCentavos: 300000 },
      ],
    });
    expect(desingTitulo.parcelas).toHaveLength(3);

    // MERCADÃO does not see DESING's title
    const mercadaoBefore = await listarParcelasFiltradas({
      empresaId: mercadaoId,
      tipo: 'PAGAR',
    });
    expect(mercadaoBefore.total).toBe(0);

    // Same supplier + same NF 1254 allowed in MERCADÃO without conflict
    const mercadaoTitulo = await criarTituloComParcelas({
      empresaId: mercadaoId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '1254',
      valorTotalCentavos: 500000,
      parcelas: [
        { numeroFatura: '001/001', vencimento: '2026-12-10', valorCentavos: 500000 },
      ],
    });
    expect(mercadaoTitulo.titulo.empresaId).toBe(mercadaoId);
    expect(
      (await listarParcelasFiltradas({ empresaId: mercadaoId, tipo: 'PAGAR' })).total,
    ).toBe(1);
    expect(
      (await listarParcelasFiltradas({ empresaId: desingId, tipo: 'PAGAR' })).total,
    ).toBe(3);
  });

  it('handles partial payments, overpayment blocking/ajuste, settlement, reversal and edit/delete lock', async () => {
    const { titulo, parcelas } = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '5000',
      valorTotalCentavos: 500000,
      parcelas: [
        { numeroFatura: '001/001', vencimento: '2026-12-10', valorCentavos: 500000 },
      ],
    });
    let parcelaId = parcelas[0].id;

    // Editable before any baixa
    const edited = await atualizarTituloComParcelas(titulo.id, {
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '5000',
      valorTotalCentavos: 500000,
      parcelas: [
        { numeroFatura: '001/001', vencimento: '2026-12-15', valorCentavos: 500000 },
      ],
    });
    parcelaId = edited.parcelas[0].id;

    // Cross-company update must be rejected
    await expect(
      atualizarTituloComParcelas(titulo.id, {
        empresaId: mercadaoId,
        tipo: 'PAGAR',
        terceiroCodigo: '001234',
        dataEmissao: '2026-11-10',
        numeroNf: '5000',
        valorTotalCentavos: 500000,
        parcelas: [
          { numeroFatura: '001/001', vencimento: '2026-12-15', valorCentavos: 500000 },
        ],
      }),
    ).rejects.toThrow(/empresa/i);

    // Partial payment R$ 2.000,00
    const pAfter1 = await registrarBaixa({
      parcelaId,
      dataOperacao: '2026-11-20',
      valorCentavos: 200000,
      observacao: 'Pagto parcial 1',
    });
    expect(pAfter1.valorBaixadoCentavos).toBe(200000);
    expect(pAfter1.saldoCentavos).toBe(300000);
    expect(pAfter1.status).toBe('PARCIAL');

    // Overpayment without AJUSTE must fail
    await expect(
      registrarBaixa({
        parcelaId,
        dataOperacao: '2026-11-21',
        valorCentavos: 300001,
      }),
    ).rejects.toThrow(/saldo/i);

    // AJUSTE without observacao must fail
    await expect(
      registrarBaixa({
        parcelaId,
        dataOperacao: '2026-11-21',
        valorCentavos: 300001,
        tipoOperacao: 'AJUSTE',
      }),
    ).rejects.toThrow(/observa/i);

    // Edit and physical delete blocked once baixa exists
    await expect(
      atualizarTituloComParcelas(titulo.id, {
        empresaId: desingId,
        tipo: 'PAGAR',
        terceiroCodigo: '001234',
        dataEmissao: '2026-11-10',
        numeroNf: '5000',
        valorTotalCentavos: 500000,
        parcelas: [
          { numeroFatura: '001/001', vencimento: '2026-12-20', valorCentavos: 500000 },
        ],
      }),
    ).rejects.toThrow(/baixa/i);
    await expect(excluirTituloSemBaixas(titulo.id)).rejects.toThrow(/baixa/i);

    // Pay remaining R$ 3.000,00 -> QUITADA
    const pQuitada = await registrarBaixa({
      parcelaId,
      dataOperacao: '2026-11-25',
      valorCentavos: 300000,
    });
    expect(pQuitada.saldoCentavos).toBe(0);
    expect(pQuitada.status).toBe('QUITADA');

    // Reverse first R$ 2.000,00 -> saldo returns to R$ 2.000,00, status PARCIAL, 3 history rows
    const histBefore = await listarHistoricoParcela(parcelaId);
    const firstBaixa = histBefore.find((b) => b.valorCentavos === 200000)!;
    const pEstornada = await estornarBaixa(
      firstBaixa.id,
      '2026-11-26',
      'Lançamento incorreto',
    );
    expect(pEstornada.valorBaixadoCentavos).toBe(300000);
    expect(pEstornada.saldoCentavos).toBe(200000);
    expect(pEstornada.status).toBe('PARCIAL');

    const histAfter = await listarHistoricoParcela(parcelaId);
    expect(histAfter).toHaveLength(3);
    expect(histAfter.some((b) => b.tipoOperacao === 'ESTORNO')).toBe(true);

    // Cancel after reversing remaining active baixa
    const activeBaixa = histAfter.find(
      (b) => b.tipoOperacao === 'BAIXA' && b.estornada === 0,
    )!;
    await estornarBaixa(activeBaixa.id, '2026-11-26', 'Estorno total');
    await cancelarTitulo(titulo.id, 'Nota cancelada pelo fornecedor');
    expect((await db.titulos.get(titulo.id))?.status).toBe('CANCELADO');
    expect((await db.parcelas.get(parcelaId))?.status).toBe('CANCELADA');
  });

  it('links optional banco snapshot on baixa, rejects unknown banco and preserves snapshot on estorno even after banco is inactivated', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    const { parcelas } = await criarTituloComParcelas({
      empresaId: desingId,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '7777',
      valorTotalCentavos: 400000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-12-10', valorCentavos: 400000 }],
    });
    const parcelaId = parcelas[0].id;

    await expect(
      registrarBaixa({
        parcelaId,
        dataOperacao: '2026-11-15',
        valorCentavos: 100000,
        bancoAcesso: '99999',
      }),
    ).rejects.toThrow(/banco.*não encontrado/i);

    await registrarBaixa({
      parcelaId,
      dataOperacao: '2026-11-15',
      valorCentavos: 150000,
      bancoAcesso: '11040',
    });

    const hist1 = await listarHistoricoParcela(parcelaId);
    expect(hist1).toHaveLength(1);
    expect(hist1[0].bancoAcesso).toBe('11040');
    expect(hist1[0].bancoNomeSnapshot).toBe('BTG Pactual');

    await alternarAtivoBanco('11040');
    await estornarBaixa(hist1[0].id, '2026-11-16', 'Banco incorreto');

    await registrarBaixa({
      parcelaId,
      dataOperacao: '2026-11-17',
      valorCentavos: 100000,
    });

    const hist2 = await listarHistoricoParcela(parcelaId);
    const estorno = hist2.find((b) => b.tipoOperacao === 'ESTORNO')!;
    const semBanco = hist2.find((b) => b.tipoOperacao === 'BAIXA' && b.estornada === 0)!;

    expect(estorno.bancoAcesso).toBe('11040');
    expect(estorno.bancoNomeSnapshot).toBe('BTG Pactual');
    expect(semBanco.bancoAcesso).toBeUndefined();
    expect(semBanco.bancoNomeSnapshot).toBeUndefined();
  });
});
