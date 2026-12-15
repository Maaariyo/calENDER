-- Checks what the jobs in supabase/cron.sql do, against the stand-ins in cron_stub.sql (run.sh runs it after
-- tests.sql, in the same database, with the placeholders filled in as https://abcdefghijklmnop.supabase.co and
-- test-cron-secret-0123456789abcdef).
\set ON_ERROR_STOP 1
\o /dev/null
reset role;
set request.jwt.claim.sub = '';

\echo '20. Scheduled jobs (cron.sql)'
select test.ok((select count(*) from cron.job where jobname in ('groupy-push', 'groupy-ics-sync', 'groupy-purge')) = 3, 'three jobs scheduled once each');
select test.ok((select schedule from cron.job where jobname = 'groupy-push') = '* * * * *', 'reminders every minute');
select test.ok((select decrypted_secret from vault.decrypted_secrets where name = 'groupy_project_url') = 'https://abcdefghijklmnop.supabase.co', 'project address in Vault');
select test.ok((select decrypted_secret from vault.decrypted_secrets where name = 'groupy_cron_secret') = 'test-cron-secret-0123456789abcdef', 'cron secret in Vault');
select test.ok((select count(*) from vault.secrets where name like 'groupy_%') = 2, 'secrets stored once');
select test.ok((select bool_and(position('test-cron-secret' in command) = 0) from cron.job), 'the secret never appears in a job command');

-- The reminder job calls the push function with the secret.
truncate net.calls;
select command from cron.job where jobname = 'groupy-push' \gexec
select test.ok((select count(*) = 1 and min(url) = 'https://abcdefghijklmnop.supabase.co/functions/v1/push'
  and min(headers ->> 'x-cron-secret') = 'test-cron-secret-0123456789abcdef' from net.calls), 'push job posts to the push function');

-- The calendar job posts once per calendar that is due: a URL calendar, turned on, not synced in 25 minutes.
insert into public.calendar_sources (id, user_id, name, kind, url, color, enabled, last_synced_at) values
  ('c0000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000002', 'Never synced', 'url', 'https://a.example.com/1.ics', '#60a5fa', true, null),
  ('c0000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-000000000002', 'Synced an hour ago', 'url', 'https://a.example.com/2.ics', '#60a5fa', true, now() - interval '1 hour'),
  ('c0000000-0000-4000-8000-0000000000d3', '00000000-0000-4000-8000-000000000002', 'Synced just now', 'url', 'https://a.example.com/3.ics', '#60a5fa', true, now()),
  ('c0000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-000000000002', 'Turned off', 'url', 'https://a.example.com/4.ics', '#60a5fa', false, null),
  ('c0000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-000000000002', 'A file', 'file', null, '#60a5fa', true, null);
truncate net.calls;
select command from cron.job where jobname = 'groupy-ics-sync' \gexec
select test.ok((select count(*) from net.calls) = 2, 'one request per due calendar');
select test.ok((select array_agg(body ->> 'source_id' order by body ->> 'source_id') from net.calls)
  = array['c0000000-0000-4000-8000-0000000000d1', 'c0000000-0000-4000-8000-0000000000d2'], 'only the due calendars');
select test.ok((select bool_and(url = 'https://abcdefghijklmnop.supabase.co/functions/v1/ics-sync' and headers ->> 'x-cron-secret' = 'test-cron-secret-0123456789abcdef') from net.calls), 'posted to ics-sync with the secret');

-- The purge job keeps recent reminders and drops old ones.
insert into public.notifications (user_id, key, fire_at, title, sent_at) values
  ('00000000-0000-4000-8000-000000000002', 'purge:old-sent', now() - interval '20 days', 'Old', now() - interval '20 days'),
  ('00000000-0000-4000-8000-000000000002', 'purge:recent-sent', now() - interval '1 day', 'Recent', now() - interval '1 day'),
  ('00000000-0000-4000-8000-000000000002', 'purge:never-sent', now() - interval '3 days', 'Missed', null),
  ('00000000-0000-4000-8000-000000000002', 'purge:planned', now() + interval '3 days', 'Planned', null);
insert into cron.job_run_details (end_time) values (now() - interval '10 days'), (now());
select command from cron.job where jobname = 'groupy-purge' \gexec
select test.ok((select array_agg(key order by key) from public.notifications where key like 'purge:%') = array['purge:planned', 'purge:recent-sent'], 'old reminders purged, recent kept');
select test.ok((select count(*) from cron.job_run_details) = 1, 'old job logs purged');
\echo '   ok'
\o
\echo 'ALL SCHEDULED JOB TESTS PASSED'
