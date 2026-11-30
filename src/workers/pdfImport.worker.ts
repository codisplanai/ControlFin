import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { db } from '../db/database';
import type { Terceiro } from '../types/domain';
import { extractSearchTokens, normalizeText, onlyDigits } from '../utils/normalize';
import { parsePdfPageItems, type PdfTextItemCoord } from './pdfParserCore';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfWorkerInMessage =
  | { type: 'START'; buffer: ArrayBuffer }
  | { type: 'CANCEL' };

export type PdfWorkerOutMessage =
  | {
      type: 'PROGRESS';
      paginaAtual: number;
      totalPaginas: number;
      importados: number;
      semNome: number;
    }
  | {
      type: 'DONE';
      totalPaginas: number;
      importados: number;
      semNome: number;
    }
  | { type: 'CANCELLED'; importados: number }
  | { type: 'ERROR'; message: string };

let cancelled = false;

self.onmessage = async (event: MessageEvent<PdfWorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'CANCEL') {
    cancelled = true;
    return;
  }

  if (msg.type !== 'START') return;
  cancelled = false;

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(msg.buffer),
      disableFontFace: true,
      isEvalSupported: false,
      useSystemFonts: false,
    });
    const pdf = await loadingTask.promise;
    const totalPaginas = pdf.numPages;

    let batch: Terceiro[] = [];
    let importados = 0;
    let totalSemNome = 0;
    const now = new Date().toISOString();

    for (let pageNum = 1; pageNum <= totalPaginas; pageNum++) {
      if (cancelled) {
        if (batch.length > 0) {
          await db.terceiros.bulkPut(batch);
          importados += batch.length;
        }
        self.postMessage({ type: 'CANCELLED', importados } satisfies PdfWorkerOutMessage);
        await pdf.destroy();
        return;
      }

      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();

      const items: PdfTextItemCoord[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || !rawItem.str.trim()) continue;
        const x = rawItem.transform[4];
        const topY = viewport.height - rawItem.transform[5];
        items.push({ str: rawItem.str, x, topY });
      }
      page.cleanup();

      const { rows, semNome } = parsePdfPageItems(items);
      totalSemNome += semNome;

      for (const r of rows) {
        batch.push({
          codigo: r.codigo,
          documentoOriginal: r.documentoOriginal,
          documentoLimpo: onlyDigits(r.documentoOriginal),
          razaoSocial: r.razaoSocial,
          nomeNormalizado: normalizeText(r.razaoSocial),
          tokens: extractSearchTokens(r.razaoSocial),
          telefone: r.telefone,
          origem: 'PDF',
          criadoEm: now,
          atualizadoEm: now,
        });
      }

      if (batch.length >= 2000) {
        await db.terceiros.bulkPut(batch);
        importados += batch.length;
        batch = [];
      }

      if (pageNum === 1 || pageNum % 15 === 0 || pageNum === totalPaginas) {
        self.postMessage({
          type: 'PROGRESS',
          paginaAtual: pageNum,
          totalPaginas,
          importados: importados + batch.length,
          semNome: totalSemNome,
        } satisfies PdfWorkerOutMessage);
      }
    }

    if (batch.length > 0) {
      await db.terceiros.bulkPut(batch);
      importados += batch.length;
    }

    await db.meta.put({
      chave: 'pdfImportInfo',
      valor: {
        totalPaginas,
        importados,
        semNome: totalSemNome,
        importadoEm: new Date().toISOString(),
      },
    });

    await pdf.destroy();
    self.postMessage({
      type: 'DONE',
      totalPaginas,
      importados,
      semNome: totalSemNome,
    } satisfies PdfWorkerOutMessage);
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      message: err instanceof Error ? err.message : 'Erro ao processar arquivo PDF.',
    } satisfies PdfWorkerOutMessage);
  }
};

