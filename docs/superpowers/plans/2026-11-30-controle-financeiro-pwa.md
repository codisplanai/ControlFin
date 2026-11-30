# Controle Financeiro Multiempresas (PWA Local-First) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o WebApp PWA 100% Local-First `Controle Financeiro Multiempresas` em PT-BR, instalável no desktop Windows, operando 100% offline com `IndexedDB` (Dexie), Web Workers (`pdfjs-dist` e `xlsx`), cálculos exatos em centavos inteiros e isolamento estrito por empresa.

**Architecture:** Aplicação SPA estática (Vite + React + TypeScript + Tailwind) hospedável na Vercel sem backend. Toda persistência reside no `IndexedDB` (`ControlFinDB`), todo parsing pesado (`cadtercsimples.pdf`, planilhas `.xlsx`, backup JSON com `SHA-256`) roda em Web Workers, e o Service Worker (`vite-plugin-pwa` / Workbox `Cache-First`) garante execução 100% offline e baixo consumo de memória (paginação e índices compostos).

**Tech Stack:** Vite, React 18, TypeScript, Tailwind CSS, Dexie.js (`dexie-react-hooks`), `vite-plugin-pwa` (Workbox), `pdfjs-dist`, `xlsx` (SheetJS), `lucide-react`, Vitest, `fake-indexeddb`.

**Spec:** [docs/superpowers/specs/2026-11-30-controle-financeiro-pwa-design.md](../specs/2026-11-30-controle-financeiro-pwa-design.md)

## Global Constraints

- Cálculos monetários exclusivamente em **centavos inteiros** (`number` inteiro) — proibido aritmética float em valores, parcelas ou saldos.
- Zero tráfego de dados contábeis e zero CDNs/fontes externas — 100% client-side e offline via `Cache-First`.
- Isolamento lógico estrito por `empresaId` em todas as consultas operacionais; `terceiros` compartilhado entre empresas.
- Interface 100% em Português do Brasil (`pt-BR`), datas `DD/MM/AAAA`, moeda `R$ 1.234,56`, trava anti-duplo-clique (`isSubmitting`) em todas as gravações.
- Compatível com Windows 10 32-bit / Dual-Core / 3 GB RAM: paginação (50 itens/página), buscas indexadas no IndexedDB e parsing pesado em Web Workers.
- `cadtercsimples.pdf` permanece listado no `.gitignore` e nunca entra no repositório ou no bundle de produção (`dist/`).

## Review Focus

1. **Documentos malformados e razões sociais vazias no `cadtercsimples.pdf`:** linhas com CNPJ truncado (`00.000.000/00-1-91`, `03.812.175/0001-9`) ou sem razão social devem ser importadas preservando `codigo` e `documentoOriginal` sem quebrar o lote — testado na **Task 4**.
2. **Entradas monetárias BR/US e divisão com dízima periódica:** `R$ 100,00` dividido em 3 parcelas deve gerar `[3333, 3333, 3334]` (soma exata `10000`) e `"19,99"` deve virar `1999` sem erro float — testado na **Task 2**.
3. **Mesma NF e mesmo fornecedor em empresas distintas (`DESING` vs `MERCADÃO`):** criar mesma NF `1254` para o mesmo fornecedor em duas empresas deve funcionar sem erro de duplicidade e sem vazar registros ao trocar de empresa — testado na **Task 5**.
4. **Múltiplas baixas parciais, bloqueio de sobrepagamento e proteção contra exclusão:** pagamento acima do saldo sem flag `ajuste` deve falhar; estornar uma das baixas parciais deve recalcular saldo e manter histórico; excluir título com baixa deve ser bloqueado — testado na **Task 5**.
5. **Backup JSON adulterado e ponto de restauração automático:** JSON com `checksumSha256` divergente deve ser rejeitado antes de tocar no `IndexedDB`; restauração válida deve gravar `meta.pontoRestauracaoAuto` com estado anterior — testado na **Task 7**.

---

## File Structure

