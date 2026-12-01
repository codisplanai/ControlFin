# Cadastro de Bancos (Prosoft + Baixas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar cadastro compartilhado de bancos com importação local de planilhas Prosoft (`.csv`, `.xlsx`, `.xls`), busca/CRUD manual, vínculo opcional em baixas com reflexo nos relatórios `R3`/`R4` e suporte retrocompatível no backup/diagnóstico.

**Architecture:** Migração aditiva Dexie `version(2)` criando a store `bancos` (`acesso` como PK), parser puro client-side reaproveitando `xlsx` com fallback UTF-8/Windows-1252, serviço indexado espelhando `terceirosService`, snapshot opcional `bancoAcesso`/`bancoNomeSnapshot` na `Baixa`, e UI seguindo exatamente os tokens light/dark do ControlFin.

**Tech Stack:** React 18, TypeScript, Dexie (IndexedDB), SheetJS (`xlsx`), Tailwind CSS (semantic dark/light tokens), Lucide Icons, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-cadastro-bancos-design.md`

## Global Constraints

- 100% local e offline; zero novas dependências npm (reutilizar `xlsx`, `dexie`, `lucide-react` já instalados).
- Migração IndexedDB estritamente aditiva (`version(1)` intacta + `version(2)` adicionando `bancos`); preservar todos os dados existentes.
- Chave primária de banco é `acesso` (nomes de conta podem repetir entre acessos diferentes, ex.: múltiplos `Banco Bradesco S/A`).
- Seleção de banco em baixas é opcional; estornos preservam o snapshot do banco da baixa original.
- Backups v1 legados sem `data.bancos` devem continuar validando e restaurando sem erro nem perda acidental de bancos.
- UI segue tokens semânticos (`bg-canvas`, `bg-surface`, `bg-raised`, `text-ink`, `text-ink-2`, `text-ink-3`, `border-ink/...`, `text-accent-text`, `btn-primary`, `btn-secondary`, `field-control`, `surface-card`) e ícones `h-4 w-4 strokeWidth={1.5}`.
- Comandos no PowerShell 5.1 usam `;` ou `if ($LASTEXITCODE -eq 0)` (nunca `&&`).

## Review Focus

1. CSV do Prosoft em Windows-1252 com acentos (`Asaás`, `Itaú`, `Topázio`, `Caução`) ou delimitador `;` + BOM `\uFEFF` + vírgula dentro de aspas → preservado sem caracteres corrompidos (coberto na Task 1).
2. Reimportação Prosoft após edição manual, observação ou inativação → upsert preserva `ativo`, `observacoes`, `criadoEm` e `origem` existentes e não remove bancos fora do arquivo (coberto na Task 2).
3. Baixa com `bancoAcesso` inexistente é rejeitada; estorno de baixa cujo banco foi inativado depois continua funcionando e copia o snapshot (coberto na Task 3).
4. Relatórios `R3_PAGAS` / `R4_RECEBIDAS` com mistura de baixas com banco e sem banco mantêm contagem idêntica de colunas em `colunas`, linhas, subtotais e `linhaTotal` (coberto na Task 3).
5. Backup v1 legado (JSON sem `data.bancos`) passa na validação SHA-256 e restaura sem apagar `db.bancos` atual (coberto na Task 4).

---

### Task 1: Schema Dexie `v2`, tipos e parser Prosoft

**Files:**
- Modify: `src/types/domain.ts:1-84`
- Modify: `src/db/database.ts:1-38`
- Create: `src/utils/bancosProsoftParser.ts`
- Test: `tests/bancos.test.ts`

**Interfaces:**
- Consumes: `normalizeText` from `src/utils/normalize.ts`, `XLSX` from `xlsx`.
- Produces:
  - `OrigemBanco`, `Banco`, e campos opcionais `bancoAcesso?: string`, `bancoNomeSnapshot?: string` em `Baixa` (`src/types/domain.ts`).
  - `db.bancos: EntityTable<Banco, 'acesso'>` em `ControlFinDB` versão `2` (`src/db/database.ts`).
  - `BancoProsoftRow`, `BancoProsoftParseResult`, `parsePlanilhaBancosProsoft(buffer: ArrayBuffer, filename: string): BancoProsoftParseResult` (`src/utils/bancosProsoftParser.ts`).

- [ ] **Step 1: Write failing parser tests in `tests/bancos.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parsePlanilhaBancosProsoft } from '../src/utils/bancosProsoftParser';

