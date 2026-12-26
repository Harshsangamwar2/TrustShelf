-- Anyone in a shop can switch to the owner role (no-login model: whoever has the app can manage it).
create or replace function public.claim_owner() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  update public.profiles set role = 'owner', display_name = case when display_name ~* '^employee(-[0-9]+)?$' then 'Owner' else display_name end where id = auth.uid();
  if not found then raise exception 'No shop found for this device'; end if;
end $$;
revoke execute on function public.claim_owner() from public, anon;
grant execute on function public.claim_owner() to authenticated;
