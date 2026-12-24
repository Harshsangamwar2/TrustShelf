-- TrustShelf scheduled alerting. TEMPLATE: replace {{FUNCTION_URL}} (your https://<ref>.supabase.co/functions/v1/notify),
-- then run in the Supabase SQL Editor (see docs/DEPLOY.md step 2.7). Idempotent.

-- Supabase ships these extensions; enabling is a no-op if already on.
-- pg_cron  : the scheduler          pg_net : async HTTP from SQL        supabase_vault : encrypted secret store
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;

-- Secrets are kept in Vault so the cron command text never contains them.
-- The cron secret is generated right here, inside the database, the first time this runs. Nobody ever sees or copies it;
-- the notify function checks it through public.check_cron_secret (migration 0003). Re-running keeps the same secret.
do $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'trustshelf_notify_url';
  if v_id is null then perform vault.create_secret('{{FUNCTION_URL}}', 'trustshelf_notify_url');
  else perform vault.update_secret(v_id, '{{FUNCTION_URL}}'); end if;

  if not exists (select 1 from vault.secrets where name = 'trustshelf_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'trustshelf_cron_secret');
  end if;
end $$;

-- Three times a day: generate alerts + deliver pushes (the function does both for action "run").
-- pg_cron runs in UTC. 02:30, 08:30, 14:30 UTC = 8:00 AM, 2:00 PM, 8:00 PM India time.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'trustshelf-alerts') then
    perform cron.unschedule('trustshelf-alerts');
  end if;
end $$;

select cron.schedule(
  'trustshelf-alerts',
  '30 2,8,14 * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_notify_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_cron_secret')),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 25000
  );
  $job$
);
