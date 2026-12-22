-- =====================================================================
-- Ati (ati.ouimoove.app) — family trees. "Ati" means tree in Ewe.
--
-- HOW TO APPLY: Supabase dashboard → SQL editor → New query → paste this
-- whole file → Run. Safe to run more than once. It only adds ati_* tables
-- and functions and one private photo bucket; it never touches the
-- existing Ouimoove tables.
--
--   ati_trees     one row per family tree
--   ati_members   who may open a tree: owner / editor / viewer
--   ati_people    the people in it (profile + links to parents, partners)
--   ati_invites   invitation links, 30 days, revocable
--   ati-photos    PRIVATE storage bucket, files under <tree id>/
--
-- Access model: a tree is visible only to its members. Editors and owners
-- change people and photos. Memberships and invites change only through
-- the functions below. Nothing is readable without an account, except the
-- family name shown to somebody holding a valid invitation link.
-- =====================================================================

-- ── 1. Tables ───────────────────────────────────────────────────────
create table if not exists public.ati_trees (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 60),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.ati_members (
  tree_id   uuid not null references public.ati_trees(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  role      text not null check (role in ('owner', 'editor', 'viewer')),
  person_id text check (char_length(person_id) <= 40),  -- "this is me"
  joined_at timestamptz not null default now(),
  primary key (tree_id, user_id)
);
create index if not exists ati_members_user_idx on public.ati_members (user_id);

create table if not exists public.ati_people (
  tree_id    uuid not null references public.ati_trees(id) on delete cascade,
  id         text not null check (id ~ '^[a-z0-9]{4,40}$'),
  data       jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 60000
                                   and char_length(coalesce(data->>'name', '')) between 1 and 120),
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (tree_id, id)
);

