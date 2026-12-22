-- =====================================================================
-- Ati: claim your own profile, and look at a tree without an account.
--
-- HOW TO APPLY: after 20261221000000_ati_family_trees.sql. Supabase
-- dashboard → SQL editor → New query → paste this whole file → Run.
-- Safe to run more than once. Only touches Ati (ati_* and its photos).
--
--   No account + a valid invitation link : look only. Phone numbers and
--                                          emails are left out.
--   Signed-in member                     : may claim ONE living person
--                                          nobody else has claimed, and
--                                          edit that profile.
--   Editor / owner                       : everything, as before. The
--                                          owner can release a claim.
-- =====================================================================

-- ── 1. One account per profile ──────────────────────────────────────
update public.ati_members m set person_id = null
 where person_id is not null and exists (
   select 1 from public.ati_members o where o.tree_id = m.tree_id and o.person_id = m.person_id
      and (o.joined_at, o.user_id) < (m.joined_at, m.user_id));
create unique index if not exists ati_members_person_idx on public.ati_members (tree_id, person_id) where person_id is not null;

create or replace function public.ati_set_me(p_tree uuid, p_person text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.ati_role(p_tree) is null then raise exception 'ati_not_allowed'; end if;
  if p_person is not null and not exists (
    select 1 from public.ati_people where tree_id = p_tree and id = p_person and data->'gone' is distinct from 'true'::jsonb) then
    raise exception 'ati_not_allowed';
  end if;
  update public.ati_members set person_id = p_person where tree_id = p_tree and user_id = auth.uid();
exception when unique_violation then raise exception 'ati_claimed';
end $$;

create or replace function public.ati_claims(p_tree uuid) returns table (person_id text, user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select m.person_id, m.user_id, coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), '')::text
    from public.ati_members m join auth.users u on u.id = m.user_id
   where m.tree_id = p_tree and m.person_id is not null and public.ati_role(p_tree) is not null
$$;

create or replace function public.ati_release(p_tree uuid, p_person text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.ati_role(p_tree) is distinct from 'owner' then raise exception 'ati_not_allowed'; end if;
  update public.ati_members set person_id = null where tree_id = p_tree and person_id = p_person;
end $$;

-- ── 2. Editing ──────────────────────────────────────────────────────
-- Somebody who may only look can still edit the profile they claimed, but
-- not who it is related to. Checks access itself, so it runs as definer.
create or replace function public.ati_patch_person(p_tree uuid, p_id text, p_patch jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r text := public.ati_role(p_tree);
begin
  if r is null or jsonb_typeof(p_patch) is distinct from 'object' then return false; end if;
  if r not in ('owner', 'editor') then
    if not exists (select 1 from public.ati_members where tree_id = p_tree and user_id = auth.uid() and person_id = p_id) then return false; end if;
    p_patch := p_patch - array['parents', 'partners', 'gone', 'dy', 'at'];
  end if;
  update public.ati_people set data = data || p_patch where tree_id = p_tree and id = p_id;
  return found;
end $$;

-- ── 3. Looking without an account ───────────────────────────────────
create or replace function public.ati_view_tree(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'name', t.name, 'role', i.role, 'people', coalesce(
           (select jsonb_object_agg(p.id, p.data - array['phone', 'email']) from public.ati_people p where p.tree_id = t.id), '{}'::jsonb))
    from public.ati_invites i join public.ati_trees t on t.id = i.tree_id
   where i.token = p_token and i.expires_at > now()
$$;

-- The page sends the link's token in the x-ati-link header, which lets it
-- show that one tree's private photos.
create or replace function public.ati_link_photo(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  k := nullif(current_setting('request.headers', true), '')::json->>'x-ati-link';
  return k is not null and exists (select 1 from public.ati_invites
    where token = k and expires_at > now() and tree_id::text = split_part(p_name, '/', 1));
exception when others then return false;
end $$;

-- Members who claimed a profile may add photos.
create or replace function public.ati_path_claimed(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ati_members
   where tree_id::text = split_part(p_name, '/', 1) and user_id = auth.uid() and person_id is not null)
$$;

revoke all on function public.ati_set_me(uuid, text), public.ati_claims(uuid), public.ati_release(uuid, text),
  public.ati_patch_person(uuid, text, jsonb), public.ati_view_tree(text), public.ati_link_photo(text),
  public.ati_path_claimed(text) from public, anon, authenticated;
grant execute on function public.ati_set_me(uuid, text), public.ati_claims(uuid), public.ati_release(uuid, text),
  public.ati_patch_person(uuid, text, jsonb), public.ati_path_claimed(text) to authenticated;
grant execute on function public.ati_view_tree(text) to anon, authenticated;
grant execute on function public.ati_link_photo(text) to anon;

drop policy if exists ati_photos_link on storage.objects;
create policy ati_photos_link on storage.objects for select to anon
  using (bucket_id = 'ati-photos' and public.ati_link_photo(name));
drop policy if exists ati_photos_insert on storage.objects;
create policy ati_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ati-photos' and (public.ati_path_role(name) in ('owner', 'editor') or public.ati_path_claimed(name)));
-- Without edit rights, only photos you added yourself.
drop policy if exists ati_photos_delete on storage.objects;
create policy ati_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ati-photos' and (public.ati_path_role(name) in ('owner', 'editor')
    or (public.ati_path_claimed(name) and owner_id = (select auth.uid())::text)));

-- ── 4. Tell the API, and show that it worked ────────────────────────
notify pgrst, 'reload schema';
select 'ATI SCRIPT 2 IS ON' as result, count(*) as functions_found_should_be_7
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('ati_set_me', 'ati_claims', 'ati_release', 'ati_patch_person', 'ati_view_tree', 'ati_link_photo', 'ati_path_claimed');
