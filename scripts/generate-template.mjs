import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as XLSX from 'xlsx';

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
  ['001234', '00.000.000/0001-00', '10/11/2026', '1254', 2500.0, '001/002', '10/12/2026', 1250.0],
  ['001234', '00.000.000/0001-00', '10/11/2026', '1254', 2500.0, '002/002', '10/01/2027', 1250.0],
];

const ws = XLSX.utils.aoa_to_sheet(aoa);
ws['!cols'] = [
  { wch: 18 },
  { wch: 22 },
  { wch: 14 },
  { wch: 14 },
  { wch: 14 },
  { wch: 12 },
  { wch: 14 },
  { wch: 14 },
];
for (const addr of ['E2', 'H2', 'E3', 'H3']) {
  if (ws[addr]) ws[addr].z = '#,##0.00';
}
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'Modelo Devolucoes');
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

mkdirSync(resolve('docs'), { recursive: true });
writeFileSync(resolve('docs/modelo-devolucoes.xlsx'), buf);
console.log('Generated docs/modelo-devolucoes.xlsx');
