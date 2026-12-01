# Spec — Cadastro de Bancos (Importação Prosoft + Vínculo em Baixas)

**Data:** 2026-12-01  
**Escopo:** ControlFin PWA (100% Local-First / IndexedDB)

## 1. Objetivo e Restrições

Permitir cadastrar e importar localmente bancos/contas bancárias a partir da planilha gerada pelo sistema Prosoft (`Acesso`, `Nome da conta`), de forma compartilhada entre todas as empresas (mesmo modelo de `Cadastro de terceiros`), e vincular opcionalmente o banco nas baixas de pagamentos e recebimentos.

- **100% local e offline:** nenhum dado sai da máquina; sem novas dependências npm (reutiliza `xlsx` e `dexie` já instalados).
- **Migração segura:** banco de produção já possui registros (incluindo ~167k terceiros); atualização de schema deve ser estritamente aditiva (`version(2)`).
- **Compatibilidade retroativa:** backups v1 antigos sem a lista `bancos` devem continuar validando e restaurando normalmente.
- **Múltiplos acessos por banco:** nomes de conta podem se repetir (ex.: vários `Banco Bradesco S/A` com códigos `Acesso` distintos `11053`, `11043`, `11044`); a chave única é `acesso`.

## 2. Modelo de Dados e Migração (`IndexedDB`)

### 2.1 Tipos (`src/types/domain.ts`)
- Novo tipo: `export type OrigemBanco = 'PROSOFT' | 'MANUAL';`
- Nova interface `Banco`:
  ```ts
  export interface Banco {
    acesso: string;
    nomeConta: string;
    nomeNormalizado: string;
    tokens: string[];
    ativo: 0 | 1;
    observacoes?: string;
    origem: OrigemBanco;
    criadoEm: string;
    atualizadoEm: string;
  }
  ```
- Extensão em `Baixa` (campos opcionais):
  ```ts
  bancoAcesso?: string;
  bancoNomeSnapshot?: string;
  ```

### 2.2 Dexie Schema (`src/db/database.ts`)
- Manter `this.version(1).stores(...)` inalterado.
- Adicionar `bancos!: EntityTable<Banco, 'acesso'>;` em `ControlFinDB`.
- Adicionar `this.version(2).stores(...)` repetindo todas as 7 stores existentes sem mudança de índices e incluindo:
  ```ts
  bancos: 'acesso, nomeNormalizado, *tokens, ativo, origem',
  ```

## 3. Parser da Planilha Prosoft (`src/utils/bancosProsoftParser.ts`)

Função pura `parsePlanilhaBancosProsoft(buffer: ArrayBuffer, filename: string)` retornando:
- `registros: Array<{ acesso: string; nomeConta: string }>` (deduplicados por `acesso` dentro do arquivo; última ocorrência prevalece com aviso na contagem de duplicados no arquivo)
- `erros: Array<{ linha: number; motivo: string }>`
- `totalLinhasLidas: number`
- `duplicadosNoArquivo: number`

Regras de leitura:
1. **Arquivos `.csv` / `.txt`:**
   - Decodificar com `new TextDecoder('utf-8', { fatal: true })`; em caso de erro de sequência UTF-8, decodificar com `new TextDecoder('windows-1252')` (preservando acentuação exportada pelo Prosoft no Windows, como `Asaás`, `Itaú`, `Topázio`, `Triângulo`, `Bancária`). Remover BOM (`\uFEFF`) se presente.
   - Detectar delimitador na linha de cabeçalho (`;` vs `,`) respeitando campos entre aspas.
2. **Arquivos `.xlsx` / `.xls`:**
   - Ler a primeira aba com `XLSX.read(buffer, { type: 'array' })` e `XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })`.
3. **Detecção de cabeçalho (primeiras 10 linhas):**
   - Coluna `Acesso`: cabeçalho normalizado (sem acento, minúsculo) em `['acesso', 'codigo', 'cod', 'cod acesso', 'codigo acesso', 'conta acesso']`.
   - Coluna `Nome da conta`: cabeçalho normalizado em `['nome da conta', 'nome conta', 'nome', 'descricao', 'banco', 'conta']`.
   - Se ambas as colunas não forem encontradas, lançar erro explícito informando o formato esperado (`Acesso` e `Nome da conta`).
