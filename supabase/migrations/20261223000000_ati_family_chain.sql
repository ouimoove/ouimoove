-- =====================================================================
-- Ati: the family chain. Send somebody the link to THEIR profile; they
-- sign up, it becomes theirs, they add their own family and send links on.
--
-- HOW TO APPLY: after 20261222000000_ati_claims_and_links.sql. Supabase
-- dashboard → SQL editor → New query → paste this whole file → Run.
-- Safe to run more than once (do not re-run the older Ati files after it).
--
--   Member with a claimed profile : edits their own profile and the people
--                                   they added, until those people claim
--                                   their own. May add relatives and share
--                                   the profiles they can edit.
--   Profile link                  : 30 days, for one person, used once.
--   Editor / owner                : everything, as before.
-- =====================================================================

-- ── 1. Who added whom, and links meant for one person ───────────────
alter table public.ati_people  add column if not exists created_by uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.ati_invites add column if not exists person_id  text;
alter table public.ati_invites add column if not exists created_by uuid default auth.uid() references auth.users(id) on delete cascade;
alter table public.ati_invites add column if not exists used_by    uuid references auth.users(id) on delete cascade;

-- ── 2. What a member may change ─────────────────────────────────────
create or replace function public.ati_has_profile(p_tree uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ati_members where tree_id = p_tree and user_id = auth.uid() and person_id is not null)
$$;

create or replace function public.ati_can_edit(p_tree uuid, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ati_members m where m.tree_id = p_tree and m.user_id = auth.uid() and (
      m.role in ('owner', 'editor')
      or m.person_id = p_id
      or (m.person_id is not null
          and exists (select 1 from public.ati_people p where p.tree_id = p_tree and p.id = p_id and p.created_by = auth.uid())
          and not exists (select 1 from public.ati_members o where o.tree_id = p_tree and o.person_id = p_id))))
$$;

