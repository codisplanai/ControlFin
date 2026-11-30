import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/database';
import { parsePdfPageItems } from '../src/workers/pdfParserCore';
import {
  salvarTerceiroManual,
  buscarTerceirosIndexado,
  listarTerceirosPaginado,
  gerarProximoCodigoTerceiro,
} from '../src/services/terceirosService';

describe('pdfParserCore (cadtercsimples.pdf layout)', () => {
  it('parses standard, malformed CNPJ, empty Razão Social, split phone and skips header/footer', () => {
    const items = [
      // Header (topY < 60) and footer (topY > 815) -> ignored
      { str: 'RELATÓRIO DE TERCEIROS', x: 42, topY: 20.6 },
      { str: 'Código', x: 42, topY: 56.3 },
      { str: '1', x: 540, topY: 825 },
      // Standard row with split phone
      { str: '018902', x: 42, topY: 78.1 },
      { str: '00.000.000/0001-91', x: 87, topY: 78.1 },
      { str: 'BANCO DO BRASIL S.A.', x: 186, topY: 78.1 },
      { str: '43', x: 445, topY: 78.1 },
      { str: '2551780', x: 481, topY: 78.1 },
      // Malformed CNPJ (observed in real PDF page 1)
      { str: '470945', x: 42, topY: 89.9 },
      { str: '00.000.000/00-1-91', x: 87, topY: 89.9 },
      { str: 'WEST NORWAY  AS', x: 186, topY: 89.9 },
      // Empty Razão Social (806 rows in real PDF)
      { str: '622331', x: 42, topY: 125.3 },
      { str: '00.000.000/0414-67', x: 87, topY: 125.3 },
    ];

    const parsed = parsePdfPageItems(items);
    expect(parsed.semNome).toBe(1);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toEqual({
      codigo: '018902',
      documentoOriginal: '00.000.000/0001-91',
      razaoSocial: 'BANCO DO BRASIL S.A.',
      telefone: '43 2551780',
    });
    expect(parsed.rows[1].documentoOriginal).toBe('00.000.000/00-1-91');
    expect(parsed.rows[2]).toEqual({
      codigo: '622331',
      documentoOriginal: '00.000.000/0414-67',
      razaoSocial: '',
      telefone: undefined,
    });
  });
});

describe('terceirosService', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('creates supplier, blocks duplicates with existing info, and searches by code/doc/name', async () => {
    const t1 = await salvarTerceiroManual({
      codigo: '001234',
      razaoSocial: 'ZAFER LOGISTICA E TRANSPORTE LTDA',
      documentoOriginal: '17.757.566/0001-65',
    });
    expect(t1.codigo).toBe('001234');
    expect(t1.documentoLimpo).toBe('17757566000165');

    // Duplicate code rejection
    await expect(
      salvarTerceiroManual({
        codigo: '001234',
        razaoSocial: 'OUTRO',
        documentoOriginal: '11.111.111/0001-11',
      }),
    ).rejects.toThrow(/já cadastrado/i);

    // Duplicate CNPJ rejection
    await expect(
      salvarTerceiroManual({
        codigo: '999999',
        razaoSocial: 'OUTRO',
        documentoOriginal: '17757566000165',
      }),
    ).rejects.toThrow(/17\.757\.566\/0001-65/);

    // Auto code generation
    const nextCode = await gerarProximoCodigoTerceiro();
    expect(nextCode).toBe('001235');

    // Indexed searches
    expect((await buscarTerceirosIndexado('001234')).map((x) => x.codigo)).toEqual(['001234']);
    expect((await buscarTerceirosIndexado('17.757.566')).map((x) => x.codigo)).toEqual(['001234']);
    expect((await buscarTerceirosIndexado('17757566')).map((x) => x.codigo)).toEqual(['001234']);
    expect((await buscarTerceirosIndexado('LOGISTICA')).map((x) => x.codigo)).toEqual(['001234']);

    // Multi-word search starting with stopword / short word
    await salvarTerceiroManual({
      codigo: '009999',
      razaoSocial: 'COMERCIO DE PECAS BRASIL LTDA',
      documentoOriginal: '22.333.444/0001-55',
    });
    expect(
      (await buscarTerceirosIndexado('COMERCIO BRASIL')).map((x) => x.codigo),
    ).toEqual(['009999']);

    const paged = await listarTerceirosPaginado(1, 50, 'ZAFER');
    expect(paged.total).toBe(1);
    expect(paged.itens[0].codigo).toBe('001234');
  });
});

