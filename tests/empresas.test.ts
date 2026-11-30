import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/database';
import {
  criarEmpresa,
  atualizarEmpresa,
  listarEmpresas,
  setEmpresaAtivaId,
  getEmpresaAtivaId,
  contarLancamentosSemEmpresa,
  vincularLancamentosSemEmpresa,
} from '../src/services/empresasService';

describe('empresasService', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('creates DESING and MERCADÃO with unique codes and rejects duplicate code', async () => {
    const desing = await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' });
    const mercadao = await criarEmpresa({ codigo: '002', razaoSocial: 'MERCADÃO' });
    expect(desing.id).toBeTruthy();
    expect(mercadao.codigo).toBe('002');
    await expect(
      criarEmpresa({ codigo: '001', razaoSocial: 'OUTRA' }),
    ).rejects.toThrow(/código/i);
    expect((await listarEmpresas('DES')).map((e) => e.razaoSocial)).toEqual([
      'DESING',
    ]);
    await atualizarEmpresa(mercadao.id, { ativo: 0 });
    expect((await listarEmpresas('MERC'))[0].ativo).toBe(0);
    await setEmpresaAtivaId(desing.id);
    expect(await getEmpresaAtivaId()).toBe(desing.id);
  });

  it('migrates legacy records with empty empresaId to selected company', async () => {
    const emp = await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' });
    await db.titulos.add({
      id: 'leg-1',
      empresaId: '',
      tipo: 'PAGAR',
      terceiroCodigo: '018901',
      terceiroNomeSnapshot: 'FORN',
      terceiroDocSnapshot: '00',
      dataEmissao: '2026-01-01',
      numeroNf: '10',
      valorTotalCentavos: 10000,
      qtdParcelas: 1,
      status: 'ATIVO',
      origem: 'MANUAL',
      criadoEm: '2026-01-01T00:00:00Z',
      atualizadoEm: '2026-01-01T00:00:00Z',
    });
    await db.parcelas.add({
      id: 'leg-p1',
      tituloId: 'leg-1',
      empresaId: '',
      tipo: 'PAGAR',
      terceiroCodigo: '018901',
      numeroFatura: '001/001',
      ordem: 1,
      vencimento: '2026-02-01',
      valorCentavos: 10000,
      valorBaixadoCentavos: 0,
      saldoCentavos: 10000,
      status: 'ABERTA',
      criadoEm: '2026-01-01T00:00:00Z',
      atualizadoEm: '2026-01-01T00:00:00Z',
    });
    expect(await contarLancamentosSemEmpresa()).toBe(1);
    const moved = await vincularLancamentosSemEmpresa(emp.id);
    expect(moved).toBe(1);
    expect(await contarLancamentosSemEmpresa()).toBe(0);
    expect((await db.titulos.get('leg-1'))?.empresaId).toBe(emp.id);
    expect((await db.parcelas.get('leg-p1'))?.empresaId).toBe(emp.id);
  });
});

