-- TrustShelf v2 — initial schema, RLS, RPCs.
-- Target: Supabase Postgres 15+. Enforcement lives here (RLS + SECURITY DEFINER RPCs),
-- never in the client. Clients never supply business_id / user_id; triggers and RPCs derive them.

-- ───────────────────────── helpers ─────────────────────────

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ───────────────────────── tables ─────────────────────────

create table public.businesses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  timezone    text not null default 'Asia/Kolkata',
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- Join codes live apart from `businesses` so employees (who can read their business row) never see them.
create table public.business_secrets (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  join_code   text not null unique,
  rotated_at  timestamptz not null default now()
);

create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  business_id  uuid not null references public.businesses(id) on delete cascade,
  role         text not null check (role in ('owner','employee')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  created_at   timestamptz not null default now()
);
create index profiles_business_idx on public.profiles (business_id);

-- Helpers used inside RLS policies. SECURITY DEFINER so they can read profiles without recursion.
create or replace function public.current_business_id() returns uuid
language sql stable security definer set search_path = public as $$
  select business_id from public.profiles where id = auth.uid()
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'owner' from public.profiles where id = auth.uid()), false)
$$;

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  code                text not null check (code ~ '^FS-[0-9A-F]{8}$'),
  name                text not null check (char_length(btrim(name)) between 1 and 120),
  brand               text check (char_length(brand) <= 80),
  category            text check (char_length(category) <= 60),
  barcode             text check (char_length(barcode) <= 32),
  batch               text check (char_length(batch) <= 40),
  mfg_date            date,
  expiry_date         date not null,
  quantity            integer not null default 0 check (quantity >= 0),
  low_stock_threshold integer not null default 10 check (low_stock_threshold >= 0),
  unit                text not null default 'units' check (char_length(unit) between 1 and 20),
  recall_status       text not null default 'none' check (recall_status in ('none','recall')),
  recall_reason       text check (char_length(recall_reason) <= 500),
  recall_date         date,
  low_stock_episode   integer not null default 0,
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (business_id, code)
);
create unique index products_business_barcode_uq
  on public.products (business_id, barcode) where barcode is not null and barcode <> '';
create index products_business_expiry_idx on public.products (business_id, expiry_date);

create table public.scans (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  code        text not null check (char_length(code) between 1 and 64),
  found       boolean not null default false,
  method      text not null check (method in ('camera','manual')),
  created_at  timestamptz not null default now()
);
create index scans_business_idx on public.scans (business_id, created_at desc);
create index scans_user_idx on public.scans (user_id, created_at desc);

create table public.notification_prefs (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  expiry_enabled    boolean not null default true,
  low_stock_enabled boolean not null default true,
  expiry_lead_days  integer not null default 2 check (expiry_lead_days between 1 and 7),
  updated_at        timestamptz not null default now()
);

create table public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  business_id     uuid not null references public.businesses(id) on delete cascade,
  endpoint        text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 2048),
  p256dh          text not null check (char_length(p256dh) between 1 and 256),
  auth            text not null check (char_length(auth) between 1 and 128),
  user_agent      text check (char_length(user_agent) <= 300),
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  last_error      text,
  fail_count      integer not null default 0
);
create index push_subs_user_idx on public.push_subscriptions (user_id);

create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('expiry_soon','expiry_today','expired','low_stock','test')),
  product_id    uuid references public.products(id) on delete cascade,
  title         text not null,
  body          text not null default '',
  dedupe_key    text not null,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  push_sent_at  timestamptz,
  push_attempts integer not null default 0,
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_pending_idx on public.notifications (created_at) where push_sent_at is null;

create table public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,
  action      text not null,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_business_idx on public.audit_log (business_id, created_at desc);

-- ───────────────────────── triggers ─────────────────────────

create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();
create trigger prefs_updated_at before update on public.notification_prefs
  for each row execute function public.set_updated_at();

create or replace function public.gen_product_code() returns text
language sql volatile as $$
  select 'FS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
$$;

-- BEFORE INSERT: derive tenant + author from the session (never from the client), generate/validate the code.
create or replace function public.products_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_biz uuid;
  n int := 0;