- `package.json`, `tsconfig.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `index.html`, `vercel.json`: configuração Vite, Tailwind, PWA (`vite-plugin-pwa`), Vitest e deploy estático Vercel.
- `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`: ícones PNG instaláveis no Windows.
- `src/types/domain.ts`: tipos TypeScript do domínio (`Empresa`, `Terceiro`, `Titulo`, `Parcela`, `Baixa`, `LogSistema`, `MetaEntry`, filtros e DTOs).
- `src/utils/money.ts`: conversão string/centavos, formatação `R$ 1.234,56`, divisão exata de parcelas e validação de soma.
- `src/utils/dates.ts`: conversão `DD/MM/AAAA` <-> `YYYY-MM-DD`, serial Excel, vencimento e comparações.
- `src/utils/normalize.ts`: normalização ASCII uppercase, limpeza de CNPJ/CPF e geração de tokens de busca (sem stopwords).
- `src/db/database.ts`: definição Dexie `ControlFinDB`, validação de integridade no boot e solicitação de `navigator.storage.persist()`.
- `src/services/logger.ts`: registro e exportação de logs em `logs_sistema`.
- `src/services/empresasService.ts`: CRUD de empresas, empresa ativa em `meta`, contagem e migração de "Lançamentos anteriores" (`empresaId === ''`).
- `src/services/terceirosService.ts`: cadastro manual com anti-duplicidade, paginação, busca indexada `< 20ms`, importação em lote.
- `src/workers/pdfParserCore.ts`, `src/workers/pdfImport.worker.ts`: extração por coordenada X/Y do `cadtercsimples.pdf` com `pdfjs-dist` local.
- `src/services/titulosService.ts`: criação, validação de parcelas, edição antes de baixas, exclusão protegida e cancelamento para `PAGAR` e `RECEBER`.
- `src/services/baixasService.ts`: registro de baixa integral/parcial, ajuste controlado, estorno compensatório com preservação de histórico e recálculo atômico da parcela.
- `src/workers/excelCore.ts`, `src/workers/excel.worker.ts`: parser de `.xlsx` de devoluções com agrupamento multi-fatura, validação e geração de `.xlsx` modelo e relatórios.
- `src/services/relatoriosService.ts`: consultas filtradas para os 6 relatórios financeiros (isolados por empresa ou consolidado opt-in).
- `src/workers/backup.worker.ts`, `src/services/backupService.ts`: exportação JSON (Completo/Rápido) com `SHA-256`, validação, ponto de restauração automático e restore atômico.
- `src/components/ui/`: `MoneyInput.tsx`, `DateInput.tsx`, `TerceiroCombobox.tsx`, `ConfirmDialog.tsx`, `Pagination.tsx`, `StatusBadge.tsx`.
- `src/components/layout/AppShell.tsx`: cabeçalho fixo (seletor instantâneo de empresa + selo `Modo Local / Offline`) e menu lateral com 10 telas.
- `src/pages/`: `DashboardPage.tsx`, `EmpresasPage.tsx`, `TerceirosPage.tsx`, `TitulosPage.tsx` (parametrizada para Duplicatas a Pagar e Devoluções a Receber), `BaixasPage.tsx`, `ImportacaoExcelPage.tsx`, `RelatoriosPage.tsx`, `BackupPage.tsx`, `DiagnosticoPage.tsx`.
- `scripts/generate-icons.mjs`, `scripts/generate-template.mjs`: geração determinística dos ícones PNG e do `docs/modelo-devolucoes.xlsx`.
- `docs/GUIA-INSTALACAO-BACKUP.md`: guia rápido para instalação do PWA no Chrome/Edge e rotina de backup local.

---

### Task 1: Scaffolding Vite + React + TS + Tailwind + PWA + Vercel

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.app.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `index.html`, `vercel.json`, `src/index.css`, `src/main.tsx`, `src/App.tsx`, `scripts/generate-icons.mjs`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `tests/setup.ts`, `tests/smoke.test.ts`

**Interfaces:**
- Produces: ambiente npm configurado (`npm test`, `npm run build`), `vercel.json` com headers `no-cache` para `sw.js`/`manifest.webmanifest`, `vite-plugin-pwa` com `generateSW` + `Cache-First`, ícones PNG válidos.

- [ ] **Step 1: Write `package.json`, `tsconfig.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `vercel.json`, `index.html`, `scripts/generate-icons.mjs`**
  - Incluir dependências: `react`, `react-dom`, `dexie`, `dexie-react-hooks`, `lucide-react`, `pdfjs-dist`, `xlsx`.
  - DevDependencies: `vite`, `@vitejs/plugin-react`, `vite-plugin-pwa`, `typescript`, `@types/react`, `@types/react-dom`, `tailwindcss`, `postcss`, `autoprefixer`, `vitest`, `fake-indexeddb`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`.
  - Configurar `vite-plugin-pwa`: `registerType: 'autoUpdate'`, `workbox: { globPatterns: ['**/*.{js,css,html,ico,png,svg,mjs,wasm}'], maximumFileSizeToCacheInBytes: 10 * 1024 * 1024 }`, `manifest` com `name: 'Controle Financeiro Multiempresas'`, `short_name: 'ControlFin'`, `display: 'standalone'`, `lang: 'pt-BR'`, ícones 192/512/maskable.

- [ ] **Step 2: Write smoke test `tests/smoke.test.ts` and `tests/setup.ts`**

```ts
import { describe, it, expect } from 'vitest';
describe('smoke', () => {
  it('runs vitest with fake-indexeddb', () => {
    expect(typeof indexedDB).toBe('object');
  });
});
```

- [ ] **Step 3: Install dependencies, generate PNG icons (`node scripts/generate-icons.mjs`), and run `npm test` + `npm run build`**
  - Run: `npm install && node scripts/generate-icons.mjs && npm test && npm run build`
  - Expected: 1 test PASS, `dist/sw.js` and `dist/manifest.webmanifest` generated.

- [ ] **Step 4: Commit**
  - `git add package.json package-lock.json tsconfig.json tsconfig.app.json vite.config.ts tailwind.config.js postcss.config.js index.html vercel.json src/ public/ scripts/ tests/ && git commit -m "chore: scaffold Vite React TS PWA with Tailwind, Dexie and Vitest"`

---

### Task 2: Domain Types & Exact Arithmetic Utilities (`money.ts`, `dates.ts`, `normalize.ts`)

**Files:**
- Create: `src/types/domain.ts`, `src/utils/money.ts`, `src/utils/dates.ts`, `src/utils/normalize.ts`
- Test: `tests/utils.test.ts`

**Interfaces:**
- Produces:
  - `parseMoneyToCents(input: string | number): number`
  - `formatCentsToBRL(cents: number): string`
  - `splitCentsEvenly(totalCents: number, count: number): number[]`
  - `sumCents(values: readonly number[]): number`
  - `formatDateBR(isoDate: string): string`
  - `parseDateToISO(input: string | number | Date): string | null`
  - `todayISO(): string`
  - `normalizeText(input: string): string`
  - `onlyDigits(input: string): string`
  - `extractSearchTokens(nome: string): string[]`

- [ ] **Step 1: Write the failing test `tests/utils.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { parseMoneyToCents, formatCentsToBRL, splitCentsEvenly } from '../src/utils/money';
import { parseDateToISO, formatDateBR } from '../src/utils/dates';
import { extractSearchTokens, onlyDigits } from '../src/utils/normalize';