describe('bancosProsoftParser', () => {
  it('parses Prosoft UTF-8 CSV with BOM, duplicate names across distinct Acesso codes and duplicate Acesso dedup', () => {
    const csv = [
      '\uFEFFAcesso,Nome da conta',
      '11040,BTG Pactual',
      '12421,Banco Asaás',
      '11053,Banco Bradesco S/A',
      '11043,Banco Bradesco S/A',
      '11040,"BTG Pactual, Conta Principal"',
      ',Sem acesso',
      '19999,',
    ].join('\r\n');
    const buf = new TextEncoder().encode(csv).buffer;
    const res = parsePlanilhaBancosProsoft(buf, 'bancos.csv');

    expect(res.registros).toEqual([
      { acesso: '11040', nomeConta: 'BTG Pactual, Conta Principal' },
      { acesso: '12421', nomeConta: 'Banco Asaás' },
      { acesso: '11053', nomeConta: 'Banco Bradesco S/A' },
      { acesso: '11043', nomeConta: 'Banco Bradesco S/A' },
    ]);
    expect(res.duplicadosNoArquivo).toBe(1);
    expect(res.erros).toHaveLength(2);
    expect(res.erros[0].linha).toBe(7);
    expect(res.erros[1].linha).toBe(8);
  });

  it('decodes Windows-1252 semicolon CSV preserving accents and parses XLSX', () => {
    // "Acesso;Nome da conta\r\n11836;Banco Itaú S/A\r\n11888;Tribanco - Caução\r\n" in Windows-1252 bytes
    const raw = 'Acesso;Nome da conta\r\n11836;Banco Ita\u00fa S/A\r\n11888;Tribanco - Cau\u00e7\u00e3o\r\n';
    const bytes = new Uint8Array([...raw].map((c) => c.charCodeAt(0)));
    const csvRes = parsePlanilhaBancosProsoft(bytes.buffer, 'prosoft.csv');
    expect(csvRes.registros).toEqual([
      { acesso: '11836', nomeConta: 'Banco Itaú S/A' },
      { acesso: '11888', nomeConta: 'Tribanco - Caução' },
    ]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Relatório Prosoft - Plano de Contas'],
      ['Acesso', 'Nome da conta'],
      [11040, 'BTG Pactual'],
      ['12437', 'Nubank'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Bancos');
    const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const xlsxRes = parsePlanilhaBancosProsoft(xlsxBuf, 'bancos.xlsx');
    expect(xlsxRes.registros).toEqual([
      { acesso: '11040', nomeConta: 'BTG Pactual' },
      { acesso: '12437', nomeConta: 'Nubank' },
    ]);
  });

  it('throws clear error when required Prosoft headers are missing', () => {
    const buf = new TextEncoder().encode('ColunaA,ColunaB\n1,Teste\n').buffer;
    expect(() => parsePlanilhaBancosProsoft(buf, 'invalido.csv')).toThrow(/Acesso.*Nome da conta/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/bancos.test.ts`
Expected: FAIL (cannot resolve `../src/utils/bancosProsoftParser`).

- [ ] **Step 3: Add `Banco`/`OrigemBanco` and `Baixa` optional fields to `src/types/domain.ts` and upgrade `ControlFinDB` to `version(2)` in `src/db/database.ts`**

- Em `src/types/domain.ts`: exportar `OrigemBanco = 'PROSOFT' | 'MANUAL'`, interface `Banco` conforme spec §2.1, e `bancoAcesso?: string; bancoNomeSnapshot?: string;` em `Baixa`.
- Em `src/db/database.ts`: adicionar `bancos!: EntityTable<Banco, 'acesso'>;` mantendo `version(1)` intacto e adicionando `version(2)` com todas as stores + `bancos: 'acesso, nomeNormalizado, *tokens, ativo, origem'`.

- [ ] **Step 4: Implement `parsePlanilhaBancosProsoft(buffer: ArrayBuffer, filename: string)` in `src/utils/bancosProsoftParser.ts`**

- Para `.csv`/`.txt`: tentar `new TextDecoder('utf-8', { fatal: true }).decode(buffer)` com fallback `new TextDecoder('windows-1252').decode(buffer)`, remover BOM `\uFEFF`, detectar separador (`;` se header tiver mais `;` fora de aspas que `,`, senão `,`), parsear CSV respeitando aspas duplas escapadas (`""`).
- Para `.xlsx`/`.xls` (ou outros): ler primeira aba com `XLSX.read(buffer, { type: 'array' })` e `XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })`.
- Procurar cabeçalho nas primeiras 10 linhas comparando `normalizeText(cell).toLowerCase()` contra os aliases da spec §3; deduplicar por `acesso` mantendo ordem da primeira aparição e sobrescrevendo o `nomeConta` com a última ocorrência.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/bancos.test.ts`
Expected: PASS (3/3).

- [ ] **Step 6: Commit**

```powershell
git add src/types/domain.ts src/db/database.ts src/utils/bancosProsoftParser.ts tests/bancos.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat: add Banco schema v2 and Prosoft spreadsheet parser" }
```

---

### Task 2: Serviço de Bancos (`bancosService.ts`)

**Files:**
- Create: `src/services/bancosService.ts`
- Test: `tests/bancos.test.ts`

**Interfaces:**
- Consumes: `db` (`src/db/database.ts`), `Banco`, `OrigemBanco` (`src/types/domain.ts`), `BancoProsoftRow` (`src/utils/bancosProsoftParser.ts`), `normalizeText`, `extractSearchTokens` (`src/utils/normalize.ts`).
- Produces:
  - `DuplicateBancoError` (with `readonly existing: Banco`)
  - `BancosImportInfo` (`{ arquivo: string; importados: number; novos: number; atualizados: number; totalErros: number; importadoEm: string }`)
  - `importarBancosProsoft(registros: BancoProsoftRow[], nomeArquivo: string, totalErros?: number): Promise<{ novos: number; atualizados: number; totalProcessados: number }>`
  - `salvarBancoManual(input: { acesso: string; nomeConta: string; observacoes?: string; modoEdicao?: boolean }): Promise<Banco>`
  - `alternarAtivoBanco(acesso: string): Promise<Banco>`
  - `buscarBancosIndexado(termo: string, limite?: number, apenasAtivos?: boolean): Promise<Banco[]>`
  - `listarBancosPaginado(pagina: number, tamanhoPagina?: number, termo?: string, incluirInativos?: boolean): Promise<{ itens: Banco[]; total: number }>`

- [ ] **Step 1: Add failing service tests to `tests/bancos.test.ts`**

Adicionar `describe('bancosService', ...)` com `beforeEach` limpando/abrindo `db` e 3 testes:
1. `imports Prosoft rows, updates existing names on reimport while preserving manual origin, notes, inactive flag and extra manual banks`:
   - Salvar banco manual `99001` (`Caixa Matriz`, obs `'Tesouraria'`) e `11040` (`BTG Antigo`, obs `'Conta principal'`), inativar `11040` via `alternarAtivoBanco('11040')`.
   - Importar `[{ acesso: '11040', nomeConta: 'BTG Pactual' }, { acesso: '12421', nomeConta: 'Banco Asaás' }]`.
   - Verificar `{ novos: 1, atualizados: 1, totalProcessados: 2 }`.
   - `db.bancos.get('11040')`: `nomeConta === 'BTG Pactual'`, `ativo === 0`, `observacoes === 'Conta principal'`, `origem === 'MANUAL'`.
   - `db.bancos.get('12421')`: `ativo === 1`, `origem === 'PROSOFT'`.
   - `db.bancos.get('99001')`: preservado.
   - `db.meta.get('bancosImportInfo')`: gravado com `arquivo`, `novos: 1`, `atualizados: 1`.
2. `rejects duplicate acesso on manual create with DuplicateBancoError and allows edit mode`:
   - Criar `11040`, tentar criar `11040` novamente sem `modoEdicao` → rejeita com `DuplicateBancoError` carregando `existing.acesso === '11040'`; salvar com `modoEdicao: true` atualiza `nomeConta`.
3. `searches indexed by acesso prefix and accent-insensitive name respecting apenasAtivos`:
   - Cadastrar `11836` (`Banco Itaú S/A`, ativo) e `11048` (`Banco Itau`, inativo).
   - `buscarBancosIndexado('itau', 10, true)` retorna só `11836`; `buscarBancosIndexado('110', 10, false)` retorna `11048`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/bancos.test.ts`
Expected: FAIL (cannot resolve `../src/services/bancosService`).

- [ ] **Step 3: Implement `src/services/bancosService.ts`**

Espelhar `terceirosService.ts` usando `db.transaction('rw', [db.bancos, db.meta], ...)` em `importarBancosProsoft`, `bulkGet` + `bulkPut`, e busca indexada por `acesso` exato/prefixo, `nomeNormalizado.startsWith` e `*tokens.startsWith` com filtro opcional `ativo === 1`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/bancos.test.ts`
Expected: PASS (6/6).

- [ ] **Step 5: Commit**

```powershell
git add src/services/bancosService.ts tests/bancos.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat: add bancosService with Prosoft upsert and indexed search" }
```

---

### Task 3: Vínculo opcional de banco em Baixas e Relatórios (`R3`/`R4`)

**Files:**
- Modify: `src/services/baixasService.ts:1-136`
- Modify: `src/services/relatoriosService.ts:330-418`
- Test: `tests/financeiro.test.ts`
- Test: `tests/excelAndReports.test.ts`

**Interfaces:**
- Consumes: `db.bancos` (`src/db/database.ts`), `Baixa` (`src/types/domain.ts`), `salvarBancoManual`, `alternarAtivoBanco` (`src/services/bancosService.ts`).
- Produces:
  - `RegistrarBaixaInput` com `bancoAcesso?: string` em `src/services/baixasService.ts`.
  - `R3_PAGAS` / `R4_RECEBIDAS` com coluna `'Banco'` e `item.codigoCtb = b.bancoAcesso || ''` em `src/services/relatoriosService.ts`.

- [ ] **Step 1: Add failing tests to `tests/financeiro.test.ts` and `tests/excelAndReports.test.ts`**

- Em `tests/financeiro.test.ts`: novo teste `links optional banco snapshot on baixa, rejects unknown banco and preserves snapshot on estorno even after banco is inactivated`:
  - Cadastrar banco `11040` (`BTG Pactual`), criar título + parcela.
  - Rejeitar `registrarBaixa` com `bancoAcesso: '99999'` (`/banco.*não encontrado/i`).
  - Registrar baixa parcial com `bancoAcesso: '11040'` e verificar histórico com `bancoAcesso === '11040'`, `bancoNomeSnapshot === 'BTG Pactual'`.
  - Inativar `11040` via `alternarAtivoBanco('11040')`, estornar a baixa e confirmar que o estorno manteve `bancoAcesso === '11040'` e `bancoNomeSnapshot === 'BTG Pactual'`.
  - Registrar nova baixa sem `bancoAcesso` e confirmar `bancoAcesso === undefined`.
- Em `tests/excelAndReports.test.ts`: novo teste `includes Banco column and codigoCtb in R3_PAGAS/R4_RECEBIDAS with consistent column counts`:
  - Criar banco `11040` (`BTG Pactual`), registrar uma baixa `PAGAR` com `bancoAcesso: '11040'` e outra sem banco.
  - Gerar `R3_PAGAS`: `colunas` contém `'Banco'`; todas as linhas (detalhe, subtotais e `linhaTotal`) têm `celulas.length === colunas.length`; linha com banco exibe `'11040 — BTG Pactual'` e `gruposFornecedores[0].itens` tem `codigoCtb === '11040'` na primeira baixa e `''` na segunda.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/financeiro.test.ts tests/excelAndReports.test.ts`
Expected: FAIL (`bancoAcesso` não salvo / coluna `Banco` ausente).

- [ ] **Step 3: Update `src/services/baixasService.ts` and `src/services/relatoriosService.ts`**

- `baixasService.ts`: adicionar `bancoAcesso?: string` em `RegistrarBaixaInput`; incluir `db.bancos` na transação `rw` de `registrarBaixa`; quando `input.bancoAcesso?.trim()` presente, validar existência em `db.bancos.get` e salvar `bancoAcesso` + `bancoNomeSnapshot`; em `estornarBaixa`, copiar `bancoAcesso` e `bancoNomeSnapshot` de `original`.
- `relatoriosService.ts` (`R3_PAGAS` / `R4_RECEBIDAS`): preencher `item.codigoCtb = b.bancoAcesso || ''`; incluir coluna `'Banco'` após `'Data Operação'` com valor `b.bancoAcesso ? `${b.bancoAcesso} — ${b.bancoNomeSnapshot || ''}`.trim() : ''`, ajustando o índice correspondente nas linhas de subtotal e `linhaTotal`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/financeiro.test.ts tests/excelAndReports.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/services/baixasService.ts src/services/relatoriosService.ts tests/financeiro.test.ts tests/excelAndReports.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat: link optional bank account on baixas and R3/R4 reports" }
```

---

### Task 4: Backup retrocompatível e Diagnóstico

**Files:**
- Modify: `src/services/backupService.ts:1-274`
- Modify: `src/pages/BackupPage.tsx:70-125,172-180`
- Modify: `src/pages/DiagnosticoPage.tsx:13-24,163-180`
- Test: `tests/backup.test.ts`

**Interfaces:**
- Consumes: `db.bancos` (`src/db/database.ts`), `Banco` (`src/types/domain.ts`), `salvarBancoManual` (`src/services/bancosService.ts`).
- Produces:
  - `BackupData.bancos?: Banco[]` e `BackupResumo.bancos: number` em `src/services/backupService.ts`.

- [ ] **Step 1: Update `tests/backup.test.ts` with failing bank backup + legacy v1 compatibility assertions**

- No teste existente: salvar banco `11040` (`BTG Pactual`), verificar `exported.resumo.bancos === 1`, `rapido.resumo.bancos === 1`, restaurar e confirmar `db.bancos.count() === 1`, e reverter ponto automático confirmando reversão de `db.bancos`.
- Novo teste `validates and restores legacy v1 backup without bancos field without erasing existing bancos`:
  - Montar payload v1 sem a chave `bancos` em `data` + checksum SHA-256 válido via `crypto.subtle.digest`, pré-popular `db.bancos` com `11040`, validar (`ok === true`) e restaurar → confirmar `db.bancos.get('11040')` preservado.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/backup.test.ts`
Expected: FAIL (`resumo.bancos` undefined).

- [ ] **Step 3: Update `src/services/backupService.ts`, `src/pages/BackupPage.tsx`, and `src/pages/DiagnosticoPage.tsx`**

- `backupService.ts`: incluir `bancos?: Banco[]` em `BackupData`, `bancos: number` em `BackupResumo`; coletar `db.bancos.toArray()` em `coletarDados` (tanto `COMPLETO` quanto `RAPIDO`); em `validarArquivoBackup`, aceitar `d.bancos === undefined || Array.isArray(d.bancos)`; em `restaurarBackup` e `reverterPontoRestauracao`, incluir `db.bancos` na transação `rw`, limpando e gravando `bancos` somente quando `Array.isArray(bancos)`.
- `BackupPage.tsx`: incluir `Bancos: ${resumo.bancos}` nas mensagens de exportação/restauração e atualizar breve texto descritivo do backup rápido.
- `DiagnosticoPage.tsx`: adicionar `db.bancos.count()` em `counts` e `<Stat label="Bancos" val={counts.bancos} />` (grid `sm:grid-cols-6`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/backup.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/services/backupService.ts src/pages/BackupPage.tsx src/pages/DiagnosticoPage.tsx tests/backup.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat: include bancos in backup/restore with v1 backwards compatibility" }
```

---

### Task 5: Interface (`BancoCombobox`, `BancosPage`, `BaixasPage`, Navegação) e verificação final

**Files:**
- Create: `src/components/ui/BancoCombobox.tsx`
- Create: `src/pages/BancosPage.tsx`
- Modify: `src/pages/BaixasPage.tsx:1-160,331-505`
- Modify: `src/components/layout/AppShell.tsx:1-65`
- Modify: `src/App.tsx:1-127`
- Test: `tests/components.test.tsx`

**Interfaces:**
- Consumes: `parsePlanilhaBancosProsoft` (`src/utils/bancosProsoftParser.ts`), `importarBancosProsoft`, `salvarBancoManual`, `alternarAtivoBanco`, `buscarBancosIndexado`, `listarBancosPaginado`, `DuplicateBancoError`, `BancosImportInfo` (`src/services/bancosService.ts`), `registrarBaixa` (`src/services/baixasService.ts`).
- Produces: `BancoCombobox`, `BancosPage`, rota `'bancos'` em `AppRoute`.

- [ ] **Step 1: Add failing `BancoCombobox` test to `tests/components.test.tsx`**

- Novo teste `selects active bank via keyboard navigation on BancoCombobox and hides inactive banks`:
  - Cadastrar `11040` (`BTG Pactual`, ativo) e `11048` (`Banco Itau`, inativo via `alternarAtivoBanco`).
  - Renderizar `<BancoCombobox value={null} onSelect={onSelect} />`, focar input `/buscar por acesso ou nome/i`, digitar `'1104'`, verificar `BTG Pactual` visível e `Banco Itau` ausente, pressionar `ArrowDown` + `Enter`, confirmar `onSelect` chamado com `acesso: '11040'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/components.test.tsx`
Expected: FAIL (cannot resolve `../src/components/ui/BancoCombobox`).

- [ ] **Step 3: Implement `src/components/ui/BancoCombobox.tsx` and `src/pages/BancosPage.tsx`**

- `BancoCombobox.tsx`: espelhar `TerceiroCombobox.tsx` (debounce 90ms, teclado `ArrowDown`/`ArrowUp`/`Enter`/`Escape`, botão limpar, tokens light/dark, placeholder `'Buscar por acesso ou nome do banco'`), chamando `buscarBancosIndexado(searchText, 25, true)` e exibindo `${item.acesso} — ${item.nomeConta}`.
- `BancosPage.tsx`: espelhar `TerceirosPage.tsx` com tokens light/dark:
  - Card de importação Prosoft (`.csv,.xlsx,.xls`) chamando `parsePlanilhaBancosProsoft` + `importarBancosProsoft` + `logSistema`, mostrando última importação (`bancosImportInfo`) e detalhes de erros/duplicados no arquivo se houver.
  - Form manual (`Acesso *`, `Nome da conta *`, `Observações`) com detecção de `DuplicateBancoError` e botão `Editar existente`.
  - Busca instantânea por `Acesso` ou nome, checkbox `Mostrar inativos`, paginação (`Pagination`), e botões `Editar` e `Inativar`/`Ativar` por linha.

- [ ] **Step 4: Wire `BancoCombobox` into `src/pages/BaixasPage.tsx` and route `'bancos'` into `AppShell.tsx` and `App.tsx`**

- `BaixasPage.tsx`: adicionar estado `bancoSelecionado: Banco | null` (zerado ao abrir modal de baixa e ao trocar de empresa), renderizar `<BancoCombobox />` opcional no modal de baixa enviando `bancoAcesso: bancoSelecionado?.acesso` para `registrarBaixa`, e adicionar coluna/linha exibindo `Banco` (`${b.bancoAcesso} — ${b.bancoNomeSnapshot}`) no modal de histórico da parcela.
- `AppShell.tsx`: adicionar `'bancos'` em `AppRoute` e item `{ id: 'bancos', label: 'Cadastro de bancos', icon: Landmark }` em `Base e segurança` logo abaixo de `Cadastro de terceiros`.
- `App.tsx`: renderizar `{route === 'bancos' && <BancosPage />}`.

- [ ] **Step 5: Run full verification suite and production PWA build**

Run:
```powershell
npx tsc -b; if ($LASTEXITCODE -eq 0) { npm test }; if ($LASTEXITCODE -eq 0) { npm run build }
```
Expected: `0` erros TypeScript, todos os testes Vitest passando (`9` arquivos de teste), `dist/sw.js` e `dist/manifest.webmanifest` gerados sem erro.

- [ ] **Step 6: Commit**

```powershell
git add src/components/ui/BancoCombobox.tsx src/pages/BancosPage.tsx src/pages/BaixasPage.tsx src/components/layout/AppShell.tsx src/App.tsx tests/components.test.tsx; if ($LASTEXITCODE -eq 0) { git commit -m "feat: add BancosPage, BancoCombobox, and bank selection in Baixas" }
```
