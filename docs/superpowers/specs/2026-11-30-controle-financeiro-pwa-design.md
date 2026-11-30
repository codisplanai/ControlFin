# Especificação de Design — Controle Financeiro Multiempresas (PWA Local-First)

**Data:** 30/11/2026  
**Idioma da Interface:** Português do Brasil (`pt-BR`)  
**Distribuição:** WebApp PWA estático (Vercel / HTTPS) com funcionamento 100% offline e processamento exclusivamente client-side.

---

## 1. Visão Geral e Restrições Não-Funcionais

O **Controle Financeiro Multiempresas** é um PWA Local-First para escritórios de contabilidade controlarem **Duplicatas a Pagar**, **Devoluções a Receber**, **Baixas Parciais/Totais e Estornos**, **Terceiros (Fornecedores)**, **Empresas**, **Importação/Exportação Excel (`.xlsx`)**, **Relatórios Financeiros** e **Backup/Restauração JSON**.

### Restrições Arquiteturais Obrigatórias
- **Zero tráfego de dados contábeis:** nenhum dado de empresa, fornecedor, NF, parcela, baixa ou arquivo (`.pdf`, `.xlsx`, `.json`) sai da máquina do usuário.
- **Privacidade do PDF inicial:** `cadtercsimples.pdf` permanece apenas no computador do usuário, listado no `.gitignore` e fora do bundle de build/deploy.
- **Precisão financeira:** todo valor monetário é armazenado e calculado exclusivamente em **centavos inteiros** (`number` inteiro). Proibido aritmética de ponto flutuante em somas, divisões ou saldos.
- **Compatibilidade de hardware:** projetado para estações Windows 10 32-bit, Dual-Core e 3 GB de RAM — paginação estrita (50 registros por página), buscas indexadas no IndexedDB (sem carregar 167k fornecedores na RAM/DOM) e tarefas pesadas (PDF, Excel, Backup) em **Web Workers** dedicados.
- **Offline e Zero CDNs:** fontes, ícones, `pdf.worker.mjs`, SheetJS e assets estáticos empacotados localmente e pré-cacheados pelo Service Worker (`Cache-First`). Eliminação estrutural de erros `"Failed to fetch"`.
- **Trava anti-duplicidade de cliques:** todos os botões de gravação/confirmação usam estado `isSubmitting` para impedir envios duplicados.

### Stack Tecnológica
- **Frontend:** Vite + React 18 + TypeScript + Tailwind CSS + `lucide-react`
- **Banco Local:** Dexie.js + `dexie-react-hooks` (`useLiveQuery`) sobre `IndexedDB`
- **PWA:** `vite-plugin-pwa` (Workbox `generateSW`, `display: "standalone"`, `Cache-First`)
- **Arquivos locais:** `pdfjs-dist` (em Web Worker) e `xlsx` / SheetJS (em Web Worker)
- **Testes:** Vitest + `fake-indexeddb` + Playwright/browser check em build `vite preview`

---

## 2. Schema IndexedDB (`ControlFinDB`, Versão 1)

Atualizações de código/Service Worker preservam integralmente o `IndexedDB`. Migrações futuras incrementam a versão do Dexie sem apagar stores existentes.

### 2.1. `empresas`
- **Chave primária:** `id` (UUID v4)
- **Índices:** `id, &codigo, razaoSocial, ativo`
- **Campos:**
  - `id: string`
  - `codigo: string` (único, ex: `'001'`, `'DESING'`)
  - `razaoSocial: string`
  - `cnpj?: string`
  - `ativo: 0 | 1`
  - `criadoEm: string` (ISO)
  - `atualizadoEm: string` (ISO)

