-- App: mapas mentais da equipe. Projeto: Black26 (wlrhefombygibmnluqck).
-- Expor o schema `mapas` na Data API com exposição automática de novas tabelas desligada.
create schema if not exists mapas;

create table mapas.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table mapas.maps (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Novo mapa',
  content jsonb not null default '{"nodes":[]}'::jsonb,
  created_by uuid not null references auth.users(id),
  creator_email text not null,
  public_token uuid unique,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint title_length check (char_length(title) between 1 and 200),
  constraint content_shape check (jsonb_typeof(content) = 'object' and jsonb_typeof(content->'nodes') = 'array')
);

create index maps_updated_at_idx on mapas.maps (updated_at desc);
create index maps_created_by_idx on mapas.maps (created_by);

create function mapas.prepare_map()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.creator_email := coalesce(auth.jwt()->>'email', '');
  else
    new.created_by := old.created_by;
    new.creator_email := old.creator_email;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger prepare_map before insert or update on mapas.maps
for each row execute function mapas.prepare_map();

-- O token é uma capacidade de leitura. O retorno exclui dados de membros e de autoria interna.
create function mapas.public_map(share_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id,
    'title', m.title,
    'content', m.content,
    'updated_at', m.updated_at
  )
  from mapas.maps as m
  where m.public_token = share_token;
$$;

revoke all on schema mapas from public;
revoke all on all tables in schema mapas from public, anon, authenticated;
revoke all on all functions in schema mapas from public, anon, authenticated;
grant usage on schema mapas to anon, authenticated;
grant select on mapas.members to authenticated;
grant select, insert, delete on mapas.maps to authenticated;
grant update (title, content, public_token, version) on mapas.maps to authenticated;
grant execute on function mapas.public_map(uuid) to anon, authenticated;

alter table mapas.members enable row level security;
alter table mapas.maps enable row level security;

create policy members_read_self on mapas.members for select to authenticated
using (user_id = (select auth.uid()));

create policy maps_read_team on mapas.maps for select to authenticated
using (exists (select 1 from mapas.members as m where m.user_id = (select auth.uid()) and m.active));

create policy maps_insert_team on mapas.maps for insert to authenticated
with check (exists (select 1 from mapas.members as m where m.user_id = (select auth.uid()) and m.active));

create policy maps_update_team on mapas.maps for update to authenticated
using (exists (select 1 from mapas.members as m where m.user_id = (select auth.uid()) and m.active))
with check (exists (select 1 from mapas.members as m where m.user_id = (select auth.uid()) and m.active));

create policy maps_delete_team on mapas.maps for delete to authenticated
using (exists (select 1 from mapas.members as m where m.user_id = (select auth.uid()) and m.active));

-- Cadastro de membros é administrativo. Nunca conceder INSERT/UPDATE/DELETE de members ao cliente.