begin
  if auth.uid() is not null then
    v_biz := public.current_business_id();
    if v_biz is null then raise exception 'Not a member of a business'; end if;
    new.business_id := v_biz;
    new.created_by  := auth.uid();
  end if;

  if new.code is null or new.code = '' then
    loop
      new.code := public.gen_product_code();
      exit when not exists (select 1 from public.products where business_id = new.business_id and code = new.code);
      n := n + 1;
      if n > 20 then raise exception 'Could not generate a unique product code'; end if;
    end loop;
  end if;

  new.low_stock_episode := case when new.low_stock_threshold > 0 and new.quantity < new.low_stock_threshold then 1 else 0 end;
  return new;
end $$;
create trigger products_bi before insert on public.products
  for each row execute function public.products_before_insert();

-- BEFORE UPDATE: immutable columns; low-stock episode bumps only when crossing into "low".
create or replace function public.products_before_update() returns trigger
language plpgsql as $$
declare
  was_low boolean := old.low_stock_threshold > 0 and old.quantity < old.low_stock_threshold;
  is_low  boolean := new.low_stock_threshold > 0 and new.quantity < new.low_stock_threshold;
begin
  new.business_id := old.business_id;
  new.code        := old.code;
  new.created_by  := old.created_by;
  new.created_at  := old.created_at;
  new.low_stock_episode := case when is_low and not was_low then old.low_stock_episode + 1 else old.low_stock_episode end;
  return new;
end $$;
create trigger products_bu before update on public.products
  for each row execute function public.products_before_update();

create or replace function public.scans_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.business_id := public.current_business_id();
    if new.business_id is null then raise exception 'Not a member of a business'; end if;
  end if;
  return new;
end $$;
create trigger scans_bi before insert on public.scans
  for each row execute function public.scans_before_insert();

-- Audit for direct product changes made by the owner (stock adjustments are audited by the RPC).
create or replace function public.products_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (business_id, user_id, action, detail)
    values (new.business_id, auth.uid(), 'product_created', jsonb_build_object('product_id', new.id, 'code', new.code, 'name', new.name));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (business_id, user_id, action, detail)
    values (old.business_id, auth.uid(), 'product_deleted', jsonb_build_object('product_id', old.id, 'code', old.code, 'name', old.name));
  elsif tg_op = 'UPDATE' and (new.recall_status, new.recall_reason) is distinct from (old.recall_status, old.recall_reason) then
    insert into public.audit_log (business_id, user_id, action, detail)
    values (new.business_id, auth.uid(), 'recall_changed',
            jsonb_build_object('product_id', new.id, 'name', new.name, 'from', old.recall_status, 'to', new.recall_status));
  end if;
  return coalesce(new, old);
end $$;
create trigger products_audit_t after insert or update or delete on public.products
  for each row execute function public.products_audit();

-- ───────────────────────── RLS ─────────────────────────

alter table public.businesses         enable row level security;
alter table public.business_secrets   enable row level security;   -- no policies: RPC access only
alter table public.profiles           enable row level security;
alter table public.products           enable row level security;
alter table public.scans              enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notifications      enable row level security;
alter table public.audit_log          enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (id = public.current_business_id());

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or business_id = public.current_business_id());

create policy products_select on public.products for select to authenticated
  using (business_id = public.current_business_id());
create policy products_insert on public.products for insert to authenticated
  with check (business_id = public.current_business_id() and public.is_owner());
create policy products_update on public.products for update to authenticated
  using (business_id = public.current_business_id() and public.is_owner())
  with check (business_id = public.current_business_id() and public.is_owner());
create policy products_delete on public.products for delete to authenticated
  using (business_id = public.current_business_id() and public.is_owner());

create policy scans_select on public.scans for select to authenticated
  using (business_id = public.current_business_id() and (public.is_owner() or user_id = auth.uid()));
create policy scans_insert on public.scans for insert to authenticated
  with check (
    business_id = public.current_business_id() and user_id = auth.uid()
    and (product_id is null or exists (
      select 1 from public.products p where p.id = product_id and p.business_id = public.current_business_id()))
  );

create policy prefs_select on public.notification_prefs for select to authenticated using (user_id = auth.uid());
create policy prefs_insert on public.notification_prefs for insert to authenticated
  with check (user_id = auth.uid() and public.current_business_id() is not null);
