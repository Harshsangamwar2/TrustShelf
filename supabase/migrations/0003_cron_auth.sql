-- The scheduled job proves who it is with a random secret that lives only inside the database (Vault).
-- The notify function asks this RPC whether the secret it received is right, so nothing has to be copied between systems.
-- plpgsql on purpose: the Vault schema only exists on Supabase, and plpgsql resolves it at call time.
create or replace function public.check_cron_secret(p text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p is null or length(p) < 16 then return false; end if;
  return exists (select 1 from vault.decrypted_secrets where name = 'trustshelf_cron_secret' and decrypted_secret = p);
end $$;
revoke execute on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;
