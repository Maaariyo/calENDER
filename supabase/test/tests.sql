-- Behaviour tests for supabase/schema.sql, run by supabase/test/run.sh against a local PostgreSQL with the
-- Supabase stand-in (supabase_stub.sql). Each step acts as a real account: role "authenticated" plus the JWT
-- subject setting, exactly as PostgREST does. Any failed check stops the script with an error.
\set ON_ERROR_STOP 1
\o /dev/null
set timezone = 'UTC';

\set alice '00000000-0000-4000-8000-000000000001'
\set bob   '00000000-0000-4000-8000-000000000002'
\set carol '00000000-0000-4000-8000-000000000003'
\set dave  '00000000-0000-4000-8000-000000000004'
\set erin  '00000000-0000-4000-8000-000000000005'
\set frank '00000000-0000-4000-8000-000000000006'
\set gina  '00000000-0000-4000-8000-000000000007'
\set oscar '00000000-0000-4000-8000-000000000008'
\set hank  '00000000-0000-4000-8000-000000000009'
\set as_admin   'reset role; set request.jwt.claim.sub = '''';'
\set as_service 'set role service_role; set request.jwt.claim.sub = '''';'
\set as_anon    'set role anon; set request.jwt.claim.sub = '''';'
\set as_alice   'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000001'';'
\set as_bob     'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000002'';'
\set as_carol   'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000003'';'
\set as_dave    'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000004'';'
\set as_erin    'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000005'';'
\set as_frank   'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000006'';'
\set as_gina    'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000007'';'
\set as_oscar   'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000008'';'
\set as_hank    'set role authenticated; set request.jwt.claim.sub = ''00000000-0000-4000-8000-000000000009'';'

-- ---------------------------------------------------------------------------------------------------------
-- Test helpers
-- ---------------------------------------------------------------------------------------------------------
:as_admin
drop schema if exists test cascade;
create schema test;
create function test.put(k text, v text) returns text language sql as $$ select set_config('test.' || k, coalesce(v, ''), false) $$;
create function test.v(k text) returns text language sql stable as $$ select current_setting('test.' || k) $$;
create function test.id(k text) returns uuid language sql stable as $$ select current_setting('test.' || k)::uuid $$;
create function test.iso(t timestamptz) returns text language sql stable as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create function test.day(t timestamptz) returns text language sql stable as $$ select to_char(t at time zone 'UTC', 'YYYY-MM-DD') $$;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', label; end if;
end $$;
-- Runs a statement and returns how many rows it changed.
create function test.rows(p_sql text) returns int language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
-- The statement must fail with this SQLSTATE (default: a rule error) and a message containing p_fragment.
create function test.refused(p_sql text, p_fragment text default null, p_state text default 'GY001') returns void
language plpgsql as $$
declare st text; msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics st = returned_sqlstate, msg = message_text;
    if st <> p_state then raise exception 'FAILED: expected SQLSTATE % but got % "%" for: %', p_state, st, msg, p_sql; end if;
    if p_fragment is not null and position(lower(p_fragment) in lower(msg)) = 0 then
      raise exception 'FAILED: message "%" lacks "%" for: %', msg, p_fragment, p_sql;
    end if;
    return;
  end;
  raise exception 'FAILED: expected refusal (%) but it succeeded: %', p_state, p_sql;
end $$;
grant usage on schema test to anon, authenticated, service_role;
grant execute on all functions in schema test to anon, authenticated, service_role;

insert into auth.users (id, email, raw_user_meta_data) values
  (:'alice', 'alice@example.com', '{"display_name": "Alice"}'),
  (:'bob',   'bob@example.com',   '{"display_name": "Bob"}'),
  (:'carol', 'carol@example.com', '{"display_name": "Carol"}'),
  (:'dave',  'dave@example.com',  '{"display_name": "Dave"}'),
  (:'erin',  'erin@example.com',  '{"display_name": "Erin"}'),
  (:'frank', 'frank@example.com', '{"display_name": "Frank"}'),
  (:'gina',  'gina@example.com',  '{"display_name": "Gina"}'),
  (:'oscar', 'oscar@example.com', '{"display_name": "Oscar"}'),
  (:'hank',  'hank@example.com',  '{}');

-- ---------------------------------------------------------------------------------------------------------
\echo '1. Profiles'
-- ---------------------------------------------------------------------------------------------------------
select test.ok((select count(*) from public.profiles) = 9, 'a profile is created for every new account');
select test.ok((select display_name from public.profiles where user_id = :'alice') = 'Alice', 'display name comes from sign-up metadata');
select test.ok((select display_name from public.profiles where user_id = :'hank') = '', 'no metadata: empty display name');
select test.ok((select settings ->> 'time_format' from public.profiles where user_id = :'hank') = '12h', 'default settings');
:as_alice
select test.ok((select count(*) from profiles) = 1, 'an account sees only its own profile');
select test.ok(test.rows(format('update profiles set display_name = %L where user_id = %L', 'Hacked', :'bob')) = 0, 'cannot edit another profile');
select test.ok(test.rows(format('update profiles set display_name = %L, emoji = %L where user_id = %L', 'Alice A', '🌸', :'alice')) = 1, 'can edit own profile');
select test.refused(format('update profiles set display_name = %L where user_id = %L', repeat('x', 41), :'alice'), null, '23514');
select test.refused($q$update profiles set settings = '[1]' where user_id = auth.uid()$q$, null, '23514');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '2. Creating a group'
-- ---------------------------------------------------------------------------------------------------------
select test.put('g1', create_group('Trek Crew', '🏔️', '#60A5FA', 'Alice', '{}')::text);
select test.ok((select count(*) from groups where id = test.id('g1')) = 1, 'creator sees the group');
select test.ok((select color from groups where id = test.id('g1')) = '#60a5fa', 'colour normalised to lower case');
select test.ok((select invite_token from groups where id = test.id('g1')) ~ '^[A-Za-z0-9_-]{43}$', 'invite token is 43 url-safe characters');
select test.ok((select role from group_members where group_id = test.id('g1') and user_id = auth.uid()) = 'owner', 'creator is owner');
select test.put('tok1', (select invite_token from groups where id = test.id('g1')));
select test.refused($q$select create_group('  ', '', '#60a5fa', 'Me', '{}')$q$, 'name');
select test.refused($q$select create_group('X', '', '#ffffff', 'Me', '{}')$q$, 'colours shown');
select test.refused($q$select create_group('X', '', '#60a5fa', 'Me', array['a','b','c','d','e','f'])$q$, 'up to 6 people');
select test.refused($q$select create_group('X', '', '#60a5fa', 'Me', array['Sam','sam'])$q$, 'both be called');
select test.refused($q$select create_group('X', '', '#60a5fa', 'Me', array['ME'])$q$, 'both be called');
select test.refused($q$insert into groups (name, color, created_by) values ('Direct', '#60a5fa', auth.uid())$q$, null, '42501');
select test.refused($q$insert into group_members (group_id, display_name, color) select id, 'Sneaky', '#a3e635' from groups limit 1$q$, null, '42501');
select test.refused($q$update groups set name = 'Renamed' where true$q$, null, '42501');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '3. Joining with the invite link, up to 6 people'
-- ---------------------------------------------------------------------------------------------------------
:as_bob
select test.ok((select can_join and member_count = 1 and not already_member and group_name = 'Trek Crew' from invite_info(test.v('tok1'))), 'invite info before joining');
select test.ok(join_group(test.v('tok1'), 'Bob') = test.id('g1'), 'bob joins');
select test.ok(join_group(test.v('tok1'), 'Bob') = test.id('g1'), 'joining again is harmless');
select test.ok((select already_member from invite_info(test.v('tok1'))), 'invite info knows bob is in');
:as_carol
select join_group(test.v('tok1'), 'Carol');
:as_dave
select join_group(test.v('tok1'), 'Dave');
:as_erin
select join_group(test.v('tok1'), 'Erin');
:as_frank
select join_group(test.v('tok1'), 'alice');
select test.ok((select display_name from group_members where user_id = auth.uid()) = 'alice 2', 'a taken name is made unique (case-insensitive)');
select test.ok((select count(*) from group_members where group_id = test.id('g1')) = 6, 'six people');
select test.ok((select count(distinct color) from group_members where group_id = test.id('g1')) = 6, 'every member has their own colour');
select test.ok((select count(*) from group_members where group_id = test.id('g1') and role = 'owner') = 1, 'one owner');
:as_gina
select test.ok((select not can_join and member_count = 6 from invite_info(test.v('tok1'))), 'invite info says full');
select test.refused(format('select join_group(%L, %L)', test.v('tok1'), 'Gina'), 'full (6 of 6)');
:as_alice
select test.refused(format('select add_managed_member(%L, %L)', test.v('g1'), 'Kid'), 'full (6 of 6)');
select test.ok((select count(*) from group_members where group_id = test.id('g1')) = 6, 'still six');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '4. Outsiders see nothing'
-- ---------------------------------------------------------------------------------------------------------
:as_oscar
select test.put('g2', create_group('Oscar Club', '🎲', '#f472b6', 'Oscar', '{}')::text);
select test.put('m_oscar', (select id::text from group_members where group_id = test.id('g2') and user_id = auth.uid()));
insert into goals (group_id, title, target, period) values (test.id('g2'), 'Board games', 2, 'month');
select test.put('goal_g2', (select id::text from goals where group_id = test.id('g2')));
select test.ok((select count(*) from groups) = 1 and (select count(*) from group_members) = 1, 'oscar sees only his own group');
select test.ok((select count(*) from group_members where group_id = test.id('g1')) = 0, 'cannot list members of another group');
select test.ok((select count(*) from invite_info('this-is-not-a-real-invite-token-at-all')) = 0, 'unknown token: no information');
select test.refused($q$select join_group('this-is-not-a-real-invite-token-at-all', 'Oscar')$q$, 'doesn''t work any more');
select test.refused(format($q$insert into events (group_id, title, start_at, end_at) values (%L, 'Crash', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z')$q$, test.v('g1')), null, '42501');
select test.refused(format('select update_group(%L, %L)', test.v('g1'), 'Mine now'), 'not in this group');
select test.refused(format('select leave_group(%L)', test.v('g1')), 'not in this group');
select test.ok((select count(*) from group_busy_rows(array[test.id('g1')], now(), now() + interval '7 days')) = 0, 'no busy rows of a group you are not in');
select test.refused('select * from claim_due_notifications(10, 10)', null, '42501');
select test.refused(format('select detach_member(%L)', test.v('m_oscar')), null, '42501');
select test.refused($q$select rule('x')$q$, null, '42501');
select test.refused(format('select * from replace_external_events(%L, %L)', test.v('g2'), '[]'), null, '42501');
:as_anon
select test.refused($q$select create_group('Anon', '', '#60a5fa', 'Anon', '{}')$q$, null, '42501');
select test.refused('select count(*) from groups', null, '42501');
select test.refused('select count(*) from events', null, '42501');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '5. Busy times follow each member''s share mode'
-- ---------------------------------------------------------------------------------------------------------
:as_bob
insert into events (id, group_id, title, all_day, start_at, end_at, repeat) values
  ('e0000000-0000-4000-8000-0000000000b1', null, 'Dentist', false, test.iso(now() + interval '1 day'), test.iso(now() + interval '1 day 1 hour'), 'none'),
  ('e0000000-0000-4000-8000-0000000000b2', null, 'Gym', false, test.iso(now() - interval '30 days'), test.iso(now() - interval '30 days' + interval '1 hour'), 'weekly'),
  ('e0000000-0000-4000-8000-0000000000b3', null, 'Long ago', false, test.iso(now() - interval '60 days'), test.iso(now() - interval '60 days' + interval '1 hour'), 'none');
update events set skip_dates = array[current_date + 7] where id = 'e0000000-0000-4000-8000-0000000000b2';
:as_carol
select update_member((select id from group_members where group_id = test.id('g1') and user_id = auth.uid()), null, null, null, 'busy', null);
insert into calendar_sources (id, user_id, name, kind, url, color) values
  ('c0000000-0000-4000-8000-0000000000c1', auth.uid(), 'Work', 'url', 'https://calendar.example.com/secret.ics', '#22d3ee'),
  ('c0000000-0000-4000-8000-0000000000c2', auth.uid(), 'Old', 'file', null, '#22d3ee');
update calendar_sources set enabled = false where id = 'c0000000-0000-4000-8000-0000000000c2';
insert into external_events (user_id, source_id, uid, title, all_day, start_at, end_at) values
  (auth.uid(), 'c0000000-0000-4000-8000-0000000000c1', 'u1', 'Standup', false, test.iso(now() + interval '2 days'), test.iso(now() + interval '2 days 30 minutes')),
  (auth.uid(), 'c0000000-0000-4000-8000-0000000000c1', 'u2', 'Holiday', true, test.day(now() + interval '3 days'), test.day(now() + interval '4 days')),
  (auth.uid(), 'c0000000-0000-4000-8000-0000000000c1', 'u3', 'Next year', false, test.iso(now() + interval '300 days'), test.iso(now() + interval '300 days 1 hour')),
  (auth.uid(), 'c0000000-0000-4000-8000-0000000000c2', 'u4', 'Turned off', false, test.iso(now() + interval '2 days'), test.iso(now() + interval '2 days 1 hour'));
insert into events (group_id, title, start_at, end_at) values (null, 'Therapy', test.iso(now() + interval '5 days'), test.iso(now() + interval '5 days 1 hour'));
:as_dave
select update_member((select id from group_members where group_id = test.id('g1') and user_id = auth.uid()), null, null, null, 'none', null);
insert into events (group_id, title, start_at, end_at) values (null, 'Secret', test.iso(now() + interval '1 day'), test.iso(now() + interval '1 day 1 hour'));
:as_alice
insert into events (group_id, title, start_at, end_at) values (null, 'My own thing', test.iso(now() + interval '1 day'), test.iso(now() + interval '1 day 1 hour'));
create temp table busy on commit preserve rows as
  select * from group_busy_rows(array[test.id('g1'), test.id('g2')], now(), now() + interval '14 days');
select test.ok((select count(*) from busy) = 5, 'five busy rows (2 bob, 3 carol)');
select test.ok((select count(*) from busy b join group_members m on m.id = b.member_id where m.user_id = :'bob' and b.title in ('Dentist', 'Gym')) = 2, 'details: titles shown');
select test.ok((select count(*) from busy b join group_members m on m.id = b.member_id where m.user_id = :'carol' and b.title is null) = 3, 'busy only: titles hidden');
select test.ok((select count(*) from busy b join group_members m on m.id = b.member_id where m.user_id in (:'dave', :'alice')) = 0, 'hidden members and my own events are left out');
select test.ok((select repeat = 'weekly' and cardinality(skip_dates) = 1 and skip_dates[1] ~ '^\d{4}-\d{2}-\d{2}$' from busy where title = 'Gym'), 'repeating personal events carry their rule');
select test.ok((select count(*) from busy where source = 'calendar') = 2 and (select count(*) from busy where all_day) = 1, 'enabled calendar rows only, all-day kept');
select test.ok((select count(*) from busy where group_id <> test.id('g1')) = 0, 'only groups I am in');
select test.refused($q$select * from group_busy_rows(array[gen_random_uuid()], now(), now() + interval '500 days')$q$, '400 days');
drop table busy;
:as_bob
select test.ok((select count(*) from events where group_id is null) = 3, 'bob sees only his own "Just me" events');
select test.ok((select count(*) from external_events) = 0, 'connected calendars are private');
select test.refused(format($q$insert into external_events (user_id, source_id, title, start_at, end_at) values (%L, 'c0000000-0000-4000-8000-0000000000c1', 'x', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z')$q$, :'carol'), null, '42501');
select test.refused(format($q$insert into external_events (user_id, source_id, title, start_at, end_at) values (%L, 'c0000000-0000-4000-8000-0000000000c1', 'x', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z')$q$, :'bob'), null, '23503');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '6. Stale edits are refused (conditional update on updated_at)'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
insert into events (id, group_id, title, start_at, end_at) values
  ('e0000000-0000-4000-8000-0000000000a1', test.id('g1'), 'Trek planning', test.iso(now() + interval '3 days'), test.iso(now() + interval '3 days 1 hour'));
select test.put('e1_v', (select updated_at::text from events where id = 'e0000000-0000-4000-8000-0000000000a1'));
:as_bob
select test.ok(test.rows($q$update events set title = 'Trek planning call' where id = 'e0000000-0000-4000-8000-0000000000a1'$q$) = 1, 'a member edits a group event');
:as_alice
select test.ok(test.rows(format($q$update events set title = 'Mine' where id = 'e0000000-0000-4000-8000-0000000000a1' and updated_at = %L$q$, test.v('e1_v'))) = 0, 'a stale conditional update changes 0 rows');
select test.ok((select title from events where id = 'e0000000-0000-4000-8000-0000000000a1') = 'Trek planning call', 'the newer edit is kept');
select test.ok(test.rows(format($q$update events set title = 'Trek call' where id = 'e0000000-0000-4000-8000-0000000000a1' and updated_at = %L$q$,
  (select updated_at::text from events where id = 'e0000000-0000-4000-8000-0000000000a1'))) = 1, 'an up-to-date conditional update works');
select test.ok((select created_by from events where id = 'e0000000-0000-4000-8000-0000000000a1') = :'alice', 'created_by unchanged by edits');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '7. Event rules: attendees, goals, "Just me", formats'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
select test.put('m_alice', (select id::text from group_members where group_id = test.id('g1') and user_id = :'alice'));
select test.put('m_bob', (select id::text from group_members where group_id = test.id('g1') and user_id = :'bob'));
select test.put('m_carol', (select id::text from group_members where group_id = test.id('g1') and user_id = :'carol'));
select test.put('m_dave', (select id::text from group_members where group_id = test.id('g1') and user_id = :'dave'));
insert into goals (id, group_id, title, target, period) values ('d0000000-0000-4000-8000-000000000001', test.id('g1'), 'Trek', 1, 'month');
insert into events (id, group_id, title, start_at, end_at, attendees, kind, goal_id) values
  ('e0000000-0000-4000-8000-0000000000a2', test.id('g1'), 'Pack', test.iso(now() + interval '4 days'), test.iso(now() + interval '4 days 2 hours'),
   array[test.id('m_bob'), test.id('m_carol'), test.id('m_bob')], 'plan', 'd0000000-0000-4000-8000-000000000001');
select test.ok((select attendees = array[test.id('m_bob'), test.id('m_carol')] from events where id = 'e0000000-0000-4000-8000-0000000000a2'), 'attendees de-duplicated, order kept');
select test.refused(format($q$insert into events (group_id, title, start_at, end_at, attendees) values (%L, 'X', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z', array[%L]::uuid[])$q$,
  test.v('g1'), test.v('m_oscar')), 'must be in this group');
select test.refused(format($q$insert into events (group_id, title, start_at, end_at, goal_id) values (%L, 'X', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z', %L)$q$,
  test.v('g1'), test.v('goal_g2')), 'another group');
select test.refused(format($q$insert into events (group_id, title, start_at, end_at, attendees) values (null, 'X', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z', array[%L]::uuid[])$q$,
  test.v('m_bob')), 'Just me');
select test.refused($q$insert into events (group_id, title, start_at, end_at, goal_id) values (null, 'X', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z', 'd0000000-0000-4000-8000-000000000001')$q$, 'Just me');
select test.refused(format($q$update events set attendees = array[%L]::uuid[] where id = 'e0000000-0000-4000-8000-0000000000a2'$q$, test.v('m_oscar')), 'must be in this group');
insert into events (id, group_id, created_by, title, start_at, end_at) values
  ('e0000000-0000-4000-8000-0000000000a3', null, :'bob', 'Mine really', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z');
select test.ok((select created_by from events where id = 'e0000000-0000-4000-8000-0000000000a3') = :'alice', 'created_by is set by the database');
select test.refused($q$insert into events (title, all_day, start_at, end_at) values ('X', false, '2026-12-20', '2026-12-21')$q$, null, '23514');
select test.refused($q$insert into events (title, all_day, start_at, end_at) values ('X', false, '2026-12-20T11:00:00.000Z', '2026-12-20T10:00:00.000Z')$q$, null, '23514');
select test.refused($q$insert into events (title, all_day, start_at, end_at) values ('X', true, '2026-02-30', '2026-03-01')$q$, null, '23514');
select test.refused($q$insert into events (title, all_day, start_at, end_at) values ('X', true, '2026-03-02', '2026-03-01')$q$, null, '23514');
select test.refused($q$insert into events (title, all_day, start_at, end_at, reminders) values ('X', true, '2026-03-01', '2026-03-01', '{1,2,3,4,5,6}')$q$, null, '23514');
select test.refused($q$insert into events (title, all_day, start_at, end_at, reminders) values ('X', true, '2026-03-01', '2026-03-01', '{50000}')$q$, null, '23514');
select test.refused($q$insert into events (title, start_at, end_at) values ('   ', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z')$q$, null, '23514');
select test.refused($q$insert into events (title, start_at, end_at, repeat) values ('X', '2026-12-20T10:00:00.000Z', '2026-12-20T11:00:00.000Z', 'hourly')$q$, null, '23514');
insert into events (title, all_day, start_at, end_at, repeat, repeat_until, skip_dates, reminders) values
  ('Leap day', true, '2028-02-29', '2028-02-29', 'yearly', '2040-12-31', '{2032-02-29}', '{0,1440}');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '8. Owner-only actions refuse everyone else'
-- ---------------------------------------------------------------------------------------------------------
:as_bob
select test.refused(format('select update_group(%L, %L)', test.v('g1'), 'Bob''s'), 'owner');
select test.refused(format('select reset_invite(%L)', test.v('g1')), 'owner');
select test.refused(format('select set_invite_enabled(%L, false)', test.v('g1')), 'owner');
select test.refused(format('select add_managed_member(%L, %L)', test.v('g1'), 'Kid'), 'owner');
select test.refused(format('select remove_member(%L)', test.v('m_carol')), 'owner');
select test.refused(format('select delete_group(%L)', test.v('g1')), 'owner');
select test.refused(format('select update_member(%L, null, null, null, null, %L)', test.v('m_bob'), 'owner'), 'owner');
:as_alice
select update_group(test.id('g1'), 'Trek Crew 2026', '⛰️', null);
select test.ok((select name = 'Trek Crew 2026' and emoji = '⛰️' and color = '#60a5fa' from groups where id = test.id('g1')), 'owner renames the group, colour kept');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '9. Changing members: names, colours, share mode, ownership'
-- ---------------------------------------------------------------------------------------------------------
:as_bob
select test.refused(format('select update_member(%L, null, null, %L, null, null)', test.v('m_bob'), '#60a5fa'), 'already has that colour');
select test.refused(format('select update_member(%L, null, %L, null, null, null)', test.v('m_bob'), 'ALICE'), 'already called');
select test.refused(format('select update_member(%L, null, %L, null, null, null)', test.v('m_carol'), 'Caz'), 'only they');
select test.refused(format('select update_member(%L, null, null, null, %L, null)', test.v('m_carol'), 'none'), 'only they');
select test.refused(format('select update_member(%L, null, null, null, %L, null)', test.v('m_bob'), 'everyone'), 'Details, Busy only or Hidden');
select test.refused(format('select update_member(%L, %L, %L, null, null, null)', test.v('m_bob'), '2000-01-01T00:00:00Z', 'Bobby'), null, 'GY409');
select update_member(test.id('m_bob'), (select updated_at from group_members where id = test.id('m_bob')), 'Bobby', '#a3e635', 'busy', null);
select test.ok((select display_name = 'Bobby' and color = '#a3e635' and share_mode = 'busy' from group_members where id = test.id('m_bob')), 'own name, colour and share mode saved');
select update_member(test.id('m_bob'), null, null, null, 'details', null);
:as_alice
select test.put('g3', create_group('Family', '🏡', '#34d399', '', array['Kid'])::text);
select test.ok((select display_name from group_members where group_id = test.id('g3') and user_id = auth.uid()) = 'Alice A', 'empty name: profile name is used');
select test.put('m_kid', (select id::text from group_members where group_id = test.id('g3') and user_id is null));
select update_member(test.id('m_kid'), null, 'Kiddo', null, null, null);
select test.ok((select display_name from group_members where id = test.id('m_kid')) = 'Kiddo', 'owner renames a managed member');
select test.refused(format('select update_member(%L, null, null, null, %L, null)', test.v('m_kid'), 'busy'), 'only they');
select test.refused(format('select update_member(%L, null, null, null, null, %L)', test.v('m_kid'), 'owner'), 'without an account');
select test.refused(format('select update_member(%L, null, %L, null, null, null)', test.v('m_bob'), 'B'), 'only they');
select update_member(test.id('m_bob'), null, null, null, null, 'owner');
select test.ok((select role from group_members where id = test.id('m_bob')) = 'owner' and (select role from group_members where id = test.id('m_alice')) = 'member', 'ownership handed over');
select test.refused(format('select update_group(%L, %L)', test.v('g1'), 'Back'), 'owner');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '10. Leaving, removing and deleting'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
insert into lists (id, group_id, name, kind) values ('f0000000-0000-4000-8000-000000000001', test.id('g1'), 'Packing', 'todo');
insert into list_items (list_id, group_id, text, assignee) values
  ('f0000000-0000-4000-8000-000000000001', test.id('g1'), 'Tent', test.id('m_carol')),
  ('f0000000-0000-4000-8000-000000000001', test.id('g1'), 'Stove', test.id('m_dave'));
insert into milestones (group_id, member_id, title, kind, date) values (test.id('g1'), test.id('m_carol'), 'Carol''s birthday', 'birthday', '1995-05-04');
update events set attendees = array[test.id('m_bob'), test.id('m_carol'), test.id('m_dave')] where id = 'e0000000-0000-4000-8000-0000000000a2';
:as_bob
select test.refused(format('select leave_group(%L)', test.v('g1')), 'make someone else the owner');
select test.refused(format('select remove_member(%L)', test.v('m_bob')), 'Leave group');
:as_carol
select leave_group(test.id('g1'));
select test.ok((select count(*) from groups) = 0, 'carol no longer sees the group');
:as_alice
select test.ok((select attendees = array[test.id('m_bob'), test.id('m_dave')] from events where id = 'e0000000-0000-4000-8000-0000000000a2'), 'leaver dropped from attendees');
select test.ok((select assignee is null from list_items where text = 'Tent'), 'leaver''s items unassigned');
select test.ok((select member_id is null from milestones where title = 'Carol''s birthday'), 'birthday unlinked, kept');
select test.refused(format('select delete_group(%L)', test.v('g1')), 'owner');
:as_bob
select remove_member(test.id('m_dave'));
select test.ok((select count(*) from group_members where group_id = test.id('g1')) = 4, 'owner removed a member');
select test.ok((select attendees = array[test.id('m_bob')] from events where id = 'e0000000-0000-4000-8000-0000000000a2'), 'removed member dropped from attendees');
select test.ok((select assignee is null from list_items where text = 'Stove'), 'removed member''s items unassigned');
:as_dave
select test.ok((select count(*) from events where group_id is not null) = 0, 'removed member sees no group events');
select test.ok((select count(*) from events where group_id is null) = 1, 'removed member keeps their own events');
:as_alice
-- Only person with an account (plus a managed member): leaving deletes the group.
select leave_group(test.id('g3'));
:as_admin
select test.ok((select count(*) from groups where id = test.id('g3')) = 0 and (select count(*) from group_members where group_id = test.id('g3')) = 0, 'last account leaving deletes the group');
:as_bob
select delete_group(test.id('g1'));
:as_admin
select test.ok((select count(*) from groups where id = test.id('g1')) = 0, 'group deleted');
select test.ok((select count(*) from events where group_id = test.id('g1')) + (select count(*) from lists where group_id = test.id('g1'))
  + (select count(*) from list_items where group_id = test.id('g1')) + (select count(*) from goals where group_id = test.id('g1'))
  + (select count(*) from milestones where group_id = test.id('g1')) + (select count(*) from group_members where group_id = test.id('g1')) = 0,
  'everything in the group is deleted with it');
select test.ok((select count(*) from events where group_id is null and created_by = :'bob') = 3, '"Just me" events survive a group deletion');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '11. Invite link on/off and replacement'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
select test.put('g4', create_group('Flat 4B', '🏠', '#fbbf24', 'Alice', array['Granny'])::text);
select set_invite_enabled(test.id('g4'), false);
select test.put('tok4', (select invite_token from groups where id = test.id('g4')));
:as_hank
select test.ok((select not can_join and member_count = 2 from invite_info(test.v('tok4'))), 'link off: cannot join');
select test.refused(format('select join_group(%L, %L)', test.v('tok4'), ''), 'turned off');
:as_alice
select set_invite_enabled(test.id('g4'), true);
select test.put('tok4b', reset_invite(test.id('g4')));
select test.ok(test.v('tok4b') <> test.v('tok4'), 'new token');
:as_hank
select test.ok((select count(*) from invite_info(test.v('tok4'))) = 0, 'old link no longer works');
select test.refused(format('select join_group(%L, %L)', test.v('tok4'), ''), 'doesn''t work any more');
select join_group(test.v('tok4b'), '');
select test.ok((select display_name from group_members where group_id = test.id('g4') and user_id = auth.uid()) = 'hank', 'no name given: start of the email');
:as_admin
set role authenticated;
select test.ok((select count(*) from invite_info(test.v('tok4b'))) = 0, 'not signed in: no invite information');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '12. Lists and items'
-- ---------------------------------------------------------------------------------------------------------
:as_oscar
insert into lists (id, group_id, name) values ('f0000000-0000-4000-8000-000000000002', test.id('g2'), 'Oscar''s list');
:as_alice
select test.put('g5', create_group('Book club', '📚', '#fb923c', 'Alice', '{}')::text);
select test.put('m_alice4', (select id::text from group_members where group_id = test.id('g4') and user_id = auth.uid()));
select test.put('m_granny', (select id::text from group_members where group_id = test.id('g4') and user_id is null));
insert into lists (id, group_id, name, kind) values ('f0000000-0000-4000-8000-000000000004', test.id('g4'), 'Groceries', 'grocery');
insert into list_items (id, list_id, group_id, text, qty, assignee, created_by) values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000004', test.id('g4'), 'Rice', '2 kg', test.id('m_granny'), :'hank');
select test.ok((select created_by from list_items where id = 'f1000000-0000-4000-8000-000000000001') = :'alice', 'item created_by set by the database');
select test.refused(format($q$insert into list_items (list_id, group_id, text) values ('f0000000-0000-4000-8000-000000000004', %L, 'Wrong group')$q$, test.v('g5')), 'another group');
select test.refused(format($q$insert into list_items (list_id, group_id, text) values ('f0000000-0000-4000-8000-000000000002', %L, 'Not mine')$q$, test.v('g2')), null, '42501');
select test.ok((select count(*) from lists where id = 'f0000000-0000-4000-8000-000000000002') = 0, 'cannot see another group''s list');
select test.refused(format($q$insert into list_items (list_id, group_id, text, assignee) values ('f0000000-0000-4000-8000-000000000004', %L, 'X', %L)$q$, test.v('g4'), test.v('m_oscar')), 'isn''t in this group');
select test.refused(format($q$update list_items set done = true, done_by = %L where id = 'f1000000-0000-4000-8000-000000000001'$q$, test.v('m_oscar')), 'isn''t in this group');
update list_items set done = true where id = 'f1000000-0000-4000-8000-000000000001';
select test.ok((select done_by = test.id('m_alice4') and done_at is not null from list_items where id = 'f1000000-0000-4000-8000-000000000001'), 'ticking off records who and when');
update list_items set done = false where id = 'f1000000-0000-4000-8000-000000000001';
select test.ok((select done_by is null and done_at is null from list_items where id = 'f1000000-0000-4000-8000-000000000001'), 'unticking clears them');
select test.refused(format($q$update lists set group_id = %L where id = 'f0000000-0000-4000-8000-000000000004'$q$, test.v('g5')), 'another group');
insert into lists (id, group_id, name, kind) values ('f0000000-0000-4000-8000-000000000005', test.id('g4'), 'Big', 'todo');
insert into list_items (list_id, group_id, text) select 'f0000000-0000-4000-8000-000000000005', test.id('g4'), 'Item ' || i from generate_series(1, 500) i;
select test.refused(format($q$insert into list_items (list_id, group_id, text) values ('f0000000-0000-4000-8000-000000000005', %L, 'One too many')$q$, test.v('g4')), '500 items');
select test.refused(format($q$insert into lists (group_id, name) select %L, 'L' || i from generate_series(1, 49) i$q$, test.v('g4')), '50 lists');
select test.ok((select count(*) from lists where group_id = test.id('g4')) = 2, 'a refused statement saves nothing');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '13. Goals and milestones'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
insert into goals (group_id, title, target, period) select test.id('g4'), 'Goal ' || i, 1, 'week' from generate_series(1, 20) i;
select test.refused(format($q$insert into goals (group_id, title, target, period) values (%L, 'Twenty-one', 1, 'week')$q$, test.v('g4')), '20 goals');
select test.refused(format($q$insert into goals (group_id, title, target, period) values (%L, 'Too many', 32, 'week')$q$, test.v('g5')), null, '23514');
select test.refused(format($q$insert into milestones (group_id, member_id, title, kind, date) values (%L, %L, 'X', 'birthday', '2000-01-01')$q$, test.v('g4'), test.v('m_oscar')), 'isn''t in this group');
insert into milestones (id, group_id, member_id, title, kind, date, year_known, remind_days) values
  ('a1000000-0000-4000-8000-000000000001', test.id('g4'), test.id('m_granny'), 'Granny''s birthday', 'birthday', '1948-02-29', false, '{0,7}');
select test.ok((select date = '2000-02-29' from milestones where id = 'a1000000-0000-4000-8000-000000000001'), 'unknown year stored as 2000');
select test.refused(format($q$insert into milestones (group_id, title, kind, date, remind_days) values (%L, 'X', 'other', '2000-01-01', '{1,2,3,4,5}')$q$, test.v('g4')), null, '23514');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '14. Group and membership limits'
-- ---------------------------------------------------------------------------------------------------------
:as_gina
select create_group('G' || i, '', '#60a5fa', 'Gina', '{}') from generate_series(1, 20) i;
select test.refused($q$select create_group('G21', '', '#60a5fa', 'Gina', '{}')$q$, '20 groups');
select test.refused(format('select join_group(%L, %L)', test.v('tok4b'), 'Gina'), '20 groups');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '15. Reminder queue'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
insert into notifications (key, fire_at, title, body, url, sent_at) values ('ev:1:2026-12-20:30', now() + interval '1 hour', 'Dinner', '7 pm', '/calendar/?date=2026-12-20', now());
select test.ok((select sent_at is null from notifications where key = 'ev:1:2026-12-20:30'), 'cannot mark own reminder as sent');
select test.refused($q$insert into notifications (key, fire_at, title) values ('old', now() - interval '1 hour', 'Old')$q$, 'in the past');
select test.refused($q$insert into notifications (key, fire_at, title, source) values ('sz', now() + interval '1 hour', 'Snooze', 'snooze')$q$, 'reminder service');
select test.refused($q$insert into notifications (key, fire_at, title, url) values ('evil', now() + interval '1 hour', 'X', '//evil.example.com')$q$, null, '23514');
select test.refused($q$update notifications set sent_at = now()$q$, null, '42501');
insert into notifications (key, fire_at, title, source) values ('test:1', now(), 'Test reminder', 'test');
:as_bob
select test.ok((select count(*) from notifications) = 0, 'reminders are private');
:as_service
create temp table claimed on commit preserve rows as select * from claim_due_notifications(100, 10);
select test.ok((select count(*) from claimed where key = 'test:1') = 1 and (select count(*) from claimed where key like 'ev:%') = 0, 'only due reminders are claimed');
select test.ok((select count(*) from claim_due_notifications(100, 10)) = 0, 'a claimed reminder is never claimed twice');
drop table claimed;
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '16. Push devices, calendar feed'
-- ---------------------------------------------------------------------------------------------------------
:as_alice
select test.refused($q$select save_push_subscription('https://evil.example.com/push', 'k', 'a')$q$, 'isn''t supported');
select save_push_subscription('https://fcm.googleapis.com/fcm/send/abc', 'p256', 'auth1');
select save_push_subscription('https://fcm.googleapis.com/fcm/send/abc', 'p256b', 'auth2');
select test.ok((select count(*) = 1 and min(p256dh) = 'p256b' from push_subscriptions), 'saving again updates the device');
select test.refused($q$insert into push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/x', 'p', 'a')$q$, null, '42501');
select test.put('feed1', calendar_feed_token(false));
select test.ok(calendar_feed_token(false) = test.v('feed1') and test.v('feed1') ~ '^[A-Za-z0-9_-]{43}$', 'feed token is stable');
select test.ok(calendar_feed_token(true) <> test.v('feed1'), 'reset replaces the feed token');
:as_bob
select save_push_subscription('https://fcm.googleapis.com/fcm/send/abc', 'p256c', 'auth3');
select test.ok((select count(*) from push_subscriptions) = 1, 'a browser moves to whoever turned reminders on last');
select test.ok((select count(*) from calendar_feeds) = 0, 'feed tokens are private');
:as_alice
select test.ok((select count(*) from push_subscriptions) = 0, 'the previous account no longer gets that browser''s reminders');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '17. Connected-calendar sync (service role)'
-- ---------------------------------------------------------------------------------------------------------
:as_carol
select test.put('src_v', (select updated_at::text from calendar_sources where id = 'c0000000-0000-4000-8000-0000000000c1'));
:as_service
select test.ok(replace_external_events('c0000000-0000-4000-8000-0000000000c1', jsonb_build_array(
  jsonb_build_object('uid', 'n1', 'title', 'Fresh', 'all_day', false, 'start_at', test.iso(now() + interval '1 day'), 'end_at', test.iso(now() + interval '1 day 1 hour')),
  jsonb_build_object('uid', 'n2', 'title', 'All day', 'all_day', true, 'start_at', test.day(now()), 'end_at', test.day(now())),
  jsonb_build_object('uid', 'bad', 'title', 'Broken', 'all_day', false, 'start_at', 'nonsense', 'end_at', 'x'),
  jsonb_build_object('uid', 'bad2', 'title', 'No flag', 'start_at', test.day(now()), 'end_at', test.day(now()))
)) = 2, 'replace saves the valid rows');
select test.ok((select count(*) from external_events where source_id = 'c0000000-0000-4000-8000-0000000000c1') = 2, 'old occurrences replaced');
select test.ok((select last_synced_at is not null and last_error is null from calendar_sources where id = 'c0000000-0000-4000-8000-0000000000c1'), 'sync time recorded');
select test.ok(replace_external_events(gen_random_uuid(), '[]') = -1, 'removed calendar: -1');
:as_carol
select test.ok((select updated_at::text from calendar_sources where id = 'c0000000-0000-4000-8000-0000000000c1') = test.v('src_v'), 'a sync does not make the owner''s copy stale');
select test.ok(test.rows(format($q$update calendar_sources set enabled = false where id = 'c0000000-0000-4000-8000-0000000000c1' and updated_at = %L$q$, test.v('src_v'))) = 1, 'owner can still toggle it');
select test.refused($q$insert into calendar_sources (user_id, name, kind, url, color) values (auth.uid(), 'Plain', 'url', 'http://example.com/a.ics', '#22d3ee')$q$, null, '23514');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '18. Realtime publication and function privileges'
-- ---------------------------------------------------------------------------------------------------------
:as_admin
select test.ok((select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename in ('groups', 'group_members', 'events', 'lists', 'list_items', 'goals', 'milestones')) = 7, 'seven tables publish live changes');
select test.ok(not has_function_privilege('authenticated', 'public.claim_due_notifications(int, int)', 'execute'), 'claim is service only');
select test.ok(has_function_privilege('service_role', 'public.claim_due_notifications(int, int)', 'execute'), 'service can claim');
select test.ok(not has_function_privilege('anon', 'public.join_group(text, text)', 'execute'), 'anonymous visitors cannot call the group functions');
select test.ok(not has_function_privilege('authenticated', 'public.detach_member(uuid)', 'execute')
           and not has_function_privilege('authenticated', 'public.check_event()', 'execute')
           and not has_function_privilege('authenticated', 'public.enforce_limits()', 'execute'), 'internal helpers are not callable');
select test.ok(not has_table_privilege('anon', 'public.events', 'select'), 'anonymous visitors cannot read tables');
select test.ok(not has_table_privilege('authenticated', 'public.groups', 'insert') and not has_table_privilege('authenticated', 'public.group_members', 'update'), 'no direct writes to groups');
select test.ok((select bool_and(prosecdef) from pg_proc where pronamespace = 'public'::regnamespace and proname in
  ('create_group', 'update_group', 'reset_invite', 'set_invite_enabled', 'invite_info', 'join_group', 'add_managed_member',
   'update_member', 'remove_member', 'leave_group', 'delete_group', 'group_busy_rows', 'is_member')), 'RPCs are security definer');
select test.ok((select bool_and(coalesce(array_to_string(proconfig, ',') like '%search_path=public%', false)) from pg_proc
  where pronamespace = 'public'::regnamespace and prosecdef), 'every security definer function pins search_path');
\echo '   ok'

-- ---------------------------------------------------------------------------------------------------------
\echo '19. Deleting an account'
-- ---------------------------------------------------------------------------------------------------------
:as_admin
delete from auth.users where id = :'alice';
select test.ok((select role from group_members where group_id = test.id('g4') and user_id = :'hank') = 'owner', 'ownership passes to the next member with an account');
select test.ok((select count(*) from groups where id = test.id('g5')) = 0, 'groups with nobody else are deleted');
select test.ok((select count(*) from events where created_by = :'alice' and group_id is null) = 0, '"Just me" events are deleted');
select test.ok((select count(*) from profiles where user_id = :'alice') = 0, 'profile deleted');
select test.ok((select count(*) from group_members where user_id = :'alice') = 0, 'memberships removed');
\echo '   ok'

\o
\echo 'ALL DATABASE TESTS PASSED'