create policy prefs_update on public.notification_prefs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy push_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());

create policy audit_select on public.audit_log for select to authenticated
  using (business_id = public.current_business_id() and public.is_owner());

-- ───────────────────────── table grants (least privilege) ─────────────────────────

revoke all on all tables in schema public from anon, authenticated;
grant select on public.businesses, public.profiles, public.products, public.scans,
                public.notification_prefs, public.push_subscriptions, public.notifications,
                public.audit_log to authenticated;
grant insert, update, delete on public.products to authenticated;
grant insert on public.scans to authenticated;
grant insert, update on public.notification_prefs to authenticated;
grant delete on public.push_subscriptions to authenticated;
grant all on all tables in schema public to service_role;

-- ───────────────────────── RPCs ─────────────────────────

create or replace function public.new_join_code() returns text
language sql volatile as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
$$;

create or replace function public.create_business(
  p_business_name text, p_display_name text, p_timezone text default 'Asia/Kolkata')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_biz uuid;
  v_name text := btrim(coalesce(p_business_name, ''));
  v_disp text := btrim(coalesce(p_display_name, ''));
  v_tz text := coalesce(nullif(btrim(p_timezone), ''), 'Asia/Kolkata');
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'Business name must be 2–80 characters'; end if;
  if char_length(v_disp) < 1 or char_length(v_disp) > 60 then raise exception 'Your name must be 1–60 characters'; end if;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then raise exception 'Unknown time zone'; end if;
  if exists (select 1 from public.profiles where id = v_uid) then raise exception 'You already belong to a business'; end if;

  insert into public.businesses (name, timezone, created_by) values (v_name, v_tz, v_uid) returning id into v_biz;
  insert into public.business_secrets (business_id, join_code) values (v_biz, public.new_join_code());
  insert into public.profiles (id, business_id, role, display_name) values (v_uid, v_biz, 'owner', v_disp);
  insert into public.notification_prefs (user_id) values (v_uid) on conflict (user_id) do nothing;
  insert into public.audit_log (business_id, user_id, action, detail) values (v_biz, v_uid, 'business_created', jsonb_build_object('name', v_name));
  return v_biz;
end $$;

create or replace function public.join_business(p_join_code text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_join_code, '')));
  v_biz uuid;
  v_disp text := btrim(coalesce(p_display_name, ''));
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  if char_length(v_disp) < 1 or char_length(v_disp) > 60 then raise exception 'Your name must be 1–60 characters'; end if;
  if exists (select 1 from public.profiles where id = v_uid) then raise exception 'You already belong to a business'; end if;
  select business_id into v_biz from public.business_secrets where join_code = v_code;
  if v_biz is null then raise exception 'That join code is not valid. Check it with your business owner.'; end if;

  insert into public.profiles (id, business_id, role, display_name) values (v_uid, v_biz, 'employee', v_disp);
  insert into public.notification_prefs (user_id) values (v_uid) on conflict (user_id) do nothing;
  insert into public.audit_log (business_id, user_id, action, detail) values (v_biz, v_uid, 'member_joined', jsonb_build_object('name', v_disp));
  return v_biz;
end $$;

create or replace function public.get_join_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not public.is_owner() then raise exception 'Only the owner can see the join code'; end if;
  select join_code into v_code from public.business_secrets where business_id = public.current_business_id();
  return v_code;
end $$;

create or replace function public.rotate_join_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text := public.new_join_code(); v_biz uuid := public.current_business_id();
begin
  if not public.is_owner() then raise exception 'Only the owner can change the join code'; end if;
  update public.business_secrets set join_code = v_code, rotated_at = now() where business_id = v_biz;
  insert into public.audit_log (business_id, user_id, action) values (v_biz, auth.uid(), 'join_code_rotated');
  return v_code;
end $$;