-- People this account added.
create or replace function public.ati_mine(p_tree uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select id from public.ati_people where tree_id = p_tree and created_by = auth.uid() and public.ati_role(p_tree) is not null
$$;

create or replace function public.ati_patch_person(p_tree uuid, p_id text, p_patch jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_patch) is distinct from 'object' or not public.ati_can_edit(p_tree, p_id) then return false; end if;
  if public.ati_role(p_tree) not in ('owner', 'editor') then
    p_patch := p_patch - 'at';
    if exists (select 1 from public.ati_members where tree_id = p_tree and user_id = auth.uid() and person_id = p_id) then
      p_patch := p_patch - array['gone', 'dy'];
    end if;
  end if;
  update public.ati_people set data = data || p_patch where tree_id = p_tree and id = p_id;
  return found;
end $$;

drop policy if exists ati_people_insert on public.ati_people;
create policy ati_people_insert on public.ati_people for insert to authenticated
  with check (public.ati_role(tree_id) in ('owner', 'editor') or public.ati_has_profile(tree_id));
drop policy if exists ati_people_delete on public.ati_people;
create policy ati_people_delete on public.ati_people for delete to authenticated
  using (public.ati_role(tree_id) in ('owner', 'editor')
    or (created_by = (select auth.uid()) and public.ati_has_profile(tree_id)
        and public.ati_can_edit(tree_id, id)
        and id is distinct from (select m.person_id from public.ati_members m where m.tree_id = ati_people.tree_id and m.user_id = (select auth.uid()))));

-- ── 3. Links ────────────────────────────────────────────────────────
create or replace function public.ati_create_invite(p_tree uuid, p_role text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if public.ati_role(p_tree) is distinct from 'owner' then raise exception 'ati_not_allowed'; end if;
  delete from public.ati_invites where tree_id = p_tree and (expires_at < now() or (role = p_role and person_id is null));
  insert into public.ati_invites (tree_id, role, created_by) values (p_tree, p_role, auth.uid()) returning token into t;
  return t;
end $$;

create or replace function public.ati_share_profile(p_tree uuid, p_person text) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not public.ati_can_edit(p_tree, p_person) or not exists (
    select 1 from public.ati_people where tree_id = p_tree and id = p_person and data->'gone' is distinct from 'true'::jsonb) then
    raise exception 'ati_not_allowed';
  end if;
  if exists (select 1 from public.ati_members where tree_id = p_tree and person_id = p_person) then raise exception 'ati_claimed'; end if;
  delete from public.ati_invites where tree_id = p_tree and person_id = p_person and used_by is null;
  insert into public.ati_invites (tree_id, role, person_id, created_by) values (p_tree, 'viewer', p_person, auth.uid()) returning token into t;
  return t;
end $$;

create or replace function public.ati_invite_info(p_token text) returns table (tree_name text, role text)
language sql stable security definer set search_path = '' as $$
  select t.name, i.role from public.ati_invites i join public.ati_trees t on t.id = i.tree_id
   where i.token = p_token and i.expires_at > now() and (i.used_by is null or i.used_by = auth.uid())
$$;

create or replace function public.ati_view_tree(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'role', i.role, 'person', i.person_id, 'people', coalesce(
           (select jsonb_object_agg(p.id, p.data - array['phone', 'email']) from public.ati_people p where p.tree_id = t.id), '{}'::jsonb))
    from public.ati_invites i join public.ati_trees t on t.id = i.tree_id
   where i.token = p_token and i.expires_at > now() and i.used_by is null
$$;

create or replace function public.ati_link_photo(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  k := nullif(current_setting('request.headers', true), '')::json->>'x-ati-link';
  return k is not null and exists (select 1 from public.ati_invites
    where token = k and expires_at > now() and used_by is null and tree_id::text = split_part(p_name, '/', 1));
exception when others then return false;
end $$;

create or replace function public.ati_accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.ati_invites;
begin
  if auth.uid() is null then raise exception 'ati_sign_in'; end if;
  select * into i from public.ati_invites where token = p_token and expires_at > now() for update;
  if not found then raise exception 'ati_bad_invite'; end if;
  if i.used_by is not null then
    if i.used_by = auth.uid() and public.ati_role(i.tree_id) is not null then return i.tree_id; end if;
    raise exception 'ati_bad_invite';
  end if;
  if i.person_id is not null then
    -- Opening the link you made yourself must not take the profile.
    if i.created_by = auth.uid() and public.ati_role(i.tree_id) is not null then return i.tree_id; end if;
    if not exists (select 1 from public.ati_people where tree_id = i.tree_id and id = i.person_id and data->'gone' is distinct from 'true'::jsonb) then
      raise exception 'ati_bad_invite';
    end if;
    if exists (select 1 from public.ati_members where tree_id = i.tree_id and person_id = i.person_id and user_id <> auth.uid()) then
      raise exception 'ati_claimed';
    end if;
  end if;
  insert into public.ati_members as m (tree_id, user_id, role) values (i.tree_id, auth.uid(), i.role)
  on conflict (tree_id, user_id) do update set role = excluded.role
    where m.role = 'viewer' and excluded.role = 'editor';
  if i.person_id is not null then
    update public.ati_members set person_id = i.person_id
     where tree_id = i.tree_id and user_id = auth.uid() and person_id is null;
    if found then update public.ati_invites set used_by = auth.uid() where token = p_token; end if;
  end if;
  return i.tree_id;
exception when unique_violation then raise exception 'ati_claimed';
end $$;

-- As before; somebody who leaves also takes the links they made with them.
create or replace function public.ati_remove_member(p_tree uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from auth.uid() then
    if public.ati_role(p_tree) is distinct from 'owner' then raise exception 'ati_not_allowed'; end if;
    delete from public.ati_invites where tree_id = p_tree;
  else
    delete from public.ati_invites where tree_id = p_tree and created_by = p_user;
  end if;
  delete from public.ati_members where tree_id = p_tree and user_id = p_user;
end $$;

revoke all on function public.ati_has_profile(uuid), public.ati_can_edit(uuid, text), public.ati_mine(uuid), public.ati_share_profile(uuid, text) from public, anon, authenticated;
grant execute on function public.ati_has_profile(uuid), public.ati_can_edit(uuid, text), public.ati_mine(uuid), public.ati_share_profile(uuid, text) to authenticated;

-- ── 4. Tell the API, and show that it worked ────────────────────────
notify pgrst, 'reload schema';
select 'ATI SCRIPT 3 IS ON' as result, count(*) as functions_found_should_be_4
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('ati_has_profile', 'ati_can_edit', 'ati_mine', 'ati_share_profile');
