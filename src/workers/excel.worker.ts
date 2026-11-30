import {
  buildModeloDevolucoesWorkbook,
  buildRelatorioWorkbook,
  parseDevolucoesWorkbook,
  validarGruposDevolucoes,
  type ResumoFornecedorWorkbook,
} from './excelCore';

export type ExcelWorkerRequest =
  | { id: string; type: 'PARSE_AND_VALIDATE'; buffer: ArrayBuffer; empresaId: string }
  | { id: string; type: 'BUILD_TEMPLATE' }
  | {
      id: string;
      type: 'BUILD_REPORT';
      tituloAba: string;
      headers: string[];
      rows: Array<Array<string | number>>;
      totalRow?: Array<string | number>;
      resumoFornecedores?: ResumoFornecedorWorkbook;
    };

export type ExcelWorkerResponse =
  | { id: string; ok: true; data: unknown }
  | { id: string; ok: false; error: string };

self.onmessage = async (event: MessageEvent<ExcelWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'PARSE_AND_VALIDATE') {
      const raw = parseDevolucoesWorkbook(req.buffer);
      const preview = await validarGruposDevolucoes(raw, req.empresaId);
      self.postMessage({
        id: req.id,
        ok: true,
        data: { raw, preview },
      } satisfies ExcelWorkerResponse);
      return;
    }

    if (req.type === 'BUILD_TEMPLATE') {
      const buffer = buildModeloDevolucoesWorkbook();
      self.postMessage(
        { id: req.id, ok: true, data: buffer } satisfies ExcelWorkerResponse,
        { transfer: [buffer] },
      );
      return;
    }

    if (req.type === 'BUILD_REPORT') {
      const buffer = buildRelatorioWorkbook(
        req.tituloAba,
        req.headers,
        req.rows,
        req.totalRow,
        req.resumoFornecedores,
      );
      self.postMessage(
        { id: req.id, ok: true, data: buffer } satisfies ExcelWorkerResponse,
        { transfer: [buffer] },
      );
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Erro no processamento Excel.',
    } satisfies ExcelWorkerResponse);
  }
};
