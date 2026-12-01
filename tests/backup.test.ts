import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/database';
import { criarEmpresa } from '../src/services/empresasService';
import { salvarTerceiroManual } from '../src/services/terceirosService';
import { salvarBancoManual } from '../src/services/bancosService';
import { criarTituloComParcelas } from '../src/services/titulosService';
import { registrarBaixa } from '../src/services/baixasService';
import {
  exportarBackupJson,
  validarArquivoBackup,
  restaurarBackup,
  reverterPontoRestauracao,
  readBlobAsText,
} from '../src/services/backupService';

describe('backupService', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('exports JSON with SHA-256 checksum, rejects tampered files, restores cleanly and creates auto restore point', async () => {
    const emp = await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' });
    await salvarTerceiroManual({
      codigo: '001234',
      razaoSocial: 'FORNECEDOR BACKUP LTDA',
      documentoOriginal: '11.222.333/0001-44',
    });
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    const { parcelas } = await criarTituloComParcelas({
      empresaId: emp.id,
      tipo: 'PAGAR',
      terceiroCodigo: '001234',
      dataEmissao: '2026-11-10',
      numeroNf: '888',
      valorTotalCentavos: 200000,
      parcelas: [{ numeroFatura: '001/001', vencimento: '2026-12-10', valorCentavos: 200000 }],
    });
    await registrarBaixa({
      parcelaId: parcelas[0].id,
      dataOperacao: '2026-11-15',
      valorCentavos: 50000,
    });

    const exported = await exportarBackupJson('COMPLETO');
    const jsonText = await readBlobAsText(exported.blob);
    expect(exported.checksumSha256).toHaveLength(64);
    expect(exported.resumo.bancos).toBe(1);

    const rapido = await exportarBackupJson('RAPIDO');
    expect(rapido.resumo.terceiros).toBe(1);
    expect(rapido.resumo.bancos).toBe(1);

    // Tampered payload must fail validation before touching DB
    const parsed = JSON.parse(jsonText);
    parsed.data.empresas[0].razaoSocial = 'INVASOR';
    const invalidRes = await validarArquivoBackup(JSON.stringify(parsed));
    expect(invalidRes.ok).toBe(false);

    // Valid validation
    const validRes = await validarArquivoBackup(jsonText);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw new Error('expected valid');

    // Clear DB and add a temporary company to verify restore point captures pre-restore state
    await db.delete();
    await db.open();
    await criarEmpresa({ codigo: '999', razaoSocial: 'EMPRESA ANTES RESTORE' });

    const restoredResumo = await restaurarBackup(validRes.payload);
    expect(restoredResumo.empresas).toBe(1);
    expect(restoredResumo.bancos).toBe(1);
    expect(restoredResumo.titulos).toBe(1);
    expect(restoredResumo.baixas).toBe(1);

    const empresasDepois = await db.empresas.toArray();
    expect(empresasDepois.map((e) => e.razaoSocial)).toEqual(['DESING']);
    expect((await db.bancos.toArray()).map((b) => b.acesso)).toEqual(['11040']);

    // Revert to automatic restore point
    const reverted = await reverterPontoRestauracao();
    expect(reverted).toBe(true);
    expect((await db.empresas.toArray()).map((e) => e.razaoSocial)).toEqual([
      'EMPRESA ANTES RESTORE',
    ]);
    expect(await db.bancos.count()).toBe(0);
  });

  it('validates and restores legacy v1 backup without bancos field without erasing existing bancos', async () => {
    await salvarBancoManual({ acesso: '11040', nomeConta: 'BTG Pactual' });
    const legacyData = {
      empresas: [],
      terceiros: [],
      titulos: [],
      parcelas: [],
      baixas: [],
      meta: [],
    };
    const dataJson = JSON.stringify(legacyData);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataJson));
    const checksumSha256 = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const legacyJson = JSON.stringify({
      app: 'ControlFin',
      schemaVersion: 1,
      modo: 'RAPIDO',
      geradoEm: new Date().toISOString(),
      checksumSha256,
      data: legacyData,
    });

    const check = await validarArquivoBackup(legacyJson);
    expect(check.ok).toBe(true);
    if (!check.ok) throw new Error('expected legacy backup to be valid');

    const resumo = await restaurarBackup(check.payload);
    expect(resumo.bancos).toBe(0);
    expect((await db.bancos.get('11040'))?.nomeConta).toBe('BTG Pactual');
  });
});
