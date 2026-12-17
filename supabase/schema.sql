-- Cardápio Falado — La Plata Parrilla
-- Como rodar: Supabase -> SQL Editor -> New query -> colar este arquivo -> Run.
-- Cria a tabela onde o cardápio fica salvo na nuvem (1 linha por restaurante).
-- Não precisa cadastrar os pratos aqui: o menu padrão já está no código do
-- app e a primeira edição no painel do dono grava tudo nesta tabela.

create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.menus enable row level security;

-- AVISO: políticas de demonstração. Qualquer pessoa com a chave anônima
-- (VITE_SUPABASE_ANON_KEY) pode ler e escrever o cardápio. Para produção,
-- use Supabase Auth e restrinja insert/update/delete só ao dono do
-- restaurante.

drop policy if exists "Leitura pública do cardápio" on public.menus;
create policy "Leitura pública do cardápio"
  on public.menus for select
  using (true);

drop policy if exists "Salvar cardápio (demo)" on public.menus;
create policy "Salvar cardápio (demo)"
  on public.menus for insert
  with check (true);

drop policy if exists "Atualizar cardápio (demo)" on public.menus;
create policy "Atualizar cardápio (demo)"
  on public.menus for update
  using (true)
  with check (true);

drop policy if exists "Excluir cardápio (demo)" on public.menus;
create policy "Excluir cardápio (demo)"
  on public.menus for delete
  using (true);