create or replace function public.remove_member(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id(); v_role text;
begin
  if not public.is_owner() then raise exception 'Only the owner can remove team members'; end if;
  if p_user_id = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  select role into v_role from public.profiles where id = p_user_id and business_id = v_biz;
  if v_role is null then raise exception 'Team member not found'; end if;
  delete from public.push_subscriptions where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id and business_id = v_biz;
  delete from public.profiles where id = p_user_id and business_id = v_biz;
  insert into public.audit_log (business_id, user_id, action, detail)
  values (v_biz, auth.uid(), 'member_removed', jsonb_build_object('user_id', p_user_id));
end $$;

create or replace function public.adjust_stock(p_product_id uuid, p_delta integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id(); v_old int; v_new int;
begin
  if auth.uid() is null or v_biz is null then raise exception 'Please sign in first'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then raise exception 'Enter a stock change between 1 and 100000'; end if;
  select quantity into v_old from public.products where id = p_product_id and business_id = v_biz for update;
  if not found then raise exception 'Product not found'; end if;
  v_new := greatest(0, v_old + p_delta);
  update public.products set quantity = v_new where id = p_product_id;
  insert into public.audit_log (business_id, user_id, action, detail)
  values (v_biz, auth.uid(), 'stock_adjusted', jsonb_build_object('product_id', p_product_id, 'from', v_old, 'to', v_new));
  return v_new;
end $$;

create or replace function public.import_local_products(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_biz uuid := public.current_business_id();
  it jsonb; v_ins int := 0; v_skip int := 0;
  v_name text; v_barcode text; v_exp date; v_mfg date; v_code text; v_qty int; v_recall boolean;
begin
  if not public.is_owner() then raise exception 'Only the owner can import products'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Nothing to import'; end if;
  if jsonb_array_length(p_items) > 1000 then raise exception 'Import at most 1000 products at a time'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    begin
      if coalesce((it->>'isDemo')::boolean, false) and not coalesce((it->>'includeDemo')::boolean, false) then
        v_skip := v_skip + 1; continue;
      end if;
      v_name := left(btrim(coalesce(it->>'name', '')), 120);
      v_barcode := nullif(left(btrim(coalesce(it->>'barcode', '')), 32), '');
      v_exp := nullif(it->>'expiryDate', '')::date;
      v_mfg := nullif(it->>'mfgDate', '')::date;
      v_qty := greatest(0, coalesce(nullif(it->>'quantity', '')::numeric, 0)::int);
      v_recall := coalesce(it->>'recallStatus', 'none') = 'recall';
      if v_name = '' or v_exp is null then v_skip := v_skip + 1; continue; end if;

      if v_barcode is not null and exists (select 1 from public.products where business_id = v_biz and barcode = v_barcode) then
        v_skip := v_skip + 1; continue;
      end if;
      if v_barcode is null and exists (select 1 from public.products where business_id = v_biz and name = v_name
            and coalesce(batch, '') = coalesce(it->>'batch', '') and expiry_date = v_exp) then
        v_skip := v_skip + 1; continue;
      end if;

      -- keep the legacy product ID (printed QR labels!) when valid and free
      v_code := upper(coalesce(it->>'id', ''));
      if v_code !~ '^FS-[0-9A-F]{8}$' or exists (select 1 from public.products where business_id = v_biz and code = v_code) then
        v_code := null;
      end if;

      insert into public.products (code, name, brand, category, barcode, batch, mfg_date, expiry_date, quantity,
                                   recall_status, recall_reason, recall_date)
      values (v_code, v_name, left(it->>'brand', 80), left(it->>'category', 60), v_barcode, left(it->>'batch', 40), v_mfg, v_exp, v_qty,
              case when v_recall then 'recall' else 'none' end,
              case when v_recall then left(it #>> '{recallInfo,reason}', 500) end,
              case when v_recall then nullif(it #>> '{recallInfo,date}', '')::date end);
      v_ins := v_ins + 1;
    exception when others then
      v_skip := v_skip + 1;
    end;
  end loop;

  insert into public.audit_log (business_id, user_id, action, detail)
  values (v_biz, auth.uid(), 'legacy_import', jsonb_build_object('inserted', v_ins, 'skipped', v_skip));
  return jsonb_build_object('inserted', v_ins, 'skipped', v_skip);
end $$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text) returns void
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id();
begin
  if auth.uid() is null or v_biz is null then raise exception 'Please sign in first'; end if;
  insert into public.push_subscriptions (user_id, business_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), v_biz, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, business_id = excluded.business_id, p256dh = excluded.p256dh,
        auth = excluded.auth, user_agent = excluded.user_agent, fail_count = 0, last_error = null;
end $$;

create or replace function public.delete_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- ───────────────────────── scheduled alerting (service_role only) ─────────────────────────

create or replace function public.generate_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with ctx as (
    select p.*, (p.expiry_date - (now() at time zone b.timezone)::date) as d
    from public.products p join public.businesses b on b.id = p.business_id
  ),
  rcpt as (
    select pr.id as user_id, pr.business_id,
           coalesce(np.expiry_enabled, true) as exp_on,
           coalesce(np.low_stock_enabled, true) as low_on,
           coalesce(np.expiry_lead_days, 2) as lead
    from public.profiles pr left join public.notification_prefs np on np.user_id = pr.id
  ),
  cand as (
    select r.user_id, c.business_id, c.id as product_id,
      case when c.d < 0 then 'expired' when c.d = 0 then 'expiry_today' else 'expiry_soon' end as kind,
      case when c.d < 0 then 'Expired: ' || c.name
           when c.d = 0 then 'Expires today: ' || c.name
           else 'Expiring in ' || c.d || (case when c.d = 1 then ' day' else ' days' end) || ': ' || c.name end as title,
      case when c.d < 0 then 'Expired ' || (-c.d) || (case when c.d = -1 then ' day' else ' days' end) || ' ago · ' || c.quantity || ' ' || c.unit || ' still in stock. Take it off the shelf.'
           when c.d = 0 then c.quantity || ' ' || c.unit || ' in stock. Sell or remove today.'
           else 'Expires ' || to_char(c.expiry_date, 'DD Mon') || ' · ' || c.quantity || ' ' || c.unit || ' in stock.' end as body,
      (case when c.d < 0 then 'expired' when c.d = 0 then 'expiry_today' else 'expiry_soon' end)
        || ':' || c.id || ':' || c.expiry_date as dedupe_key
    from ctx c join rcpt r on r.business_id = c.business_id
    where r.exp_on and c.quantity > 0 and c.d between -7 and r.lead
    union all
    select r.user_id, c.business_id, c.id,
      'low_stock',
      case when c.quantity = 0 then 'Out of stock: ' || c.name else 'Low stock: ' || c.name end,
      case when c.quantity = 0 then 'No units left. Reorder now.'
           else 'Only ' || c.quantity || ' ' || c.unit || ' left (alert level ' || c.low_stock_threshold || ').' end,
      'low_stock:' || c.id || ':' || c.low_stock_episode
    from ctx c join rcpt r on r.business_id = c.business_id
    where r.low_on and c.low_stock_threshold > 0 and c.quantity < c.low_stock_threshold
  )
  insert into public.notifications (business_id, user_id, kind, product_id, title, body, dedupe_key)
  select business_id, user_id, kind, product_id, title, body, dedupe_key from cand
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics n = row_count;

  delete from public.notifications where created_at < now() - interval '90 days';
  return n;
end $$;

-- Atomically claim notifications for delivery (prevents duplicate pushes if two runs overlap).
create or replace function public.claim_pending_notifications(p_limit integer default 500)
returns setof public.notifications language sql security definer set search_path = public as $$
  update public.notifications n set push_attempts = n.push_attempts + 1
  where n.id in (
    select id from public.notifications
    where push_sent_at is null and push_attempts < 3 and created_at > now() - interval '24 hours' and kind <> 'test'
    order by created_at limit greatest(1, least(p_limit, 2000)) for update skip locked)
  returning n.*
$$;

-- ───────────────────────── function privileges ─────────────────────────

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.current_business_id(), public.is_owner() to authenticated;
grant execute on function
  public.create_business(text, text, text), public.join_business(text, text), public.get_join_code(),
  public.rotate_join_code(), public.remove_member(uuid), public.adjust_stock(uuid, integer),
  public.import_local_products(jsonb), public.mark_notifications_read(uuid[]),
  public.save_push_subscription(text, text, text, text), public.delete_push_subscription(text)
  to authenticated;
grant execute on all functions in schema public to service_role;