### 2.2. `terceiros` (compartilhado entre empresas)
- **Chave primária:** `codigo` (string preservando zeros à esquerda, ex: `'018901'`)
- **Índices:** `codigo, documentoLimpo, nomeNormalizado, *tokens, origem`
- **Campos:**
  - `codigo: string`
  - `documentoOriginal: string` (preservado verbatim do PDF/cadastro)
  - `documentoLimpo: string` (apenas dígitos `0-9`, para busca sem máscara)
  - `razaoSocial: string` (aceita `''` quando ausente no PDF)
  - `nomeNormalizado: string` (uppercase ASCII sem acentos)
  - `tokens: string[]` (até 4 palavras úteis com `>= 3` caracteres, removendo stopwords `LTDA`, `EIRELI`, `EPP`, `CIA`, `COM`, `IND`, `SERV`, `DOS`, `DAS`, `COMERCIO`, `SERVICOS`, `TERCEIRO`, `IMPORTADO`, `PELO`, `SINTEGRA`)
  - `telefone?: string`
  - `observacoes?: string`
  - `origem: 'PDF' | 'MANUAL' | 'EXCEL'`
  - `criadoEm: string`
  - `atualizadoEm: string`

### 2.3. `titulos` (unifica Duplicatas a Pagar e Devoluções a Receber)
- **Chave primária:** `id` (UUID v4)
- **Índices:** `id, empresaId, [empresaId+tipo], [empresaId+tipo+terceiroCodigo+numeroNf], terceiroCodigo, status`
- **Campos:**
  - `id: string`
  - `empresaId: string` (`''` exclusivamente para lançamentos legados sem vínculo, visíveis em "Lançamentos anteriores")
  - `tipo: 'PAGAR' | 'RECEBER'`
  - `terceiroCodigo: string`
  - `terceiroNomeSnapshot: string`
  - `terceiroDocSnapshot: string`
  - `dataEmissao: string` (`YYYY-MM-DD`)
  - `numeroNf: string`
  - `valorTotalCentavos: number` (inteiro `> 0`)
  - `qtdParcelas: number` (inteiro `>= 1`)
  - `observacoes?: string`
  - `status: 'ATIVO' | 'CANCELADO'`
  - `origem: 'MANUAL' | 'EXCEL'`
  - `canceladoEm?: string`
  - `canceladoMotivo?: string`
  - `criadoEm: string`
  - `atualizadoEm: string`

### 2.4. `parcelas`
- **Chave primária:** `id` (UUID v4)
- **Índices:** `id, tituloId, empresaId, [empresaId+tipo], [empresaId+tipo+status], [empresaId+vencimento], [empresaId+terceiroCodigo], status`
- **Campos:**
  - `id: string`
  - `tituloId: string`
  - `empresaId: string`
  - `tipo: 'PAGAR' | 'RECEBER'`
  - `terceiroCodigo: string`
  - `numeroFatura: string` (ex: `'001/003'`)
  - `ordem: number` (`1..N`)
  - `vencimento: string` (`YYYY-MM-DD`)
  - `valorCentavos: number` (inteiro `> 0`)
  - `valorBaixadoCentavos: number` (inteiro `>= 0`)
  - `saldoCentavos: number` (inteiro `>= 0`)
  - `status: 'ABERTA' | 'PARCIAL' | 'QUITADA' | 'CANCELADA'`
  - `criadoEm: string`
  - `atualizadoEm: string`

### 2.5. `baixas` (ledger imutável)
- **Chave primária:** `id` (UUID v4)
- **Índices:** `id, parcelaId, tituloId, empresaId, [empresaId+tipo+dataOperacao], dataOperacao`
- **Campos:**
  - `id: string`
  - `parcelaId: string`
  - `tituloId: string`
  - `empresaId: string`
  - `tipo: 'PAGAR' | 'RECEBER'`
  - `dataOperacao: string` (`YYYY-MM-DD`)
  - `valorCentavos: number` (inteiro `> 0`)
  - `tipoOperacao: 'BAIXA' | 'ESTORNO' | 'AJUSTE'`
  - `referenciaBaixaId?: string` (preenchido quando `tipoOperacao === 'ESTORNO'`)
  - `estornada: 0 | 1` (marcado `1` na baixa original após estorno)
  - `observacao?: string`
  - `criadoEm: string`

