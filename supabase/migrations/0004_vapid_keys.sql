-- Web Push signing keys (VAPID). The notify function generates them once, on first use, and stores them encrypted in Vault.
-- Nobody has to create, copy or paste them. Only service_role can read them. plpgsql so it resolves Vault at call time.
create or replace function public.get_vapid_keys() returns table (public_key text, private_key text)
language plpgsql security definer set search_path = public as $$
begin
  return query
    select (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_vapid_public'),
           (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_vapid_private')
    where exists (select 1 from vault.decrypted_secrets where name = 'trustshelf_vapid_private');
end $$;

-- First caller wins; later callers get the stored pair back, so two cold starts can never end up with different keys.
create or replace function public.init_vapid_keys(p_public text, p_private text) returns table (public_key text, private_key text)
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('trustshelf_vapid'));
  if not exists (select 1 from vault.secrets where name = 'trustshelf_vapid_private') then
    perform vault.create_secret(p_public, 'trustshelf_vapid_public');
    perform vault.create_secret(p_private, 'trustshelf_vapid_private');
  end if;
  return query select g.public_key, g.private_key from public.get_vapid_keys() g;
end $$;

revoke execute on function public.get_vapid_keys(), public.init_vapid_keys(text, text) from public, anon, authenticated;
grant execute on function public.get_vapid_keys(), public.init_vapid_keys(text, text) to service_role;