4. **Validação por linha:**
   - Ignorar linhas totalmente vazias.
   - Normalizar `acesso = String(val).trim()` e `nomeConta = String(val).trim().replace(/\s+/g, ' ')`.
   - Se `acesso` vazio ou `nomeConta` vazio, registrar em `erros` com número da linha (1-based) e continuar processando as demais linhas.

## 4. Serviço de Bancos (`src/services/bancosService.ts`)

- `DuplicateBancoError`: lançada no cadastro manual quando `acesso` já existe (carrega `existing: Banco` para oferecer abertura imediata em edição).
- `importarBancosProsoft(registros, nomeArquivo, totalErros = 0)`:
  - Em transação `rw` sobre `[db.bancos, db.meta]`:
    - Busca existentes com `db.bancos.bulkGet(acessos)`.
    - Faz upsert com `db.bancos.bulkPut(...)`:
      - Se já existia: atualiza `nomeConta`, `nomeNormalizado`, `tokens`, `atualizadoEm`; **preserva** `criadoEm`, `ativo`, `observacoes` e `origem` existentes.
      - Se novo: cria com `ativo: 1`, `origem: 'PROSOFT'`.
      - Nunca apaga bancos existentes que não estejam no arquivo.
    - Grava `db.meta.put({ chave: 'bancosImportInfo', valor: { arquivo: nomeArquivo, importados: registros.length, atualizados, novos, totalErros, importadoEm } })`.
  - Retorna `{ novos, atualizados, totalProcessados }`.
- `salvarBancoManual(input)`: valida `acesso` e `nomeConta` obrigatórios; bloqueia `acesso` duplicado fora do `modoEdicao`; persiste via `db.bancos.put`.
- `alternarAtivoBanco(acesso)`: alterna `ativo` entre `1` e `0`.
- `buscarBancosIndexado(termo, limite = 30, apenasAtivos = true)`: busca por código `acesso` exato/prefixo, prefixo de `nomeNormalizado` e tokens multi-entrada (`*tokens`), filtrando por `ativo === 1` quando `apenasAtivos` for verdadeiro.
- `listarBancosPaginado(pagina, tamanhoPagina, termo, incluirInativos)`: listagem paginada ordenada por `acesso`.

## 5. Vínculo nas Baixas e Relatórios

### 5.1 `src/services/baixasService.ts`
- `RegistrarBaixaInput`: adiciona `bancoAcesso?: string`.
- Em `registrarBaixa`:
  - Transação `rw` inclui `[db.parcelas, db.baixas, db.bancos]`.
  - Se `input.bancoAcesso?.trim()` for informado: busca o banco em `db.bancos.get(acesso)`; se não existir, lança erro `'Banco selecionado não encontrado no cadastro.'`; grava `bancoAcesso: banco.acesso` e `bancoNomeSnapshot: banco.nomeConta` na `Baixa`.
  - Se não informado (pagamento em caixa/dinheiro ou sem banco): ambos ficam `undefined`.
- Em `estornarBaixa`:
  - O lançamento de estorno copia `bancoAcesso: original.bancoAcesso` e `bancoNomeSnapshot: original.bancoNomeSnapshot` para manter trilha auditável.

### 5.2 `src/services/relatoriosService.ts`
- Nos relatórios `R3_PAGAS` (Duplicatas Pagas) e `R4_RECEBIDAS` (Devoluções Recebidas):
  - `item.codigoCtb`: preenchido com `b.bancoAcesso || ''` (usado no modelo PDF contábil).
  - Tabela detalhada e exportação Excel: adiciona coluna `'Banco'` (entre `'Data Operação'` e `'Valor Baixado (R$)'`), exibindo `b.bancoAcesso ? `${b.bancoAcesso} — ${b.bancoNomeSnapshot || ''}` : ''`, alinhando também linhas de subtotal e `linhaTotal`.

