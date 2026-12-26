-- Employee permissions, store details and profile name.
alter table public.profiles add column if not exists can_adjust_stock boolean not null default true;
alter table public.profiles add column if not exists can_edit_products boolean not null default false;

create or replace function public.can_edit_products() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'owner' or can_edit_products from public.profiles where id = auth.uid()), false)
$$;

drop policy if exists products_insert on public.products;
drop policy if exists products_update on public.products;
drop policy if exists products_delete on public.products;
create policy products_insert on public.products for insert to authenticated
  with check (business_id = public.current_business_id() and public.can_edit_products());
create policy products_update on public.products for update to authenticated
  using (business_id = public.current_business_id() and public.can_edit_products())
  with check (business_id = public.current_business_id() and public.can_edit_products());
create policy products_delete on public.products for delete to authenticated
  using (business_id = public.current_business_id() and public.can_edit_products());

create or replace function public.adjust_stock(p_product_id uuid, p_delta integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id(); v_old int; v_new int; v_ok boolean;
begin
  if auth.uid() is null or v_biz is null then raise exception 'Please sign in first'; end if;
  select (role = 'owner' or can_adjust_stock) into v_ok from public.profiles where id = auth.uid();
  if not coalesce(v_ok, false) then raise exception 'The owner has not allowed you to change stock'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then raise exception 'Enter a stock change between 1 and 100000'; end if;
  select quantity into v_old from public.products where id = p_product_id and business_id = v_biz for update;
  if not found then raise exception 'Product not found'; end if;
  v_new := greatest(0, v_old + p_delta);
  update public.products set quantity = v_new where id = p_product_id;
  insert into public.audit_log (business_id, user_id, action, detail)
  values (v_biz, auth.uid(), 'stock_adjusted', jsonb_build_object('product_id', p_product_id, 'from', v_old, 'to', v_new));
  return v_new;
end $$;

create or replace function public.set_member_permissions(p_user_id uuid, p_adjust_stock boolean, p_edit_products boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id(); v_role text;
begin
  if not public.is_owner() then raise exception 'Only the owner can change permissions'; end if;
  select role into v_role from public.profiles where id = p_user_id and business_id = v_biz;
  if v_role is null then raise exception 'Team member not found'; end if;
  if v_role = 'owner' then raise exception 'The owner always has every permission'; end if;
  update public.profiles set can_adjust_stock = coalesce(p_adjust_stock, true), can_edit_products = coalesce(p_edit_products, false) where id = p_user_id;
  insert into public.audit_log (business_id, user_id, action, detail)
  values (v_biz, auth.uid(), 'permissions_changed', jsonb_build_object('user_id', p_user_id, 'adjust_stock', p_adjust_stock, 'edit_products', p_edit_products));
end $$;

create or replace function public.update_business(p_name text, p_timezone text) returns void
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := public.current_business_id();
begin
  if not public.is_owner() then raise exception 'Only the owner can change store details'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 or char_length(p_name) > 80 then raise exception 'Shop name must be 2 to 80 characters'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then raise exception 'Unknown time zone'; end if;
  update public.businesses set name = trim(p_name), timezone = p_timezone where id = v_biz;
end $$;

create or replace function public.update_my_name(p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(p_name) > 60 then raise exception 'Name must be 1 to 60 characters'; end if;
  update public.profiles set display_name = trim(p_name) where id = auth.uid();
end $$;

revoke execute on function public.set_member_permissions(uuid, boolean, boolean), public.update_business(text, text), public.update_my_name(text), public.can_edit_products() from public, anon;
grant execute on function public.set_member_permissions(uuid, boolean, boolean), public.update_business(text, text), public.update_my_name(text), public.can_edit_products() to authenticated;
