-- ============================================================================
-- Migração: Tabela de Personalização do Mercadinho (Logo, Cores e Textos do PDV)
-- Execute este script no SQL Editor do Supabase para sincronizar a personalização
-- em tempo real entre todos os aparelhos (PC, Tablet e Celular).
-- ============================================================================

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

