-- Groupy background jobs (pg_cron + pg_net). Run once, after deploying the three Edge Functions
-- (docs/SUPABASE.md, step 8). Safe to re-run: jobs are replaced, secrets updated.
--
-- 1. In the Supabase SQL Editor (not in your repository), replace the two placeholders just below:
--      YOUR-PROJECT-REF  -> your project's reference (Project Settings -> General), e.g. abcdefghijklmno
--      YOUR-CRON-SECRET  -> the same long random string you set as the functions' CRON_SECRET secret
--    They are stored encrypted in Supabase Vault; the scheduled jobs read them from there, so the secret never
--    appears in the job list. Never commit the real values to this file.
-- 2. Press Run. Running the file again later with the placeholders left in keeps the stored values.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  project_url text := 'https://YOUR-PROJECT-REF.supabase.co';
  cron_secret text := 'YOUR-CRON-SECRET';
  -- Spelled in pieces, so a Find & Replace of the placeholders in the editor never changes this check.
  placeholders boolean := project_url like '%YOUR-' || 'PROJECT-REF%' or cron_secret = 'YOUR-' || 'CRON-SECRET';
  existing uuid;
begin
  if placeholders then
    if not exists (select 1 from vault.secrets where name = 'groupy_project_url')
       or not exists (select 1 from vault.secrets where name = 'groupy_cron_secret') then
      raise exception 'Replace the two placeholders at the top of cron.sql (the project reference and the cron secret, here in the SQL Editor), then run it again.';
    end if;
    raise notice 'Placeholders left in: keeping the project address and cron secret already stored in Vault.';
    return;
  end if;
  if project_url !~ '^https://[a-z0-9-]+\.supabase\.co$' then
    raise exception 'The project address should look like https://abcdefghijklmno.supabase.co (no slash at the end).';
  end if;
  if char_length(cron_secret) < 24 then
    raise exception 'Use a cron secret of at least 24 random characters (the same value as the CRON_SECRET function secret).';
  end if;

  select id into existing from vault.secrets where name = 'groupy_project_url';
  if existing is null then
    perform vault.create_secret(project_url, 'groupy_project_url', 'Groupy: Supabase project address for scheduled jobs');
  else
    perform vault.update_secret(existing, project_url);
  end if;
  existing := null;
  select id into existing from vault.secrets where name = 'groupy_cron_secret';
  if existing is null then
    perform vault.create_secret(cron_secret, 'groupy_cron_secret', 'Groupy: must equal the CRON_SECRET of the Edge Functions');
  else
    perform vault.update_secret(existing, cron_secret);
  end if;
end $$;

select cron.unschedule(jobname) from cron.job where jobname in ('groupy-push', 'groupy-ics-sync', 'groupy-purge');

-- Every minute: send due reminders (push function).
select cron.schedule('groupy-push', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'groupy_project_url') || '/functions/v1/push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'groupy_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
$job$);

-- Every 30 minutes: refresh connected calendars not synced in the last 25 minutes. One request per calendar, so
-- each gets the function's full time and CPU allowance and one slow calendar never holds up the rest.
select cron.schedule('groupy-ics-sync', '7,37 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'groupy_project_url') || '/functions/v1/ics-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'groupy_cron_secret')),
    body := jsonb_build_object('source_id', s.id),
    timeout_milliseconds := 30000)
  from public.calendar_sources s
  where s.kind = 'url' and s.enabled and (s.last_synced_at is null or s.last_synced_at < now() - interval '25 minutes')
  order by s.last_synced_at nulls first
  limit 500;
$job$);

-- Daily: drop sent reminders after 14 days, never-sent ones after 2 days, and old job logs (pg_cron writes one
-- row per run, about 3000 a day, which would otherwise fill the free plan's 500 MB).
select cron.schedule('groupy-purge', '17 3 * * *', $job$
  delete from public.notifications where sent_at < now() - interval '14 days';
  delete from public.notifications where sent_at is null and fire_at < now() - interval '2 days';
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$job$);
