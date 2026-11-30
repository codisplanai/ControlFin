import { jsPDF } from 'jspdf';
import type { RelatorioGrupoFornecedor, RelatorioResultado } from '../services/relatoriosService';
import { formatCentsPlainBR } from './money';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_L = 10;
const MARGIN_R = 10;
const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R; // 190 mm
const HEADER_BOTTOM_Y = 30;
const PAGE_BOTTOM_LIMIT = 280;

const COL_X = {
  codCtb: MARGIN_L + 3,
  nFatura: MARGIN_L + 36,
  esp: MARGIN_L + 56,
  entrada: MARGIN_L + 75,
  vencimento: MARGIN_L + 106,
  valorRight: MARGIN_L + 157,
  pagamentoCenter: MARGIN_L + 174,
};

function drawPageHeader(
  doc: jsPDF,
  resultado: RelatorioResultado,
  pageNumber: number,
) {
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text('LIVROS FISCAIS', MARGIN_L, 14);
  doc.text(resultado.tituloPdf, 62, 14);

  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text(resultado.periodoTexto, PAGE_W - MARGIN_R, 14, { align: 'right' });

  doc.text(`Empresa:   ${resultado.empresaCabecalho.label}`, MARGIN_L, 21);
  if (resultado.empresaCabecalho.cnpj) {
    doc.text(`CNPJ:   ${resultado.empresaCabecalho.cnpj}`, PAGE_W - MARGIN_R, 21, {
      align: 'right',
    });
  }

  doc.setFontSize(9);
  doc.text(String(pageNumber), PAGE_W - MARGIN_R, PAGE_H - 9, { align: 'right' });
}

function drawTableColumnHeaders(doc: jsPDF, y: number): number {
  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text('Código CTB', COL_X.codCtb, y + 5.2);
  doc.text('N.Fatura', COL_X.nFatura, y + 5.2, { align: 'center' });
  doc.text('ESP', COL_X.esp, y + 5.2, { align: 'center' });
  doc.text('Entrada', COL_X.entrada, y + 5.2, { align: 'center' });
  doc.text('Vencimento', COL_X.vencimento, y + 5.2, { align: 'center' });
  doc.text('Valor da Fatura', COL_X.valorRight, y + 5.2, { align: 'right' });
  doc.text('Pagamento', COL_X.pagamentoCenter, y + 5.2, { align: 'center' });
  doc.line(MARGIN_L, y + 7.5, MARGIN_L + CONTENT_W, y + 7.5);
  return y + 11.5;
}

function drawSupplierHeader(
  doc: jsPDF,
  grupo: RelatorioGrupoFornecedor,
  y: number,
): number {
  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text(`CNPJ/CPF:    ${grupo.terceiroDoc || '—'}`, MARGIN_L + 3, y + 5);
  doc.text(
    `Nome do Fornecedor:       ${grupo.terceiroNome.slice(0, 62)}`,
    MARGIN_L + 3,
    y + 10,
  );
  doc.line(MARGIN_L, y + 12.5, MARGIN_L + CONTENT_W, y + 12.5);
  return drawTableColumnHeaders(doc, y + 12.5);
}

export function gerarRelatorioPdfBuffer(resultado: RelatorioResultado): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let pageNumber = 1;
  drawPageHeader(doc, resultado, pageNumber);

  let y = HEADER_BOTTOM_Y;

  if (resultado.gruposFornecedores.length === 0) {
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text('Nenhum registro encontrado para os filtros selecionados.', MARGIN_L, y + 8);
    return doc.output('arraybuffer');
  }

  for (const grupo of resultado.gruposFornecedores) {
    const minBlockHeight = 32; // Cabeçalho fornecedor + cabeçalho colunas + 1 linha + rodapé
    if (y + minBlockHeight > PAGE_BOTTOM_LIMIT) {
      doc.addPage();
      pageNumber++;
      drawPageHeader(doc, resultado, pageNumber);
      y = HEADER_BOTTOM_Y;
    }

    let boxTop = y;
    let curY = drawSupplierHeader(doc, grupo, boxTop);
    const rowStep = 4.6;

    doc.setFont('times', 'normal');
    doc.setFontSize(9);

    for (let i = 0; i < grupo.itens.length; i++) {
      const item = grupo.itens[i];
      // Reserva espaço para linha atual + linha de total do fornecedor se for última
      const neededAfter = i === grupo.itens.length - 1 ? 12 : 5;
      if (curY + neededAfter > PAGE_BOTTOM_LIMIT) {
        // Fecha caixa parcial na página atual e continua na próxima
        doc.rect(MARGIN_L, boxTop, CONTENT_W, curY - boxTop + 1.5);
        doc.addPage();
        pageNumber++;
        drawPageHeader(doc, resultado, pageNumber);
        boxTop = HEADER_BOTTOM_Y;
        curY = drawSupplierHeader(doc, grupo, boxTop);
        doc.setFont('times', 'normal');
        doc.setFontSize(9);
      }

      if (item.codigoCtb) {
        doc.text(item.codigoCtb, COL_X.codCtb, curY);
      }
      doc.text(item.nFatura.slice(0, 14), COL_X.nFatura, curY, { align: 'center' });
      doc.text(item.esp, COL_X.esp, curY, { align: 'center' });
      doc.text(item.entrada, COL_X.entrada, curY, { align: 'center' });
      doc.text(item.vencimento, COL_X.vencimento, curY, { align: 'center' });
      doc.text(formatCentsPlainBR(item.valorCentavos), COL_X.valorRight, curY, {
        align: 'right',
      });
      doc.text(item.pagamento, COL_X.pagamentoCenter, curY, { align: 'center' });
      curY += rowStep;
    }

    // Rodapé do quadro do fornecedor
    const footerLineY = curY + 0.5;
    doc.line(MARGIN_L, footerLineY, MARGIN_L + CONTENT_W, footerLineY);
    const totalTextY = footerLineY + 5;
    doc.setFont('times', 'normal');
    doc.setFontSize(9.5);
    doc.text(resultado.rotuloTotalFornecedor, MARGIN_L + 115, totalTextY, {
      align: 'right',
    });
    doc.setFont('times', 'bold');
    doc.text(formatCentsPlainBR(grupo.totalCentavos), COL_X.valorRight, totalTextY, {
      align: 'right',
    });

    const boxBottom = totalTextY + 2.5;
    doc.rect(MARGIN_L, boxTop, CONTENT_W, boxBottom - boxTop);
    y = boxBottom + 4;
  }

  // Total Geral de todos os fornecedores
  if (y + 10 > PAGE_BOTTOM_LIMIT) {
    doc.addPage();
    pageNumber++;
    drawPageHeader(doc, resultado, pageNumber);
    y = HEADER_BOTTOM_Y;
  }

  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text(resultado.rotuloTotalGeral, MARGIN_L + 115, y + 4, { align: 'right' });
  doc.setFont('times', 'bold');
  doc.text(formatCentsPlainBR(resultado.totalCentavos), COL_X.valorRight, y + 4, {
    align: 'right',
  });

  return doc.output('arraybuffer');
}

export function baixarRelatorioPdf(resultado: RelatorioResultado): void {
  const buffer = gerarRelatorioPdfBuffer(resultado);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `controlfin-${resultado.tipo.toLowerCase()}-${new Date()
    .toISOString()
    .slice(0, 10)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

