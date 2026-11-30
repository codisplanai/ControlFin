# Guia Rápido — Instalação do PWA, Uso Offline e Backup Local

**Aplicativo:** Controle Financeiro Multiempresas (`ControlFin`)  
**Arquitetura:** 100% Local-First (`IndexedDB` + `Service Worker` Cache-First)

---

## 1. Publicação Estática na Vercel (Passo Único para o Escritório)

1. Conecte o repositório na **Vercel** (Framework Preset: `Vite`, Build Command: `npm run build`, Output Directory: `dist`).
2. O arquivo [`vercel.json`](../vercel.json) já está configurado com rewrite SPA e cabeçalhos `no-cache` para `/sw.js` e `/manifest.webmanifest`.
3. O arquivo `cadtercsimples.pdf` **não** deve ser enviado ao repositório (ele já está no `.gitignore`) — cada computador do escritório o importa localmente pela interface.

---

## 2. Instalação como Aplicativo Desktop (Windows 10 / 11 — Chrome ou Edge)

1. Abra a URL do sistema (ou `http://localhost:4173` em servidor local) no **Google Chrome** ou **Microsoft Edge**.
2. Aguarde alguns segundos para o Service Worker finalizar o cache inicial (verifique em **Diagnóstico PWA** se aparece *"Ativo e pronto para operação 100% offline"*).
3. Na barra de endereço (canto direito), clique no ícone **Instalar Controle Financeiro Multiempresas** (monitor com seta para baixo) e confirme em **Instalar**.
4. O sistema criará um atalho na **Área de Trabalho** e no **Menu Iniciar** do Windows e abrirá em janela própria (`standalone`), funcionando **sem internet** e sem bloqueios de antivírus.

---

## 3. Carga Inicial de Fornecedores (`cadtercsimples.pdf`)

1. No menu lateral, acesse **Cadastro de Terceiros**.
2. Clique em **Selecionar cadtercsimples.pdf** e escolha o arquivo no seu computador.
3. O processamento roda localmente em Web Worker, preservando códigos originais, CNPJs/CPFs e gravando no `IndexedDB` sem enviar nenhum dado para fora da máquina.

---

## 4. Importação de Devoluções por Excel (`.xlsx`)

- Um arquivo modelo pronto está disponível em [`docs/modelo-devolucoes.xlsx`](./modelo-devolucoes.xlsx) e também pelo botão **Baixar planilha modelo (.xlsx)** dentro da tela **Importação de Excel**.
- Colunas obrigatórias:
  `Código fornecedor | CNPJ | Data NF | Número NF | Valor NF | Fatura | Vencimento | Valor parcela`

---

## 5. Rotina Recomendada de Backup Local

Como todos os dados ficam gravados **exclusivamente no navegador deste computador**:

1. Ao final de cada dia ou semana de trabalho, abra **Backup e Restauração**.
2. Clique em:
   - **Backup Rápido (.json)** para salvar rapidamente empresas, lançamentos, parcelas, baixas e fornecedores movimentados/manuais (recomendado no dia a dia).
   - **Backup Completo (.json)** periodicamente (ou após importar o PDF de terceiros).
3. Guarde os arquivos `.json` baixados em uma pasta segura (ex.: `Documentos\Backups ControlFin` ou pen drive/servidor de arquivos interno do escritório).
4. Ao restaurar um backup, o sistema valida automaticamente o checksum **SHA-256** e cria um **ponto de restauração automático** antes de substituir os dados locais.

