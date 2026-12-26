-- Prices, inventory-event notifications (stock updates, recalls), instant alert refresh, and clearing the inbox.
alter table public.products add column if not exists price numeric(10,2)
  check (price is null or (price >= 0 and price < 10000000));

alter table public.notifications add column if not exists cleared_at timestamptz;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('expiry_soon','expiry_today','expired','low_stock','test','stock_update','recall'));

-- Alert generation, optionally limited to one shop. generate_alerts() (cron) still covers every shop.
create or replace function public._generate_alerts(p_biz uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with ctx as (
    select p.*, (p.expiry_date - (now() at time zone b.timezone)::date) as d
    from public.products p join public.businesses b on b.id = p.business_id
    where p_biz is null or p.business_id = p_biz
  ),
  rcpt as (
    select pr.id as user_id, pr.business_id,
           coalesce(np.expiry_enabled, true) as exp_on,
           coalesce(np.low_stock_enabled, true) as low_on,
           coalesce(np.expiry_lead_days, 2) as lead
    from public.profiles pr left join public.notification_prefs np on np.user_id = pr.id
    where p_biz is null or pr.business_id = p_biz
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
  return n;
end $$;

create or replace function public.generate_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  n := public._generate_alerts(null);
  delete from public.notifications where created_at < now() - interval '90 days';
  return n;
end $$;

-- Called by the app right after stock or product changes so alerts appear immediately. Only touches the caller's shop.
create or replace function public.refresh_my_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id();
begin
  if auth.uid() is null or v_biz is null then raise exception 'Please sign in first'; end if;
  return public._generate_alerts(v_biz);
end $$;

-- Inventory events become notifications automatically.
create or replace function public.trg_product_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.quantity is distinct from old.quantity then
    insert into public.notifications (business_id, user_id, kind, product_id, title, body, dedupe_key, push_sent_at)
    select new.business_id, pr.id, 'stock_update', new.id, 'Stock updated: ' || new.name,
           'Now ' || new.quantity || ' ' || new.unit || ' (was ' || old.quantity || ').',
           'stock:' || new.id || ':' || to_char(now(), 'YYYYMMDDHH24'), now()
    from public.profiles pr where pr.business_id = new.business_id
    on conflict (user_id, dedupe_key) do update
      set title = excluded.title, body = excluded.body, created_at = now(), read_at = null, cleared_at = null;
  end if;
  if new.recall_status = 'recall' and (tg_op = 'INSERT' or old.recall_status is distinct from 'recall') then
    insert into public.notifications (business_id, user_id, kind, product_id, title, body, dedupe_key)
    select new.business_id, pr.id, 'recall', new.id, 'Recall: ' || new.name,
           coalesce(nullif(new.recall_reason, ''), 'This product has been recalled. Do not sell it.'),
           'recall:' || new.id || ':' || coalesce(new.recall_date::text, '')
    from public.profiles pr where pr.business_id = new.business_id
    on conflict (user_id, dedupe_key) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists products_events on public.products;
create trigger products_events after insert or update on public.products
  for each row execute function public.trg_product_events();

create or replace function public.clear_notifications(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.notifications set cleared_at = now(), read_at = coalesce(read_at, now())
   where user_id = auth.uid() and cleared_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public._generate_alerts(uuid), public.trg_product_events() from public, anon, authenticated;
revoke execute on function public.refresh_my_alerts(), public.clear_notifications(uuid[]) from public, anon;
grant execute on function public.refresh_my_alerts(), public.clear_notifications(uuid[]) to authenticated;
grant execute on function public._generate_alerts(uuid), public.trg_product_events(), public.generate_alerts() to service_role;