### 2.6. `logs_sistema` e `meta`
- `logs_sistema`: `++id, nivel, modulo, criadoEm` (`nivel: 'INFO' | 'WARN' | 'ERROR'`, `modulo: string`, `mensagem: string`, `detalhes?: string`).
- `meta`: PK `chave` (`empresaAtivaId`, `ultimoBackupEm`, `pdfImportInfo`, `pontoRestauracaoAuto`).

---

## 3. Regras Contábeis, Matemática em Centavos e Isolamento

1. **Parsing e Formatação Monetária (`pt-BR`):**
   - Entrada aceita strings como `"R$ 2.500,00"`, `"2500,00"`, `"2500.00"` ou números convertidos por parsing decimal de string sem erros binários de float (`"19.99"` -> `1999`).
   - Exibição sempre no padrão `R$ 1.234,56`.
2. **Geração e Validação de Parcelas:**
   - Divisão de `total` em `N` parcelas: `base = Math.floor(total / N)`, resto `total - base * N` somado à última parcela (`ordem === N`).
   - Gravação bloqueada se `sum(parcelas.valorCentavos) !== titulo.valorTotalCentavos` ou se houver parcela `<= 0`.
3. **Baixas, Ajustes e Estornos:**
   - Bloqueia `BAIXA` se `valorCentavos > saldoCentavos`.
   - Permite exceder `saldoCentavos` somente com operação explícita de **Ajuste** (`tipoOperacao: 'AJUSTE'`) e `observacao` obrigatória.
   - Recálculo atômico da parcela: soma dos registros em `baixas` da parcela onde `(tipoOperacao === 'BAIXA' || tipoOperacao === 'AJUSTE') && estornada === 0`.
     - `valorBaixadoCentavos = somaAtiva`
     - `saldoCentavos = Math.max(0, valorCentavos - valorBaixadoCentavos)`
     - `status`: `0` baixado -> `'ABERTA'`; `0 < valorBaixadoCentavos < valorCentavos` -> `'PARCIAL'`; `valorBaixadoCentavos >= valorCentavos` -> `'QUITADA'`.
   - Rótulos na UI:
     - `PAGAR`: `Aberta`, `Parcialmente paga`, `Quitada`, `Cancelada`.
     - `RECEBER`: `Aberta`, `Parcialmente recebida`, `Recebida / Quitada`, `Cancelada`.
   - Estorno: cria novo registro `tipoOperacao: 'ESTORNO'` com `referenciaBaixaId` e `valorCentavos` da baixa original, marca a baixa original com `estornada = 1`, e recalcula a parcela na mesma transação Dexie. O histórico nunca é removido.
4. **Edição, Cancelamento e Proteção contra Exclusão Silenciosa:**
   - Títulos e suas parcelas só podem ser editados livremente (incluindo vencimentos e valores) ou excluídos quando não existe nenhuma baixa vinculada (`baixas.where('tituloId').equals(id).count() === 0`).
   - Existindo qualquer baixa (mesmo estornada), a exclusão física e alteração de parcelas ficam bloqueadas; o usuário deve estornar baixas ativas e/ou usar **Cancelar Lançamento** (com motivo e confirmação explícita).
5. **Isolamento Multiempresas:**
   - Todas as telas operacionais filtram por `empresaId === empresaAtivaId`.
   - Mesmo fornecedor e mesmo `numeroNf` em empresas distintas (ex: DESING e MERCADÃO) são válidos e não geram conflito.
   - Lançamentos com `empresaId === ''` aparecem exclusivamente na aba **"Lançamentos anteriores"** dentro de Empresas para vinculação à empresa correta.

---

## 4. Parser Local de `cadtercsimples.pdf` e Busca Indexada de Terceiros

### Estrutura Real Verificada (`cadtercsimples.pdf`)
- **2.653 páginas A4** (`595 x 841`), **167.122 registros**, **0 códigos duplicados**, **806 registros sem Razão Social**, **167.090 CNPJs**, **22 CPFs** e **10 documentos fora do padrão/truncados** (ex: `00.000.000/00-1-91`, `03.812.175/0001-9`).
- Colunas por coordenada X:
  - `x < 80`: `Código` (aprox. `x=42`)
  - `80 <= x < 180`: `CNPJ/CPF/Livre` (aprox. `x=87`)
  - `180 <= x < 440`: `Razão Social/Nome` (aprox. `x=186`)
  - `x >= 440`: `Telefone` (aprox. `x=445/481`)
