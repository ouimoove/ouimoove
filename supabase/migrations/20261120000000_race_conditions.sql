-- Race conditions: every read-then-write that two people (or the PayDunya
-- webhook and the buyer's browser) could run at the same time is replaced by
-- a single conditional UPDATE or done under a row lock, inside one
-- transaction.
--
-- Run this BEFORE deploying the edge functions and the site that call these
-- functions. It only adds things; nothing existing is dropped.

-- ═══════════════════════════════════════════════════════════════════
-- 0. New states
-- ═══════════════════════════════════════════════════════════════════

-- 'refunding': an approved refund is being paid out. Check-in refuses these
-- orders, so a ticket can't be scanned while its money is going back.
alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
  check (payment_status = any (array['pending', 'paid', 'failed', 'refunding', 'refunded']));

-- When a resale listing was reserved, so an abandoned checkout can expire.
alter table public.ticket_listings add column if not exists reserved_at timestamptz;

-- One open listing per ticket: two "Revendre" clicks can't list it twice.
create unique index if not exists ticket_listings_one_open_per_item
  on public.ticket_listings (order_item_id)
  where status in ('active', 'reserved');

-- Never more sold than on sale. Organizers lowering the total below what is
-- already sold get the sold count instead (the row is locked by the UPDATE).
create or replace function public.ticket_types_keep_total()
returns trigger language plpgsql as $$
begin
  if new.quantity_total < new.quantity_sold then
    new.quantity_total := new.quantity_sold;
  end if;
  return new;
end;
$$;
drop trigger if exists ticket_types_keep_total on public.ticket_types;
create trigger ticket_types_keep_total
  before insert or update of quantity_total, quantity_sold on public.ticket_types
  for each row execute function public.ticket_types_keep_total();


-- ═══════════════════════════════════════════════════════════════════
-- 1. Completing a paid order (PayDunya webhook + browser return)
-- ═══════════════════════════════════════════════════════════════════
-- Before: the order was claimed, then items were inserted and each ticket
-- count was read and written back in separate calls. Two orders for the same
-- ticket lost increments, and a crash halfway left a "paid" order with no
-- tickets that no retry could fix. Now it is one transaction: claim, lock the
-- ticket rows (in id order, so two orders can't deadlock), add, count.
create or replace function public.complete_cart_order(p_order uuid, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l          record;
  v_oversold jsonb := '[]'::jsonb;
begin
  update public.orders set payment_status = 'paid'
   where id = p_order and payment_status = 'pending';
  if not found then
    return jsonb_build_object('completed', false);
  end if;

  perform 1 from public.ticket_types
   where id in (select (x ->> 'ticket_type_id')::uuid from jsonb_array_elements(p_lines) x)
   order by id
   for update;

  for l in
    select (x ->> 'event_id')::uuid       as event_id,
           (x ->> 'ticket_type_id')::uuid as ticket_type_id,
           (x ->> 'qty')::int             as qty,
           (x ->> 'price')::int           as price
      from jsonb_array_elements(p_lines) x
  loop
    insert into public.order_items (order_id, event_id, ticket_type_id, quantity, unit_price_cfa)
    values (p_order, l.event_id, l.ticket_type_id, l.qty, l.price);

    if exists (select 1 from public.ticket_types
                where id = l.ticket_type_id and quantity_sold + l.qty > quantity_total) then
      v_oversold := v_oversold || to_jsonb(l.ticket_type_id::text);
    end if;

    update public.ticket_types
       set quantity_sold = least(quantity_sold + l.qty, quantity_total)
     where id = l.ticket_type_id;
  end loop;

  update public.pending_payments set status = 'completed', completed_at = now()
   where order_id = p_order;

  return jsonb_build_object('completed', true, 'oversold', v_oversold);
end;
$$;

-- Resale: the order row is locked first, then the listing, so the second
-- caller sees "already paid" instead of "listing not reserved".
create or replace function public.complete_resale_order(p_order uuid, p_user uuid, p_listing uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  li       public.ticket_listings%rowtype;
begin
  select payment_status into v_status from public.orders where id = p_order for update;
  if not found or v_status <> 'pending' then
    return jsonb_build_object('completed', false, 'already', coalesce(v_status = 'paid', false));
  end if;

  select * into li from public.ticket_listings where id = p_listing for update;
  if not found or li.status <> 'reserved' or li.buyer_id is distinct from p_user then
    return jsonb_build_object('completed', false, 'error', 'listing_not_reserved');
  end if;

  update public.orders set payment_status = 'paid' where id = p_order;

  insert into public.order_items (order_id, event_id, ticket_type_id, quantity, unit_price_cfa, is_resale)
  values (p_order, li.event_id, li.ticket_type_id, li.quantity, li.ask_price_cfa, true);

  update public.order_items set resold = true where id = li.order_item_id;

  update public.ticket_listings
     set status = 'sold', buyer_order_id = p_order, sold_at = now()
   where id = p_listing;

  update public.pending_payments set status = 'completed', completed_at = now()
   where order_id = p_order;

  return jsonb_build_object('completed', true);
end;
$$;

-- Abandoned resale checkouts: PayDunya invoices expire after 30 minutes.
create or replace function public.release_expired_reservations()
returns integer
language sql
security definer
set search_path = public
as $$
  with released as (
    update public.ticket_listings
       set status = 'active', buyer_id = null, reserved_at = null
     where status = 'reserved' and reserved_at < now() - interval '40 minutes'
    returning 1
  )
  select count(*)::int from released;
$$;

revoke all on function public.complete_cart_order(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.complete_resale_order(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_expired_reservations() from public, anon, authenticated;
grant execute on function public.complete_cart_order(uuid, jsonb) to service_role;
grant execute on function public.complete_resale_order(uuid, uuid, uuid) to service_role;
grant execute on function public.release_expired_reservations() to service_role;


-- ═══════════════════════════════════════════════════════════════════
-- 2. Free tickets
-- ═══════════════════════════════════════════════════════════════════
-- Before: the browser inserted the order, then wrote quantity_sold back from
-- its own (possibly minutes-old) copy — and buyers aren't allowed to update
-- ticket_types at all, so free events were never counted and never sold out.
-- Now the ticket rows are locked, capacity is checked and counted in one go.
create or replace function public.claim_free_order(p_lines jsonb, p_buyer_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_order uuid := gen_random_uuid();
  l       record;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 20 then
    raise exception 'invalid_cart';
  end if;

  perform 1 from public.ticket_types
   where id in (select (x ->> 'ticket_type_id')::uuid from jsonb_array_elements(p_lines) x)
   order by id
   for update;

  -- Same ticket twice in the cart counts once, with the quantities added.
  for l in
    select tt.id, tt.event_id, tt.price_cfa, tt.quantity_sold, tt.quantity_total,
           e.status as event_status, e.event_date, sum((x ->> 'qty')::int) as qty
      from jsonb_array_elements(p_lines) x
      join public.ticket_types tt on tt.id = (x ->> 'ticket_type_id')::uuid
      join public.events e on e.id = tt.event_id
     group by tt.id, e.status, e.event_date
  loop
    if l.price_cfa <> 0 then raise exception 'not_free'; end if;
    if l.event_status <> 'published' then raise exception 'not_on_sale'; end if;
    if l.event_date::date < current_date then raise exception 'event_past'; end if;
    if l.qty < 1 or l.qty > 10 then raise exception 'invalid_quantity'; end if;
    if l.quantity_sold + l.qty > l.quantity_total then raise exception 'sold_out'; end if;
  end loop;

  if (select count(distinct (x ->> 'ticket_type_id')) from jsonb_array_elements(p_lines) x)
     <> (select count(*) from public.ticket_types
          where id in (select (x ->> 'ticket_type_id')::uuid from jsonb_array_elements(p_lines) x)) then
    raise exception 'not_on_sale';
  end if;

  insert into public.orders (id, user_id, buyer_name, buyer_email, total_cfa, payment_method, payment_status)
  values (v_order, v_uid, left(coalesce(nullif(btrim(p_buyer_name), ''), auth.email()), 120), auth.email(), 0, 'free', 'paid');

  for l in
    select tt.id, tt.event_id, sum((x ->> 'qty')::int) as qty
      from jsonb_array_elements(p_lines) x
      join public.ticket_types tt on tt.id = (x ->> 'ticket_type_id')::uuid
     group by tt.id
  loop
    insert into public.order_items (order_id, event_id, ticket_type_id, quantity, unit_price_cfa)
    values (v_order, l.event_id, l.id, l.qty, 0);
    update public.ticket_types set quantity_sold = quantity_sold + l.qty where id = l.id;
  end loop;

  return v_order;
end;
$$;

revoke all on function public.claim_free_order(jsonb, text) from public, anon;
grant execute on function public.claim_free_order(jsonb, text) to authenticated;


-- ═══════════════════════════════════════════════════════════════════
-- 3. Check-in at the door
-- ═══════════════════════════════════════════════════════════════════
-- Before: each scanner computed the new count from its own copy and wrote it,
-- so two staff scanning the same QR both let the holder in. Now the count is
-- raised by a single conditional UPDATE that refuses to go past the quantity.
-- The order row is share-locked, so a refund can't flip it mid check-in.

-- Whole order (or the part of it for one event): in or out.
create or replace function public.checkin_order(p_order uuid, p_event uuid default null, p_in boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed integer;
  v_total   integer;
begin
  perform 1 from public.orders where id = p_order and payment_status = 'paid' for share;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_paid');
  end if;

  if p_in then
    update public.order_items
       set checked_in = true, checked_in_count = quantity, checked_in_at = now(), checked_in_by = auth.uid()
     where order_id = p_order and (p_event is null or event_id = p_event)
       and not resold and public.is_event_organizer(event_id)
       and checked_in_count < quantity;
  else
    update public.order_items
       set checked_in = false, checked_in_count = 0, checked_in_at = null, checked_in_by = auth.uid()
     where order_id = p_order and (p_event is null or event_id = p_event)
       and not resold and public.is_event_organizer(event_id)
       and (checked_in or checked_in_count > 0);
  end if;
  get diagnostics v_changed = row_count;

  select count(*) into v_total from public.order_items
   where order_id = p_order and (p_event is null or event_id = p_event)
     and not resold and public.is_event_organizer(event_id);
  if v_total = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_tickets');
  end if;

  return jsonb_build_object('ok', true, 'changed', v_changed, 'already', v_changed = 0);
end;
$$;

-- Part of one line: let `p_count` more people in.
create or replace function public.checkin_item(p_item uuid, p_count integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid;
  v_new   integer;
  v_qty   integer;
begin
  if p_count is null or p_count < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid_count');
  end if;

  select order_id into v_order from public.order_items where id = p_item;
  perform 1 from public.orders where id = v_order and payment_status = 'paid' for share;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_paid');
  end if;

  update public.order_items
     set checked_in_count = checked_in_count + p_count,
         checked_in       = checked_in_count + p_count >= quantity,
         checked_in_at    = now(),
         checked_in_by    = auth.uid()
   where id = p_item and not resold and public.is_event_organizer(event_id)
     and checked_in_count + p_count <= quantity
  returning checked_in_count, quantity into v_new, v_qty;

  if not found then
    select checked_in_count, quantity into v_new, v_qty from public.order_items where id = p_item;
    return jsonb_build_object('ok', false, 'error', 'too_many', 'newCount', v_new, 'total', v_qty);
  end if;
  return jsonb_build_object('ok', true, 'newCount', v_new, 'total', v_qty);
end;
$$;

revoke all on function public.checkin_order(uuid, uuid, boolean) from public, anon;
revoke all on function public.checkin_item(uuid, integer) from public, anon;
grant execute on function public.checkin_order(uuid, uuid, boolean) to authenticated;
grant execute on function public.checkin_item(uuid, integer) to authenticated;


-- ═══════════════════════════════════════════════════════════════════
-- 4. Refunds
-- ═══════════════════════════════════════════════════════════════════
-- begin: lock the order, re-check nothing was scanned (in a fresh statement,
-- after the lock), and park it in 'refunding' so check-in refuses it while the
-- payout is out. finish: 'refunding' -> 'refunded' and return the tickets to
-- stock in one statement. cancel: back to 'paid' if the payout failed.
create or replace function public.begin_refund(p_order uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select payment_status into v_status from public.orders where id = p_order for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_status = 'refunding' then
    return jsonb_build_object('ok', true);           -- a retry of the same refund
  end if;
  if v_status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'not_paid');
  end if;
  if exists (select 1 from public.order_items
              where order_id = p_order and (checked_in or checked_in_count > 0)) then
    return jsonb_build_object('ok', false, 'error', 'checked_in');
  end if;
  if exists (select 1 from public.order_items
              where order_id = p_order and (is_resale or resold)) then
    return jsonb_build_object('ok', false, 'error', 'resale');
  end if;

  update public.orders set payment_status = 'refunding' where id = p_order;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.finish_refund(p_order uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.orders set payment_status = 'refunded'
   where id = p_order and payment_status = 'refunding';
  if not found then
    return false;
  end if;

  update public.ticket_types tt
     set quantity_sold = greatest(tt.quantity_sold - s.qty, 0)
    from (select ticket_type_id, sum(quantity)::int as qty
            from public.order_items
           where order_id = p_order and not is_resale
           group by ticket_type_id) s
   where tt.id = s.ticket_type_id;
  return true;
end;
$$;

create or replace function public.cancel_refund(p_order uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  with back as (
    update public.orders set payment_status = 'paid'
     where id = p_order and payment_status = 'refunding'
    returning 1
  )
  select exists (select 1 from back);
$$;

revoke all on function public.begin_refund(uuid) from public, anon, authenticated;
revoke all on function public.finish_refund(uuid) from public, anon, authenticated;
revoke all on function public.cancel_refund(uuid) from public, anon, authenticated;
grant execute on function public.begin_refund(uuid) to service_role;
grant execute on function public.finish_refund(uuid) to service_role;
grant execute on function public.cancel_refund(uuid) to service_role;


-- ═══════════════════════════════════════════════════════════════════
-- 5. Rate limiting
-- ═══════════════════════════════════════════════════════════════════
-- Before: SELECT ... FOR UPDATE finds no row on a first request, so two first
-- requests both INSERT and one fails on the primary key. One upsert instead.
create or replace function public.check_rate_limit(
  p_key text, p_max_count integer, p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.rate_limits as r (bucket_key, count, window_start)
  values (p_key, 1, now())
  on conflict (bucket_key) do update
     set count = case when now() - r.window_start > make_interval(secs => p_window_seconds)
                      then 1 else r.count + 1 end,
         window_start = case when now() - r.window_start > make_interval(secs => p_window_seconds)
                             then now() else r.window_start end
  returning count into v_count;
  return v_count <= p_max_count;
end;
$$;

grant execute on function public.check_rate_limit(text, integer, integer) to service_role;


-- ═══════════════════════════════════════════════════════════════════
-- 6. Sèvizi quote requests (5 per day)
-- ═══════════════════════════════════════════════════════════════════
-- Before: count, then insert — five requests sent at once all passed the
-- count. Now the count and the insert run under a per-user lock.
create or replace function public.sevizi_request_slot(
  p_user uuid, p_limit integer, p_wedding uuid, p_category text, p_city text,
  p_event_date date, p_guests integer, p_budget bigint, p_message text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('sevizi_request:' || p_user::text));
  if (select count(*) from public.wedding_sevizi_requests
       where user_id = p_user and created_at > now() - interval '1 day') >= p_limit then
    return null;
  end if;
  insert into public.wedding_sevizi_requests (user_id, wedding_id, category, city, event_date, guests, budget, message)
  values (p_user, p_wedding, p_category, p_city, p_event_date, p_guests, p_budget, p_message)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.sevizi_request_slot(uuid, integer, uuid, text, text, date, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.sevizi_request_slot(uuid, integer, uuid, text, text, date, integer, bigint, text) to service_role;


-- ═══════════════════════════════════════════════════════════════════
-- 7. Readable event links
-- ═══════════════════════════════════════════════════════════════════
-- Two events with the same title created at the same moment both picked the
-- same free slug and one insert failed on the unique index. Lock per slug.
create or replace function public.events_set_slug()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('event_slug:' || public.event_slug_base(new.title)));
    new.slug := public.event_unique_slug(new.title, new.id);
  else
    new.slug := old.slug;
  end if;
  return new;
end;
$$;


-- ═══════════════════════════════════════════════════════════════════
-- 8. Weddings
-- ═══════════════════════════════════════════════════════════════════
-- Partners editing different settings at once (e.g. one changes budget
-- envelopes while the other writes the hashtag story) overwrote each other's
-- whole `prefs` / `site` object. Merge only the keys that changed.
create or replace function public.merge_wedding_settings(p_wedding uuid, p_prefs jsonb default null, p_site jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.weddings%rowtype;
begin
  if not public.can_edit_wedding(p_wedding) then
    raise exception 'forbidden';
  end if;
  update public.weddings
     set prefs = case when p_prefs is null then prefs else coalesce(prefs, '{}'::jsonb) || p_prefs end,
         site  = case when p_site  is null then site  else coalesce(site,  '{}'::jsonb) || p_site  end
   where id = p_wedding
  returning * into w;
  return jsonb_build_object('prefs', w.prefs, 'site', w.site);
end;
$$;

revoke all on function public.merge_wedding_settings(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.merge_wedding_settings(uuid, jsonb, jsonb) to authenticated;

-- Accepting an invite: lock the row so two tabs can't both pass the check.
create or replace function public.accept_wedding_invite(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  m       public.wedding_members%rowtype;
  v_email text := lower(coalesce(auth.email(), ''));
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select * into m from public.wedding_members where invite_token = p_token for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  if m.status = 'accepted' then
    if m.user_id = auth.uid() then
      return jsonb_build_object('ok', true, 'wedding_id', m.wedding_id);
    end if;
    return jsonb_build_object('ok', false, 'error', 'already_used');
  end if;

  if m.email <> v_email then
    return jsonb_build_object('ok', false, 'error', 'email_mismatch',
                              'email_hint', left(m.email, 1) || '***@' || split_part(m.email, '@', 2));
  end if;

  update public.wedding_members
     set user_id = auth.uid(), status = 'accepted', accepted_at = now()
   where id = m.id;

  return jsonb_build_object('ok', true, 'wedding_id', m.wedding_id);
end;
$$;

grant execute on function public.accept_wedding_invite(text) to authenticated;

-- Public RSVP: the hourly/daily limits were counted, then the answer inserted,
-- so a burst of answers all passed the count. Lock per wedding first.
create or replace function public.submit_wedding_rsvp(
  p_slug       text,
  p_name       text,
  p_phone      text,
  p_attending  boolean,
  p_party_size integer,
  p_message    text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  w        public.weddings%rowtype;
  v_name   text := left(btrim(coalesce(p_name, '')), 120);
  v_phone  text := left(btrim(coalesce(p_phone, '')), 40);
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_msg    text := left(btrim(coalesce(p_message, '')), 1000);
  v_size   integer := least(greatest(coalesce(p_party_size, 1), 1), 20);
  v_ip     text := '';
  v_hash   text;
  v_guest  uuid;
begin
  if p_attending is null or char_length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into w from public.weddings
   where slug = lower(btrim(coalesce(p_slug, ''))) and site_published;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if w.site -> 'rsvp_open' = 'false'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;

  perform pg_advisory_xact_lock(hashtext('wedding_rsvp:' || w.id::text));

  begin
    v_ip := btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1));
  exception when others then
    v_ip := '';
  end;
  v_hash := md5(w.id::text || ':' || coalesce(nullif(v_ip, ''), 'unknown'));

  if (select count(*) from public.wedding_rsvps r
       where r.wedding_id = w.id and r.ip_hash = v_hash and r.created_at > now() - interval '1 hour') >= 15
     or (select count(*) from public.wedding_rsvps r
          where r.wedding_id = w.id and r.created_at > now() - interval '1 day') >= 1000 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if char_length(v_digits) >= 8 then
    select g.id into v_guest from public.wedding_guests g
     where g.wedding_id = w.id
       and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 8) = right(v_digits, 8)
     order by g.created_at
     limit 1;
  end if;
  if v_guest is null then
    select g.id into v_guest from public.wedding_guests g
     where g.wedding_id = w.id and lower(btrim(g.name)) = lower(v_name)
     order by g.created_at
     limit 1;
  end if;

  insert into public.wedding_rsvps (wedding_id, guest_id, name, phone, attending, party_size, message, ip_hash)
  values (w.id, v_guest, v_name, nullif(v_phone, ''), p_attending, v_size, nullif(v_msg, ''), v_hash);

  if v_guest is not null then
    update public.wedding_guests
       set rsvp = case when p_attending then 'yes' else 'no' end,
           rsvp_count = case when p_attending then v_size else 0 end
     where id = v_guest;
  end if;

  return jsonb_build_object('ok', true, 'matched', v_guest is not null);
end;
$$;

grant execute on function public.submit_wedding_rsvp(text, text, text, boolean, integer, text) to anon, authenticated;
