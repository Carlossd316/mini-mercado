# Mini Mercado & Banco Infantil (PWA)

Aplicação web responsiva (Tablet, Celular e Desktop) que simula um **Ponto de Venda (PDV)** de supermercado infantil integrado a uma **Maquininha de Cartão por aproximação (NFC NTAG215)** e gestão de saldos/mesadas via **Supabase (PostgreSQL + Realtime)**.

## Funcionalidades

- **Hub de Seleção (`/`)**: Escolha se o aparelho atual será **Frente de Caixa**, **Maquininha de Cartão** ou **Banco & Configuração** (PIN padrão `1234`).
- **Frente de Caixa (`/caixa`)**:
  - Seletor entre **Usar este aparelho para cobrar** ou **Conectar Maquininha Externa** (gera código de pareamento de 4 dígitos sincronizado via Supabase Realtime).
  - Leitor de código de barras USB/Bluetooth HID com auto-foco inteligente, som de "bip" via Web Audio API, destaque do último item e cadastro rápido de códigos não encontrados.
  - Busca manual de produtos, carrinho interativo e emissão de comprovante.
- **Maquininha de Cartão (`/maquininha`)**:
  - Visual de terminal POS moderno com visor digital e antena NFC.
  - Pareamento pelo código de 4 dígitos salvo no `localStorage` para reconexão automática.
  - Recebe cobranças em tempo real, lê e regrava o novo saldo fisicamente dentro do chip **NTAG215** (`ndef.write()`), além de oferecer **Cobrança Avulsa** e **Consulta de Saldo**.
- **Painel Banco, NFC & Produtos (`/admin` — PIN `1234`)**:
  - **Etiquetas NFC & Saldos**: Assistente para configurar e gravar novas etiquetas NTAG215, recargas/mesadas, definir/zerar saldo, regravar/trocar adesivo, formatar tag antiga e extrato completo.
  - **Produtos & Impressão A4**: Cadastro com gerador de código **EAN-13 válido**, botão para popular 10 produtos de exemplo e folha A4 imprimível (`@media print` + `JsBarcode`).
  - **Histórico de Vendas**: Lista detalhada das compras com titular, data, valor e itens.

## Configuração Inicial

### 1. Configurar o Banco de Dados (Supabase)
1. Crie um projeto no [Supabase](https://supabase.com).
2. Abra o **SQL Editor** no painel do Supabase e execute todo o conteúdo do arquivo [`supabase/schema.sql`](supabase/schema.sql).
   - O script cria todas as tabelas (`products`, `cards`, `pos_sessions`, `sales`, `sale_items`, `card_transactions`), habilita o **Supabase Realtime** em `pos_sessions` e libera as políticas RLS.

### 2. Variáveis de Ambiente
Copie `.env.local.example` para `.env.local` e preencha suas credenciais do Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua-chave-anon-publica
```

### 3. Instalar e Rodar

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

> **Importante sobre Web NFC (NTAG215):** A API `NDEFReader` funciona nativamente no **Google Chrome para Android** em conexões **HTTPS** (ex: deploy na Vercel ou túnel HTTPS local). Em Desktop ou iOS, o app detecta automaticamente a ausência do Web NFC e exibe o modo fallback (seleção manual de cartão ou leitor RFID USB-C).