- Cabeçalho em `topY < 60` e número da página em `topY > 815`.

### Arquitetura do Parser e Busca
- Execução em **Web Worker** dedicado com `pdfjs-dist` local (`pdf.worker.mjs` empacotado no build).
- Converte coordenada Y (`topY = viewport.height - transform[5]`), agrupa textos na mesma faixa Y (`Math.round(topY / 2) * 2`), ignora `topY < 60` e `topY > 815`.
- Não descarta registros por documento fora do padrão nem por razão social vazia; preserva `documentoOriginal` e extrai `documentoLimpo`.
- Chama `page.cleanup()` ao término de cada página, grava lotes de **2.000** terceiros via `db.terceiros.bulkPut(...)` e emite progresso (`paginaAtual`, `totalPaginas`, `importados`, `semNome`) com suporte a cancelamento.
- Busca instantânea (`< 20ms`): consulta indexada por prefixo em `codigo`, `documentoLimpo` (quando o termo contém dígitos), `nomeNormalizado` e `tokens`, retornando até 30 resultados deduplicados sem carregar o banco em memória.
- Cadastro manual verifica duplicidade por `codigo` exato ou `documentoLimpo` não vazio e oferece atalho direto para abrir/editar o cadastro existente.

---

## 5. Importação Excel de Devoluções & Relatórios Locais (`.xlsx`)

### Importação Local de Devoluções (`excel.worker.ts`)
- Colunas esperadas (matching tolerante a acentos, caixa e espaços):
  `Código fornecedor | CNPJ | Data NF | Número NF | Valor NF | Fatura | Vencimento | Valor parcela`
- Aceita datas `DD/MM/AAAA`, ISO `YYYY-MM-DD` e seriais numéricos do Excel; aceita valores `2500,00`, `2.500,00`, `R$ 2.500,00` e números.
- Fluxo obrigatório:
  1. Exige empresa selecionada antes de processar.
  2. Agrupa linhas por `(terceiro/doc + numeroNf)` reconhecendo NFs multi-fatura.
  3. Localiza fornecedor no `IndexedDB` por `codigo` ou `documentoLimpo`.
  4. Classifica cada grupo/linha na prévia visual:
     - `OK`
     - `FORNECEDOR_NAO_CADASTRADO` (permite cadastrar o terceiro via modal inline sem perder a prévia carregada e revalida automaticamente)
     - `DUPLICADA` (conflito em `[empresaId+'RECEBER'+terceiroCodigo+numeroNf]` + mesma `numeroFatura`)
     - `ERRO` (soma das parcelas diverge do `Valor NF`, data inválida ou valor `<= 0`)
  5. Confirmação grava apenas itens `OK` sem apagar/sobrescrever lançamentos anteriores e exibe resumo final (`importados`, `ignorados/duplicados`, `erros`).
- Disponibiliza botão **Baixar modelo `.xlsx`** no próprio app e arquivo `docs/modelo-devolucoes.xlsx` no repositório.

### 6 Relatórios Financeiros + Exportação `.xlsx`
Filtros: empresa ativa (ou checkbox explícito **"Relatório consolidado (todas as empresas)"**), fornecedor, período, vencimento e situação.
1. **Relatório 1 — Duplicatas a pagar:** títulos/parcelas a pagar com saldo pendente e total geral a pagar.
2. **Relatório 2 — Devoluções a receber:** parcelas a receber com saldo pendente e total geral a receber.
3. **Relatório 3 — Duplicatas pagas:** baixas/pagamentos realizados no período com datas, valores e total pago.
4. **Relatório 4 — Devoluções recebidas:** baixas/recebimentos realizados no período (incluindo parciais) e total recebido.
5. **Relatório 5 — Posição por fornecedor:** resumo a pagar e a receber do fornecedor na empresa (ou consolidado), detalhando NFs e parcelas.
6. **Relatório 6 — Vencimentos:** títulos vencidos e a vencer ordenados por data de vencimento.