describe('money utilities', () => {
  it('parses BR and numeric values without float drift', () => {
    expect(parseMoneyToCents('R$ 2.500,00')).toBe(250000);
    expect(parseMoneyToCents('19,99')).toBe(1999);
    expect(parseMoneyToCents(19.99)).toBe(1999);
  });

  it('splits uneven totals evenly with remainder on last installment', () => {
    const parts = splitCentsEvenly(10000, 3);
    expect(parts).toEqual([3333, 3333, 3334]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it('formats BRL currency', () => {
    expect(formatCentsToBRL(123456)).toBe('R$\u00a01.234,56');
  });
});

describe('date and normalize utilities', () => {
  it('parses DD/MM/AAAA, ISO and Excel serial dates', () => {
    expect(parseDateToISO('10/12/2026')).toBe('2026-12-10');
    expect(parseDateToISO('2026-12-10')).toBe('2026-12-10');
    expect(parseDateToISO(46366)).toBe('2026-12-10');
    expect(formatDateBR('2026-12-10')).toBe('10/12/2026');
  });

  it('extracts search tokens excluding stopwords and normalizes digits', () => {
    expect(onlyDigits('17.755.498/0001-03')).toBe('17755498000103');
    expect(extractSearchTokens('ZAFER LOGISTICA E TRANSPORTE LTDA')).toEqual([
      'ZAFER', 'LOGISTICA', 'TRANSPORTE',
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/utils.test.ts`
  - Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/types/domain.ts`, `src/utils/money.ts`, `src/utils/dates.ts`, `src/utils/normalize.ts`**
  - `parseMoneyToCents`: string parsing splitting integer & 2-digit fractional part (throws on invalid/NaN/negative unless explicitly formatted).
  - `formatCentsToBRL`: `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)`.
  - `extractSearchTokens`: remove accents, uppercase, split non-alphanumeric, keep length `>= 3`, filter stopwords, cap at 4 unique tokens.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/utils.test.ts`
  - Expected: PASS (5/5).

- [ ] **Step 5: Commit**
  - `git add src/types/domain.ts src/utils/ tests/utils.test.ts && git commit -m "feat: add domain types and exact centavos, date and normalization utilities"`

---

### Task 3: IndexedDB Dexie Schema, Integrity Gate, Logger & Empresas Service

**Files:**
- Create: `src/db/database.ts`, `src/services/logger.ts`, `src/services/empresasService.ts`
- Test: `tests/empresas.test.ts`

**Interfaces:**
- Consumes: `src/types/domain.ts`, `src/utils/normalize.ts`
- Produces:
  - `db: ControlFinDB` (stores: `empresas`, `terceiros`, `titulos`, `parcelas`, `baixas`, `logs_sistema`, `meta`)
  - `verifyDatabaseHealth(): Promise<{ ok: boolean; error?: string; persisted: boolean | null }>`
  - `logSistema(nivel: 'INFO' | 'WARN' | 'ERROR', modulo: string, mensagem: string, detalhes?: string): Promise<void>`
  - `criarEmpresa(input: { codigo: string; razaoSocial: string; cnpj?: string; ativo?: 0 | 1 }): Promise<Empresa>`
  - `atualizarEmpresa(id: string, input: Partial<Pick<Empresa, 'codigo' | 'razaoSocial' | 'cnpj' | 'ativo'>>): Promise<Empresa>`
  - `listarEmpresas(filtro?: string): Promise<Empresa[]>`
  - `getEmpresaAtivaId(): Promise<string | null>`
  - `setEmpresaAtivaId(id: string): Promise<void>`
  - `contarLancamentosSemEmpresa(): Promise<number>`
  - `vincularLancamentosSemEmpresa(empresaId: string, tituloIds?: string[]): Promise<number>`

- [ ] **Step 1: Write the failing test `tests/empresas.test.ts`**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/database';
import { criarEmpresa, listarEmpresas, setEmpresaAtivaId, getEmpresaAtivaId, contarLancamentosSemEmpresa, vincularLancamentosSemEmpresa } from '../src/services/empresasService';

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
    await expect(criarEmpresa({ codigo: '001', razaoSocial: 'OUTRA' })).rejects.toThrow(/código/i);
    expect((await listarEmpresas('DES')).map((e) => e.razaoSocial)).toEqual(['DESING']);
    await setEmpresaAtivaId(desing.id);
    expect(await getEmpresaAtivaId()).toBe(desing.id);
  });

  it('migrates legacy records with empty empresaId to selected company', async () => {
    const emp = await criarEmpresa({ codigo: '001', razaoSocial: 'DESING' });
    await db.titulos.add({
      id: 'leg-1', empresaId: '', tipo: 'PAGAR', terceiroCodigo: '018901',
      terceiroNomeSnapshot: 'FORN', terceiroDocSnapshot: '00', dataEmissao: '2026-01-01',
      numeroNf: '10', valorTotalCentavos: 10000, qtdParcelas: 1, status: 'ATIVO',
      origem: 'MANUAL', criadoEm: '2026-01-01T00:00:00Z', atualizadoEm: '2026-01-01T00:00:00Z',
    });
    expect(await contarLancamentosSemEmpresa()).toBe(1);
    await vincularLancamentosSemEmpresa(emp.id);
    expect(await contarLancamentosSemEmpresa()).toBe(0);
    expect((await db.titulos.get('leg-1'))?.empresaId).toBe(emp.id);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/empresas.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/db/database.ts`, `src/services/logger.ts`, `src/services/empresasService.ts`**
  - Define exact Dexie version(1) stores from spec (`&codigo` on `empresas`, `*tokens` multiEntry on `terceiros`, compound indexes on `titulos`, `parcelas`, `baixas`).
  - `vincularLancamentosSemEmpresa`: transaction updating `titulos`, `parcelas`, and `baixas` where `empresaId === ''`.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/empresas.test.ts`
  - Expected: PASS (2/2).

- [ ] **Step 5: Commit**
  - `git add src/db/ src/services/logger.ts src/services/empresasService.ts tests/empresas.test.ts && git commit -m "feat: add ControlFinDB Dexie schema, health gate and empresas service"`

---

### Task 4: Terceiros Service & Local PDF Parser (`cadtercsimples.pdf`)

**Files:**
- Create: `src/services/terceirosService.ts`, `src/workers/pdfParserCore.ts`, `src/workers/pdfImport.worker.ts`
- Test: `tests/terceiros.test.ts`

**Interfaces:**
- Consumes: `src/db/database.ts`, `src/utils/normalize.ts`
- Produces:
  - `parsePdfPageItems(items: Array<{ str: string; x: number; topY: number }>): { rows: Array<{ codigo: string; documentoOriginal: string; razaoSocial: string; telefone?: string }>; semNome: number }`
  - `salvarTerceiroManual(input: { codigo?: string; razaoSocial: string; documentoOriginal: string; telefone?: string; observacoes?: string; modoEdicao?: boolean }): Promise<Terceiro>`
  - `buscarTerceirosIndexado(termo: string, limite?: number): Promise<Terceiro[]>`
  - `listarTerceirosPaginado(pagina: number, tamanhoPagina: number, termo?: string): Promise<{ itens: Terceiro[]; total: number }>`
  - `gerarProximoCodigoTerceiro(): Promise<string>`

- [ ] **Step 1: Write the failing test `tests/terceiros.test.ts`**
  - Include real-layout fixture items extracted from `cadtercsimples.pdf`: standard CNPJ (`018902`), malformed CNPJ (`470945`, `00.000.000/00-1-91`), empty Razão Social (`622331`, `00.000.000/0414-67`, `''`), phone split in 2 spans (`43` + `2551780`), header/footer noise (`topY < 60` and `topY > 815`).
  - Assert: parser imports all 3 records, ignores header/footer, counts `semNome: 1`, preserves `documentoOriginal` verbatim, indexes `documentoLimpo`, rejects duplicate manual `codigo` or `documentoLimpo` with existing record reference, and `buscarTerceirosIndexado` finds by code, masked/unmasked CNPJ, and name.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/terceiros.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/workers/pdfParserCore.ts`, `src/workers/pdfImport.worker.ts`, `src/services/terceirosService.ts`**
  - Worker imports `pdfjs-dist` + `?url` worker (`pdfjs-dist/build/pdf.worker.mjs?url`) so it bundles 100% offline.
  - Iterates pages `1..numPages`, calls `page.cleanup()`, batches 2.000 rows via `db.terceiros.bulkPut(...)`, handles `CANCEL` message cleanly.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/terceiros.test.ts`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/services/terceirosService.ts src/workers/pdfParserCore.ts src/workers/pdfImport.worker.ts tests/terceiros.test.ts && git commit -m "feat: add indexed terceiros service and coordinate-based PDF worker parser"`

---

### Task 5: Financial Engine — Duplicatas a Pagar, Devoluções a Receber, Baixas & Estornos

**Files:**
- Create: `src/services/titulosService.ts`, `src/services/baixasService.ts`
- Test: `tests/financeiro.test.ts`

**Interfaces:**
- Consumes: `src/db/database.ts`, `src/utils/money.ts`
- Produces:
  - `criarTituloComParcelas(input: CriarTituloInput): Promise<{ titulo: Titulo; parcelas: Parcela[] }>`
  - `atualizarTituloComParcelas(tituloId: string, input: CriarTituloInput): Promise<{ titulo: Titulo; parcelas: Parcela[] }>`
  - `cancelarTitulo(tituloId: string, motivo: string): Promise<void>`
  - `excluirTituloSemBaixas(tituloId: string): Promise<void>`
  - `listarParcelasFiltradas(filtro: FiltroParcelas): Promise<{ itens: ParcelaComTitulo[]; total: number }>`
  - `registrarBaixa(input: { parcelaId: string; dataOperacao: string; valorCentavos: number; tipoOperacao?: 'BAIXA' | 'AJUSTE'; observacao?: string }): Promise<Parcela>`
  - `estornarBaixa(baixaId: string, dataEstorno: string, observacao: string): Promise<Parcela>`
  - `listarHistoricoParcela(parcelaId: string): Promise<Baixa[]>`

- [ ] **Step 1: Write the failing test `tests/financeiro.test.ts`**
  - Cover Review Focus #3 and #4 + Spec tests #3, #4, #5, #8, #9:
    - Launch R$ 9.000,00 in 3 installments (`001/003..003/003`) for DESING; reject if sum differs by 1 cent (`899999`).
    - Switch to MERCADÃO: DESING's title does not appear; launch same supplier + same `numeroNf` in MERCADÃO without conflict.
    - Partial payment R$ 2.000,00 on R$ 5.000,00 -> `saldoCentavos: 300000`, `status: 'PARCIAL'`.
    - Reject R$ 3.000,01 payment without `AJUSTE`; accept with `tipoOperacao: 'AJUSTE'` + mandatory `observacao`; reject `AJUSTE` without `observacao`.
    - Pay remaining R$ 3.000,00 -> `status: 'QUITADA'`; reverse first R$ 2.000,00 -> `saldoCentavos: 200000`, `status: 'PARCIAL'`, history keeps 3 rows (`BAIXA` estornada, `BAIXA` ativa, `ESTORNO`).
    - Block `atualizarTituloComParcelas` and `excluirTituloSemBaixas` when any baixa exists; allow `cancelarTitulo` only if zero active (non-reversed) balance or explicit confirmation flow.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/financeiro.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/services/titulosService.ts` and `src/services/baixasService.ts`**
  - All mutations execute inside `db.transaction('rw', [db.titulos, db.parcelas, db.baixas], ...)` for atomicity.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/financeiro.test.ts`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/services/titulosService.ts src/services/baixasService.ts tests/financeiro.test.ts && git commit -m "feat: add unified titulos and immutable baixas/estorno financial engine"`

---

### Task 6: Excel Import/Export Worker, 6 Financial Reports & Template Generator

**Files:**
- Create: `src/workers/excelCore.ts`, `src/workers/excel.worker.ts`, `src/services/relatoriosService.ts`, `scripts/generate-template.mjs`, `docs/modelo-devolucoes.xlsx`
- Test: `tests/excelAndReports.test.ts`

**Interfaces:**
- Consumes: `src/db/database.ts`, `src/services/titulosService.ts`, `src/utils/money.ts`, `src/utils/dates.ts`, `src/utils/normalize.ts`
- Produces:
  - `parseDevolucoesWorkbook(buffer: ArrayBuffer): RawDevolucaoRow[]`
  - `validarGruposDevolucoes(rows: RawDevolucaoRow[], lookupTerceiro, checkDuplicada): PreviewGrupoDevolucao[]`
  - `buildModeloDevolucoesWorkbook(): ArrayBuffer`
  - `buildRelatorioWorkbook(tituloAba: string, headers: string[], rows: Array<Array<string | number>>, totalRow?: Array<string | number>): ArrayBuffer`
  - `gerarRelatorio(tipo: TipoRelatorio, filtro: FiltroRelatorio): Promise<RelatorioResultado>` (`R1_A_PAGAR | R2_A_RECEBER | R3_PAGAS | R4_RECEBIDAS | R5_POSICAO_FORNECEDOR | R6_VENCIMENTOS`)

- [ ] **Step 1: Write the failing test `tests/excelAndReports.test.ts`**
  - Build a real `.xlsx` in memory with SheetJS (`001234 | 00.000.000/0001-00 | 10/11/2026 | 1254 | 2500,00 | 001/002 | 10/12/2026 | 1250,00` and `002/002`, plus one bad-sum NF and one missing supplier).
  - Assert preview classifies multi-installment NF `1254` as `OK`, bad-sum NF as `ERRO`, missing supplier as `FORNECEDOR_NAO_CADASTRADO`, and duplicate after first import as `DUPLICADA`.
  - Test all 6 reports (`R1..R6`) with company isolation (default) vs `consolidado: true`, and verify exported `.xlsx` bytes parse back with numeric values (`typeof cell.v === 'number'`) and `DD/MM/AAAA` formatted dates.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/excelAndReports.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/workers/excelCore.ts`, `src/workers/excel.worker.ts`, `src/services/relatoriosService.ts`, `scripts/generate-template.mjs`**
  - Generate `docs/modelo-devolucoes.xlsx` via `node scripts/generate-template.mjs`.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `node scripts/generate-template.mjs && npx vitest run tests/excelAndReports.test.ts`
  - Expected: PASS + `docs/modelo-devolucoes.xlsx` created.

- [ ] **Step 5: Commit**
  - `git add src/workers/excelCore.ts src/workers/excel.worker.ts src/services/relatoriosService.ts scripts/generate-template.mjs docs/modelo-devolucoes.xlsx tests/excelAndReports.test.ts && git commit -m "feat: add local Excel import/export worker, template and 6 financial reports"`

---

### Task 7: Backup & Restore Service + Worker (SHA-256 & Restore Point)

**Files:**
- Create: `src/services/backupService.ts`, `src/workers/backup.worker.ts`
- Test: `tests/backup.test.ts`

**Interfaces:**
- Consumes: `src/db/database.ts`
- Produces:
  - `exportarBackupJson(modo: 'COMPLETO' | 'RAPIDO', onProgress?: (pct: number) => void): Promise<{ blob: Blob; filename: string; checksumSha256: string; resumo: BackupResumo }>`
  - `validarArquivoBackup(jsonText: string): Promise<{ ok: true; payload: BackupPayload } | { ok: false; erro: string }>`
  - `restaurarBackup(payload: BackupPayload): Promise<BackupResumo>`
  - `reverterPontoRestauracao(): Promise<boolean>`

- [ ] **Step 1: Write the failing test `tests/backup.test.ts`**
  - Export backup (`RAPIDO` and `COMPLETO`), verify `checksumSha256`, mutate 1 character in `data` and assert `validarArquivoBackup` fails with checksum mismatch without modifying `db`.
  - Clear DB, restore valid backup -> verify DESING, titles, installments, and baixas are restored, AND verify `meta.pontoRestauracaoAuto` captured the pre-restore state and `reverterPontoRestauracao()` works.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/backup.test.ts`
  - Expected: FAIL.

- [ ] **Step 3: Implement `src/services/backupService.ts` and `src/workers/backup.worker.ts`**
  - Use `crypto.subtle.digest('SHA-256', ...)` over deterministic `JSON.stringify(data)`.
  - Build complete backup in streaming array chunks before `new Blob(chunks, { type: 'application/json' })` to minimize peak RAM on 32-bit browsers.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/backup.test.ts`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/services/backupService.ts src/workers/backup.worker.ts tests/backup.test.ts && git commit -m "feat: add local JSON backup and restore with SHA-256 checksum and auto restore point"`

---

### Task 8: App Shell, DB Integrity Boot Gate & Reusable UI Components

**Files:**
- Create: `src/components/ui/MoneyInput.tsx`, `src/components/ui/DateInput.tsx`, `src/components/ui/TerceiroCombobox.tsx`, `src/components/ui/ConfirmDialog.tsx`, `src/components/ui/Pagination.tsx`, `src/components/ui/StatusBadge.tsx`, `src/components/layout/AppShell.tsx`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/index.css`
- Test: `tests/components.test.tsx`

**Interfaces:**
- Consumes: `src/db/database.ts`, `src/services/empresasService.ts`, `src/services/terceirosService.ts`, `src/utils/money.ts`, `src/utils/dates.ts`
- Produces: `AppShell` (header with instant company selector + `Modo Local / Offline` badge, sidebar with all 10 routes), `TerceiroCombobox` (keyboard `ArrowUp/ArrowDown/Enter/Escape` calling `buscarTerceirosIndexado`), `MoneyInput`, `DateInput`, `ConfirmDialog`, `Pagination`, `StatusBadge`.

- [ ] **Step 1: Write the failing test `tests/components.test.tsx`**
  - Test `TerceiroCombobox` keyboard selection (`ArrowDown` + `Enter`) fills selected `Terceiro` without loading full list; test `ConfirmDialog` only triggers `onConfirm` on click and respects `loading` double-click lock.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/components.test.tsx`
  - Expected: FAIL.

- [ ] **Step 3: Implement UI primitives, `AppShell.tsx`, and boot integrity gate in `src/App.tsx`**
  - On mount: run `verifyDatabaseHealth()` -> if blocked/corrupt, show clear recovery/diagnostics screen instead of blank crash; otherwise register SW (`virtual:pwa-register`) and render active page.

- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/components.test.tsx`
  - Expected: PASS.

- [ ] **Step 5: Commit**
  - `git add src/components/ src/App.tsx src/main.tsx src/index.css tests/components.test.tsx && git commit -m "feat: add AppShell, DB boot gate and keyboard-friendly UI primitives"`

---

### Task 9: Pages — Painel Inicial (Dashboard), Empresas (+ Lançamentos Anteriores) & Terceiros (+ PDF Worker)

**Files:**
- Create: `src/pages/DashboardPage.tsx`, `src/pages/EmpresasPage.tsx`, `src/pages/TerceirosPage.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `useLiveQuery`, `empresasService`, `terceirosService`, `pdfImport.worker.ts`, `MoneyInput`, `DateInput`, `Pagination`, `ConfirmDialog`
- Produces:
  - `DashboardPage`: 6 reactive KPIs scoped strictly to `empresaAtivaId` + period filter + upcoming due installments.
  - `EmpresasPage`: create/edit/search/activate/inactivate/select company + tab `Lançamentos anteriores` (when `contarLancamentosSemEmpresa() > 0` or always accessible).
  - `TerceirosPage`: paginated table (50/page), instant indexed search, manual create/edit modal with duplicate check & "Editar existente" jump, local PDF importer card (`cadtercsimples.pdf`) showing page progress, imported count, empty-name count, and cancel button.

- [ ] **Step 1: Implement `DashboardPage.tsx`, `EmpresasPage.tsx`, `TerceirosPage.tsx` and wire routes in `src/App.tsx`**
- [ ] **Step 2: Run TypeScript typecheck & existing test suite**
  - Run: `npx tsc --noEmit && npm test`
  - Expected: 0 TS errors, all tests PASS.
- [ ] **Step 3: Commit**
  - `git add src/pages/DashboardPage.tsx src/pages/EmpresasPage.tsx src/pages/TerceirosPage.tsx src/App.tsx && git commit -m "feat: add Dashboard, Empresas with legacy migration, and Terceiros with PDF worker"`

---

### Task 10: Pages — Duplicatas a Pagar, Devoluções a Receber & Pagamentos e Recebimentos

**Files:**
- Create: `src/pages/TitulosPage.tsx`, `src/pages/BaixasPage.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `titulosService`, `baixasService`, `TerceiroCombobox`, `MoneyInput`, `DateInput`, `Pagination`, `StatusBadge`, `ConfirmDialog`
- Produces:
  - `TitulosPage({ tipo: 'PAGAR' | 'RECEBER' })`: manual entry with `TerceiroCombobox`, auto-generated editable `N` installments (`001/00N`), real-time sum check (`sum === total`), filterable/sortable paginated list, edit modal (blocked if baixas exist), cancel modal with reason, and installment history drawer.
  - `BaixasPage`: tabs `Pagamentos (Duplicatas)` / `Recebimentos (Devoluções)`, open/partial/all filter, pay/receive modal (integral, partial, controlled `AJUSTE` with mandatory observation), and full history + `Estornar` button with confirmation.

- [ ] **Step 1: Implement `TitulosPage.tsx`, `BaixasPage.tsx` and wire routes in `src/App.tsx`**
- [ ] **Step 2: Run TypeScript typecheck & test suite**
  - Run: `npx tsc --noEmit && npm test`
  - Expected: 0 TS errors, all tests PASS.
- [ ] **Step 3: Commit**
  - `git add src/pages/TitulosPage.tsx src/pages/BaixasPage.tsx src/App.tsx && git commit -m "feat: add Duplicatas a Pagar, Devolucoes a Receber and Baixas/Estornos pages"`

---

### Task 11: Pages — Importação Excel, Relatórios (6 + .xlsx), Backup/Restauração & Diagnóstico PWA

**Files:**
- Create: `src/pages/ImportacaoExcelPage.tsx`, `src/pages/RelatoriosPage.tsx`, `src/pages/BackupPage.tsx`, `src/pages/DiagnosticoPage.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `excel.worker.ts`, `relatoriosService.ts`, `backupService.ts`, `terceirosService.ts`, `logger.ts`, `ConfirmDialog`, `TerceiroCombobox`
- Produces:
  - `ImportacaoExcelPage`: company check, download `.xlsx` template button, `.xlsx` upload via Worker, visual preview table with status tags, inline modal to register missing suppliers without losing preview, confirmation importing only `OK` rows and final report (`importados`, `duplicados`, `erros`).
  - `RelatoriosPage`: selector for R1–R6, filters (period, due range, supplier, status), explicit `Relatório consolidado (todas as empresas)` checkbox (unchecked by default), preview table with totals, and local `.xlsx` download via Worker.
  - `BackupPage`: export `Completo` / `Rápido` JSON with progress & SHA-256 display, import/validate JSON with checksum verification + confirmation, and button to revert `pontoRestauracaoAuto`.
  - `DiagnosticoPage`: SW status + force check, `storage.persist()` status + button, `storage.estimate()` disk bar, IndexedDB record counts, and exportable error log JSON/TXT.

- [ ] **Step 1: Implement all 4 pages and wire routes in `src/App.tsx`**
- [ ] **Step 2: Run TypeScript typecheck & test suite**
  - Run: `npx tsc --noEmit && npm test`
  - Expected: 0 TS errors, all tests PASS.
- [ ] **Step 3: Commit**
  - `git add src/pages/ImportacaoExcelPage.tsx src/pages/RelatoriosPage.tsx src/pages/BackupPage.tsx src/pages/DiagnosticoPage.tsx src/App.tsx && git commit -m "feat: add Excel import, 6 reports export, JSON backup/restore and PWA diagnostics pages"`

---

### Task 12: Guia de Instalação/Backup, Build de Produção & Verificação E2E Offline (Testes 1–13)

**Files:**
- Create: `docs/GUIA-INSTALACAO-BACKUP.md`

**Interfaces:**
- Verifies all 13 mandatory prompt tests on production build (`npm run build` + `npx vite preview`).

- [ ] **Step 1: Write `docs/GUIA-INSTALACAO-BACKUP.md`**
  - Passo-a-passo em PT-BR para deploy estático na Vercel, instalação como aplicativo desktop no Chrome e Edge (ícone na barra de endereço -> Instalar), importação inicial do `cadtercsimples.pdf` e rotina recomendada de backup JSON local.

- [ ] **Step 2: Run full automated suite and production build**
  - Run: `npx tsc --noEmit && npm test && npm run build`
  - Expected: 0 TS errors, all Vitest suites PASS, clean `dist/` with `sw.js` and `manifest.webmanifest`.

- [ ] **Step 3: Live browser verification (`vite preview` + browser subagent)**
  - Start `npx vite preview --port 4173 --strictPort`, verify Service Worker registration, manifest, offline mode (`Network.emulateNetworkConditions({ offline: true })`), DESING vs MERCADÃO isolation, 3-installment validation, partial/full/reversal payment flow, Excel import/report export, and JSON backup/clear/restore across reload.

- [ ] **Step 4: Final commit**
  - `git add docs/GUIA-INSTALACAO-BACKUP.md && git commit -m "docs: add PWA installation and local backup guide"`
