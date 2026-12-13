-- ============================================================================
-- Mini Mercado & Banco Infantil - Script SQL Completo (Supabase / PostgreSQL)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- ============================================================================

-- Extensão para geração de UUIDs
create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABELA DE PRODUTOS
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  barcode text unique not null,
  name text not null,
  price numeric(10, 2) not null check (price >= 0),
  category text not null default 'Geral',
  created_at timestamptz not null default now()
);

create index if not exists idx_products_barcode on public.products (barcode);
create index if not exists idx_products_name on public.products (name);

-- ----------------------------------------------------------------------------
-- 2. TABELA DE CARTÕES / ETIQUETAS NFC (NTAG215)
-- ----------------------------------------------------------------------------
create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  nfc_uid text unique not null,
  holder_name text not null,
  card_color text not null default '#0d9488',
  balance numeric(10, 2) not null default 0 check (balance >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_cards_nfc_uid on public.cards (nfc_uid);

-- ----------------------------------------------------------------------------
-- 3. TABELA DE SESSÕES DE PAREAMENTO (CAIXA <-> MAQUININHA EM TEMPO REAL)
-- ----------------------------------------------------------------------------
create table if not exists public.pos_sessions (
  id uuid primary key default gen_random_uuid(),
  pairing_code text unique not null,
  status text not null default 'IDLE'
    check (status in ('IDLE', 'WAITING_PAYMENT', 'APPROVED', 'REJECTED')),
  current_amount numeric(10, 2) not null default 0,
  items_summary jsonb not null default '[]'::jsonb,
  last_card_name text,
  last_card_id uuid references public.cards(id) on delete set null,
  last_message text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_pos_sessions_pairing_code on public.pos_sessions (pairing_code);

-- Trigger para atualizar updated_at automaticamente em pos_sessions
create or replace function public.set_pos_sessions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_pos_sessions_updated_at on public.pos_sessions;
create trigger trg_pos_sessions_updated_at
  before update on public.pos_sessions
  for each row
  execute function public.set_pos_sessions_updated_at();

-- ----------------------------------------------------------------------------
-- 4. TABELA DE VENDAS
-- ----------------------------------------------------------------------------
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  card_id uuid references public.cards(id) on delete set null,
  total_amount numeric(10, 2) not null check (total_amount >= 0),
  items_count integer not null default 0 check (items_count >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_created_at on public.sales (created_at desc);
create index if not exists idx_sales_card_id on public.sales (card_id);

-- ----------------------------------------------------------------------------
-- 5. TABELA DE ITENS DA VENDA
-- ----------------------------------------------------------------------------
create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  subtotal numeric(10, 2) not null check (subtotal >= 0)
);

create index if not exists idx_sale_items_sale_id on public.sale_items (sale_id);

-- ----------------------------------------------------------------------------
-- 6. TABELA DE TRANSAÇÕES / EXTRATO DO CARTÃO
-- ----------------------------------------------------------------------------
create table if not exists public.card_transactions (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards(id) on delete cascade,
  type text not null check (type in ('DEPOSIT', 'PURCHASE', 'RESET')),
  amount numeric(10, 2) not null,
  description text,
  created_at timestamptz not null default now()
);

create index if not exists idx_card_transactions_card_id on public.card_transactions (card_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 7. SUPABASE REALTIME (obrigatório para sincronização Caixa <-> Maquininha)
-- ----------------------------------------------------------------------------
alter table public.pos_sessions replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'pos_sessions'
  ) then
    alter publication supabase_realtime add table public.pos_sessions;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 8. POLÍTICAS RLS (Liberadas para uso direto do app doméstico/educativo)
-- ----------------------------------------------------------------------------
alter table public.products enable row level security;
alter table public.cards enable row level security;
alter table public.pos_sessions enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.card_transactions enable row level security;

drop policy if exists "Allow all access to products" on public.products;
create policy "Allow all access to products"
  on public.products for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access to cards" on public.cards;
create policy "Allow all access to cards"
  on public.cards for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access to pos_sessions" on public.pos_sessions;
create policy "Allow all access to pos_sessions"
  on public.pos_sessions for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access to sales" on public.sales;
create policy "Allow all access to sales"
  on public.sales for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access to sale_items" on public.sale_items;
create policy "Allow all access to sale_items"
  on public.sale_items for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Allow all access to card_transactions" on public.card_transactions;
create policy "Allow all access to card_transactions"
  on public.card_transactions for all
  to anon, authenticated
  using (true)
  with check (true);

-- ----------------------------------------------------------------------------
-- 9. PERSONALIZAÇÃO DO MERCADINHO (Logo, Cores, Nome e Textos do PDV)
-- ----------------------------------------------------------------------------
create table if not exists public.store_settings (
  id text primary key default 'default',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.store_settings replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'store_settings'
  ) then
    alter publication supabase_realtime add table public.store_settings;
  end if;
end $$;

alter table public.store_settings enable row level security;

drop policy if exists "Allow all access to store_settings" on public.store_settings;
create policy "Allow all access to store_settings"
  on public.store_settings for all
  to anon, authenticated
  using (true)
  with check (true);