## 6. Interface e Navegação

- **Navegação (`AppShell.tsx` / `App.tsx`):**
  - `AppRoute` ganha `'bancos'`.
  - Grupo `Base e segurança` recebe `Cadastro de bancos` (ícone `Landmark`, `strokeWidth={1.5}`) logo abaixo de `Cadastro de terceiros`.
- **`src/pages/BancosPage.tsx`:**
  - Segue estrutura e tokens light/dark de `TerceirosPage.tsx`:
    - Cabeçalho com total de bancos cadastrados (e ativos).
    - Card superior **Importar planilha de bancos (Prosoft)** aceitando `.csv,.xlsx,.xls`, mostrando resumo da última importação (`bancosImportInfo`) e feedback de novos/atualizados/erros.
    - Formulário de cadastro/edição manual (`Acesso *`, `Nome da conta *`, `Observações`) com detecção de duplicidade oferecendo botão `Editar existente`.
    - Tabela paginada com busca instantânea por `Acesso` ou nome, toggle `Mostrar inativos`, ações `Editar` e `Ativar/Inativar`.
- **`src/components/ui/BancoCombobox.tsx`:**
  - Combobox acessível (navegação por teclado `ArrowDown`/`ArrowUp`/`Enter`/`Escape`, botão limpar, tokens light/dark), espelhando `TerceiroCombobox.tsx` e buscando em `buscarBancosIndexado(termo, 25, true)`.
- **`src/pages/BaixasPage.tsx`:**
  - Modal de baixa inclui campo opcional `Banco / Conta (opcional)` com `BancoCombobox` (limpo ao abrir o modal).
  - Modal de histórico da parcela exibe `Banco: <acesso> — <nome>` em cada movimentação que tiver banco vinculado.

## 7. Backup e Diagnóstico

- **`src/services/backupService.ts`:**
  - `BackupData`: adiciona `bancos?: Banco[]` (sempre populado ao exportar com `db.bancos.toArray()`, nos modos `COMPLETO` e `RAPIDO`).
  - `BackupResumo`: adiciona `bancos: number`.
  - `validarArquivoBackup`: aceita `d.bancos === undefined || Array.isArray(d.bancos)` (retrocompatível com backups v1 anteriores).
  - `restaurarBackup` e `reverterPontoRestauracao`: incluem `db.bancos` na transação `rw`. Em backups que contêm o array `bancos`, executam `db.bancos.clear()` e `db.bancos.bulkPut(bancos)`; em backups v1 legados sem a propriedade `bancos`, preservam `db.bancos` intacto para evitar perda acidental.
- **`src/pages/BackupPage.tsx` e `src/pages/DiagnosticoPage.tsx`:**
  - Exibir contagem de `bancos` no resumo de backup/restauração e no painel de diagnóstico local.

## 8. Critérios de Verificação

- Testes automatizados (`Vitest`):
  1. `tests/bancos.test.ts`: parser Prosoft (CSV UTF-8 com amostra real, CSV Windows-1252 com `;`, XLSX, duplicados no arquivo, linhas inválidas, cabeçalho ausente), `importarBancosProsoft` (upsert preservando manuais/observações/inativos), `salvarBancoManual` (duplicidade + edição), `buscarBancosIndexado` (por acesso e nome sem acento, respeitando `apenasAtivos`).
  2. `tests/financeiro.test.ts`: registrar baixa com banco (snapshot salvo), baixa sem banco (permitida), baixa com banco inexistente (rejeitada), estorno copiando snapshot do banco.
  3. `tests/excelAndReports.test.ts`: `R3_PAGAS` preenchendo coluna `Banco` e `item.codigoCtb`.
  4. `tests/backup.test.ts`: export/restore incluindo `bancos` + restauração de backup legado sem campo `bancos` sem erro.
  5. `tests/components.test.tsx`: seleção via teclado em `BancoCombobox`.
- `npx tsc -b`, `npm test` e `npm run build` com zero erros.