create table if not exists public.ati_invites (
  token      text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  tree_id    uuid not null references public.ati_trees(id) on delete cascade,
  role       text not null check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists ati_invites_tree_idx on public.ati_invites (tree_id);

-- ── 2. Who am I in this tree? ───────────────────────────────────────
create or replace function public.ati_role(p_tree uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.ati_members where tree_id = p_tree and user_id = auth.uid()
$$;

-- Same, from the first folder of a photo path (never fails on odd names).
create or replace function public.ati_path_role(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.ati_members
   where tree_id::text = split_part(p_name, '/', 1) and user_id = auth.uid()
$$;

-- ── 3. Row level security ───────────────────────────────────────────
alter table public.ati_trees   enable row level security;
alter table public.ati_members enable row level security;
alter table public.ati_people  enable row level security;
alter table public.ati_invites enable row level security;

revoke all on public.ati_trees, public.ati_members, public.ati_people, public.ati_invites from anon, authenticated;
grant select, delete                 on public.ati_trees   to authenticated;
grant update (name)                  on public.ati_trees   to authenticated;
grant select                         on public.ati_members to authenticated;
grant select, delete                 on public.ati_people  to authenticated;
grant insert (tree_id, id, data)     on public.ati_people  to authenticated;
grant update (data)                  on public.ati_people  to authenticated;
grant select, delete                 on public.ati_invites to authenticated;

drop policy if exists ati_trees_read on public.ati_trees;
create policy ati_trees_read on public.ati_trees for select to authenticated using (public.ati_role(id) is not null);
drop policy if exists ati_trees_rename on public.ati_trees;
create policy ati_trees_rename on public.ati_trees for update to authenticated using (public.ati_role(id) = 'owner') with check (public.ati_role(id) = 'owner');
drop policy if exists ati_trees_delete on public.ati_trees;
create policy ati_trees_delete on public.ati_trees for delete to authenticated using (public.ati_role(id) = 'owner');

drop policy if exists ati_members_read on public.ati_members;
create policy ati_members_read on public.ati_members for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists ati_people_read on public.ati_people;
create policy ati_people_read on public.ati_people for select to authenticated using (public.ati_role(tree_id) is not null);
drop policy if exists ati_people_insert on public.ati_people;
create policy ati_people_insert on public.ati_people for insert to authenticated with check (public.ati_role(tree_id) in ('owner', 'editor'));
drop policy if exists ati_people_update on public.ati_people;
create policy ati_people_update on public.ati_people for update to authenticated using (public.ati_role(tree_id) in ('owner', 'editor')) with check (public.ati_role(tree_id) in ('owner', 'editor'));
drop policy if exists ati_people_delete on public.ati_people;
create policy ati_people_delete on public.ati_people for delete to authenticated using (public.ati_role(tree_id) in ('owner', 'editor'));

drop policy if exists ati_invites_read on public.ati_invites;
create policy ati_invites_read on public.ati_invites for select to authenticated using (public.ati_role(tree_id) = 'owner');
drop policy if exists ati_invites_delete on public.ati_invites;
create policy ati_invites_delete on public.ati_invites for delete to authenticated using (public.ati_role(tree_id) = 'owner');

-- ── 4. Triggers ─────────────────────────────────────────────────────
create or replace function public.ati_people_touch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and (select count(*) from public.ati_people where tree_id = new.tree_id) >= 3000 then
    raise exception 'ati_tree_full';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists ati_people_touch on public.ati_people;
create trigger ati_people_touch before insert or update on public.ati_people
  for each row execute function public.ati_people_touch();

-- When the last owner goes (for example by deleting their account), the
-- longest-standing editor, else viewer, takes over. An empty tree is deleted.
create or replace function public.ati_keep_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare heir uuid;
begin
  if not exists (select 1 from public.ati_trees where id = old.tree_id) then return null; end if;
  if exists (select 1 from public.ati_members where tree_id = old.tree_id and role = 'owner') then return null; end if;
  select user_id into heir from public.ati_members where tree_id = old.tree_id
   order by (role = 'editor') desc, joined_at limit 1;
  if heir is null then delete from public.ati_trees where id = old.tree_id;
  else update public.ati_members set role = 'owner' where tree_id = old.tree_id and user_id = heir;
  end if;
  return null;
end $$;
drop trigger if exists ati_keep_owner on public.ati_members;
create trigger ati_keep_owner after delete on public.ati_members
  for each row execute function public.ati_keep_owner();

-- ── 5. Actions ──────────────────────────────────────────────────────
create or replace function public.ati_create_tree(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'ati_sign_in'; end if;
  if (select count(*) from public.ati_members where user_id = auth.uid() and role = 'owner') >= 20 then
    raise exception 'ati_too_many_trees';
  end if;
  insert into public.ati_trees (name, created_by) values (btrim(p_name), auth.uid()) returning id into t;
  insert into public.ati_members (tree_id, user_id, role) values (t, auth.uid(), 'owner');
  return t;
end $$;

-- Merges the given fields, so two relatives editing different things about
-- the same person do not undo each other. Runs under the caller's rights.
create or replace function public.ati_patch_person(p_tree uuid, p_id text, p_patch jsonb) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  update public.ati_people set data = data || p_patch where tree_id = p_tree and id = p_id;
  return found;
end $$;

create or replace function public.ati_set_me(p_tree uuid, p_person text) returns void
language sql security definer set search_path = '' as $$
  update public.ati_members set person_id = p_person where tree_id = p_tree and user_id = auth.uid()
$$;

create or replace function public.ati_create_invite(p_tree uuid, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if public.ati_role(p_tree) is distinct from 'owner' then raise exception 'ati_not_allowed'; end if;
  delete from public.ati_invites where tree_id = p_tree and (expires_at < now() or role = p_role);
  insert into public.ati_invites (tree_id, role) values (p_tree, p_role) returning token into t;
  return t;
end $$;

create or replace function public.ati_invite_info(p_token text) returns table (tree_name text, role text)
language sql stable security definer set search_path = '' as $$
  select t.name, i.role from public.ati_invites i join public.ati_trees t on t.id = i.tree_id
   where i.token = p_token and i.expires_at > now()
$$;

create or replace function public.ati_accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.ati_invites;
begin
  if auth.uid() is null then raise exception 'ati_sign_in'; end if;
  select * into i from public.ati_invites where token = p_token and expires_at > now();
  if not found then raise exception 'ati_bad_invite'; end if;
  insert into public.ati_members as m (tree_id, user_id, role) values (i.tree_id, auth.uid(), i.role)
  on conflict (tree_id, user_id) do update set role = excluded.role
    where m.role = 'viewer' and excluded.role = 'editor';
  return i.tree_id;
end $$;

-- Emails are shown to the owner only.
create or replace function public.ati_list_members(p_tree uuid) returns table (user_id uuid, name text, email text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), '')::text,
         case when public.ati_role(p_tree) = 'owner' then u.email::text end, m.role
    from public.ati_members m join auth.users u on u.id = m.user_id
   where m.tree_id = p_tree and public.ati_role(p_tree) is not null
   order by m.joined_at
$$;

create or replace function public.ati_set_role(p_tree uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.ati_role(p_tree) is distinct from 'owner' or p_user = auth.uid() then raise exception 'ati_not_allowed'; end if;
  update public.ati_members set role = p_role where tree_id = p_tree and user_id = p_user;
end $$;

-- An owner removing someone also cancels the open invitation links, or that
-- person could walk straight back in. Anyone may remove themselves (leave).
create or replace function public.ati_remove_member(p_tree uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from auth.uid() then
    if public.ati_role(p_tree) is distinct from 'owner' then raise exception 'ati_not_allowed'; end if;
    delete from public.ati_invites where tree_id = p_tree;
  end if;
  delete from public.ati_members where tree_id = p_tree and user_id = p_user;
end $$;

-- Functions are executable by everyone unless told otherwise.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'ati\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '(ati_people_touch|ati_keep_owner)' then
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
grant execute on function public.ati_invite_info(text) to anon;

-- ── 6. Live updates ─────────────────────────────────────────────────
-- Optional: without Realtime the page still refreshes when reopened.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ati_people') then
    alter publication supabase_realtime add table public.ati_people;
  end if;
exception when others then raise notice 'Realtime not enabled for ati_people: %', sqlerrm;
end $$;

-- ── 7. Private photos ───────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ati-photos', 'ati-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists ati_photos_read on storage.objects;
create policy ati_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'ati-photos' and public.ati_path_role(name) is not null);
drop policy if exists ati_photos_insert on storage.objects;
create policy ati_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ati-photos' and public.ati_path_role(name) in ('owner', 'editor'));
drop policy if exists ati_photos_delete on storage.objects;
create policy ati_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ati-photos' and public.ati_path_role(name) in ('owner', 'editor'));
