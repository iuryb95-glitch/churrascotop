-- Agenda Buffet Churrasco Top: banco no Supabase.
-- Rode este arquivo inteiro no Supabase: SQL Editor > New query > colar > Run.
-- Pode rodar de novo sem problema (não apaga dados).

-- 1) Os dados: o mesmo formato do data/db.json (coleção / documento / conteúdo)
create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  primary key (col, id)
);

-- 2) Quem pode entrar e com qual papel: admin, equipe ou comprador
create table if not exists public.perfis (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  nome text,
  papel text not null default 'equipe' check (papel in ('admin', 'equipe', 'comprador')),
  criado_em timestamptz not null default now()
);

-- 3) Funções de apoio (no schema "app", que a API não expõe)
create schema if not exists app;
revoke all on schema app from public, anon;
grant usage on schema app to authenticated;

create or replace function app.meu_papel() returns text
language sql stable security definer set search_path = '' as $$
  select papel from public.perfis where user_id = auth.uid()
$$;

-- leitura: financeiro (fin), orçamentos e dados privados (funcionários, escala, preços) só para o admin
create or replace function app.pode_ler(p_col text, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when app.meu_papel() = 'admin' then true
    when app.meu_papel() is null then false
    when p_col in ('fin', 'privado', 'orcamentos') then false
    when p_col in ('lanc', 'equipe') then p_id = auth.uid()::text
    else true
  end
$$;

-- escrita: equipe mexe em agendamentos, cozinha, compras e descongelar; comprador só nas compras
create or replace function app.pode_escrever(p_col text, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when app.meu_papel() = 'admin' then true
    when app.meu_papel() is null then false
    when p_col in ('lanc', 'equipe') then p_id = auth.uid()::text
    when app.meu_papel() = 'equipe' then p_col in ('reservas', 'cozinha', 'compras', 'descongelar')
    when app.meu_papel() = 'comprador' then p_col = 'compras'
    else false
  end
$$;

-- junta objetos em profundidade (igual ao "update" do sistema): listas e valores simples são substituídos
create or replace function public.jsonb_merge_deep(a jsonb, b jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; r jsonb;
begin
  if a is null or jsonb_typeof(a) <> 'object' or b is null or jsonb_typeof(b) <> 'object' then
    return coalesce(b, a);
  end if;
  r := a;
  for k, v in select key, value from jsonb_each(b) loop
    if jsonb_typeof(r -> k) = 'object' and jsonb_typeof(v) = 'object' then
      r := jsonb_set(r, array[k], public.jsonb_merge_deep(r -> k, v));
    else
      r := r || jsonb_build_object(k, v);
    end if;
  end loop;
  return r;
end $$;

-- "update" de um documento numa única operação (respeita as permissões de quem chama)
create or replace function public.doc_patch(p_col text, p_id text, p_patch jsonb) returns void
language sql security invoker set search_path = '' as $$
  insert into public.docs (col, id, data) values (p_col, p_id, p_patch)
  on conflict (col, id) do update set data = public.jsonb_merge_deep(public.docs.data, excluded.data)
$$;

create or replace function public.docs_carimbo() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;
drop trigger if exists docs_carimbo on public.docs;
create trigger docs_carimbo before insert or update on public.docs
  for each row execute function public.docs_carimbo();

-- todo usuário novo ganha um perfil; o primeiro vira admin, os demais entram como equipe
create or replace function app.novo_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfis (user_id, email, nome, papel)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data ->> 'nome', split_part(new.email, '@', 1)),
    case when exists (select 1 from public.perfis where papel = 'admin') then 'equipe' else 'admin' end
  )
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists novo_usuario on auth.users;
create trigger novo_usuario after insert on auth.users
  for each row execute function app.novo_usuario();

-- usuários criados antes de rodar este arquivo
insert into public.perfis (user_id, email, nome, papel)
select u.id, u.email, split_part(u.email, '@', 1),
  case when row_number() over (order by u.created_at) = 1
        and not exists (select 1 from public.perfis where papel = 'admin') then 'admin' else 'equipe' end
from auth.users u
where not exists (select 1 from public.perfis p where p.user_id = u.id);

-- 4) Regras de acesso (RLS)
alter table public.docs enable row level security;
alter table public.perfis enable row level security;

drop policy if exists docs_ler on public.docs;
drop policy if exists docs_criar on public.docs;
drop policy if exists docs_alterar on public.docs;
drop policy if exists docs_apagar on public.docs;
create policy docs_ler on public.docs for select to authenticated using (app.pode_ler(col, id));
create policy docs_criar on public.docs for insert to authenticated with check (app.pode_escrever(col, id));
create policy docs_alterar on public.docs for update to authenticated
  using (app.pode_escrever(col, id)) with check (app.pode_escrever(col, id));
create policy docs_apagar on public.docs for delete to authenticated using (app.pode_escrever(col, id));

drop policy if exists perfis_ler on public.perfis;
drop policy if exists perfis_admin on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated using (app.meu_papel() is not null);
create policy perfis_admin on public.perfis for update to authenticated
  using (app.meu_papel() = 'admin') with check (app.meu_papel() = 'admin');

revoke all on public.docs, public.perfis from anon;
grant select, insert, update, delete on public.docs to authenticated;
grant select, update on public.perfis to authenticated;
revoke execute on function public.doc_patch(text, text, jsonb) from anon, public;
grant execute on function public.doc_patch(text, text, jsonb) to authenticated;
revoke all on function app.meu_papel(), app.pode_ler(text, text), app.pode_escrever(text, text), app.novo_usuario() from public, anon;
grant execute on function app.meu_papel(), app.pode_ler(text, text), app.pode_escrever(text, text) to authenticated;
revoke execute on function public.jsonb_merge_deep(jsonb, jsonb) from public, anon;
grant execute on function public.jsonb_merge_deep(jsonb, jsonb) to authenticated;
revoke execute on function public.docs_carimbo() from public, anon, authenticated;

-- 5) Atualização ao vivo entre aparelhos
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;