Exportação `.xlsx` gerada no Web Worker com números reais (formato `#,##0.00`), datas formatadas `DD/MM/AAAA` e linha de totalização.

---

## 6. Backup/Restauração JSON, Diagnóstico, PWA e Matriz de Testes

### Backup e Restauração Local
- Arquivo JSON versionado (`schemaVersion: 1`, `modo: 'COMPLETO' | 'RAPIDO'`, `geradoEm`, `checksumSha256`, `data`).
- Checksum calculado com `crypto.subtle.digest('SHA-256', ...)` sobre o payload `data` serializado.
- **Modo Completo:** exporta todas as tabelas (incluindo 167k terceiros montados em chunks no Worker para baixo consumo de RAM).
- **Modo Rápido:** exporta `empresas`, `titulos`, `parcelas`, `baixas`, `meta` e apenas os `terceiros` manuais ou referenciados por movimentos.
- **Restauração:** valida estrutura e `checksumSha256` antes de qualquer alteração no banco; salva automaticamente o estado atual (empresas, movimentos e terceiros manuais/vinculados) em `meta.pontoRestauracaoAuto`; exige confirmação explícita do usuário; permite reverter para o ponto de restauração automático.

### Integridade, Diagnóstico e PWA (Vercel)
- **Gate de boot:** valida abertura e leitura do `ControlFinDB` antes de liberar os lançamentos; em erro de disco/cota exibe mensagem clara e registra em `logs_sistema`.
- **Persistência:** solicita `navigator.storage.persist()` no boot e exibe status real na tela de Diagnóstico.
- **Cabeçalho fixo:** exibe empresa ativa (`Código — Razão Social`), seletor instantâneo de empresa e selo `Modo Local / Offline • Salvo no dispositivo`.
- **10 telas no menu:** Painel Inicial, Empresas (+ Lançamentos anteriores), Terceiros (+ Importar PDF), Duplicatas a Pagar, Devoluções a Receber, Importação Excel, Pagamentos e Recebimentos, Relatórios, Backup e Restauração, Diagnóstico PWA e Banco Local.
- **PWA / Vercel:** `vite-plugin-pwa` (`generateSW`, `registerType: 'autoUpdate'`, `Cache-First` para todos os assets e workers, `maximumFileSizeToCacheInBytes: 10 * 1024 * 1024`), `manifest.webmanifest` (`display: "standalone"`, ícones PNG 192x192 e 512x512), `vercel.json` com rewrite SPA e `Cache-Control: no-cache` para `sw.js` e `manifest.webmanifest`.

### Cobertura dos 13 Testes Obrigatórios
1. Instalação PWA + operação 100% offline -> Build `vite preview` + DevTools/Browser SW & offline check.
2. Cadastro DESING e MERCADÃO com códigos distintos -> Unit + Browser E2E.
3. Lançamento na DESING -> Unit + Browser E2E.
4. Troca para MERCADÃO sem vazamento -> Unit + Browser E2E.
5. Mesma NF e fornecedor no MERCADÃO sem conflito -> Unit + Browser E2E.
6. Importação local de `cadtercsimples.pdf` + busca código/CNPJ -> Unit com páginas reais + Browser E2E.
7. Cadastro de novo fornecedor e uso imediato -> Unit + Browser E2E.
8. Nota com 3 faturas e bloqueio de soma divergente -> Unit + Browser E2E.
9. Pagamento parcial, quitação e estorno com recálculo -> Unit + Browser E2E.
10. Importação Excel multi-fatura e recebimento parcial -> Unit + Browser E2E.
11. Geração e abertura de relatórios `.xlsx` -> Unit (validação workbook) + Browser E2E.
12. Fechar/reabrir aplicativo preservando IndexedDB -> Browser persistence check.
13. Backup JSON, limpeza de dados e restauração com checksum -> Unit + Browser E2E.
