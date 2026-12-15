-- Groupy database schema (Supabase, PostgreSQL 15+).
-- Paste the whole file into Supabase: SQL Editor -> New query -> Run. Safe to re-run at any time: tables and
-- indexes are created only if missing; functions, constraints, policies, triggers and grants are replaced.
--
-- Security model (SPEC.md section 6):
-- - Row Level Security on every table. Group data is readable by the group's members only.
-- - groups and group_members are never written directly: every change goes through a checked function below.
-- - Triggers repeat the app's rules (attendees in the group, goal in the same group, "Just me" rules, item
--   belongs to its list's group, people referenced are in the group, created_by set by the database, limits).
-- - Rule errors use SQLSTATE GY001 with a message that is safe to show as is; stale edits use GY409.

-- =============================================================================================================
-- 1. Helpers used by constraints, defaults and policies (pure; signed-in users need EXECUTE on these)
-- =============================================================================================================

-- Raises a rule error the app shows as is (lib/repo/supabase.ts maps GY001 to RuleError).
create or replace function public.rule(msg text) returns void
language plpgsql set search_path = public as $$
begin
  raise exception using message = msg, errcode = 'GY001';
end $$;

-- The member/group colours (lib/types.ts MEMBER_COLORS), tuned for contrast on pure black.
create or replace function public.member_colors() returns text[]
language sql immutable set search_path = public as $$
  select array['#60a5fa', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#fb923c', '#22d3ee', '#a3e635']::text[];
$$;

-- 32 random bytes (two v4 UUIDs, 244 random bits) as url-safe base64 without padding: 43 characters.
-- Used for invite links and calendar-feed addresses; gen_random_uuid() uses the server's strong random source.
create or replace function public.random_token() returns text
language sql volatile set search_path = public as $$
  select translate(
    encode(decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex'), 'base64'),
    '+/=', '-_');
$$;

-- "YYYY-MM-DD" that is a real calendar day between 1900 and 2200.
create or replace function public.date_ok(d text) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if d is null or d !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' then return false; end if;
  if substr(d, 1, 4)::int not between 1900 and 2200 then return false; end if;
  return substr(d, 9, 2)::int
    <= extract(day from make_date(substr(d, 1, 4)::int, substr(d, 6, 2)::int, 1) + interval '1 month - 1 day');
end $$;

-- A UTC instant as produced by Date.toISOString(): "YYYY-MM-DDTHH:MM:SS(.sss)Z".
create or replace function public.instant_ok(t text) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if t is null or t !~ '^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?Z$' then return false; end if;
  return public.date_ok(substr(t, 1, 10));
end $$;

-- start_at/end_at rules (lib/types.ts): all-day = two dates, end is the LAST day (on or after the start);
-- timed = two UTC instants, end strictly after start.
create or replace function public.span_ok(p_all_day boolean, s text, e text) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if p_all_day is null then return false; end if;
  if p_all_day then
    if not (public.date_ok(s) and public.date_ok(e)) then return false; end if;
    return e >= s; -- same fixed-width format, so text order is date order
  end if;
  if not (public.instant_ok(s) and public.instant_ok(e)) then return false; end if;
  return e::timestamptz > s::timestamptz;
end $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  -- The database owns updated_at: it is the version the app's conditional updates compare against.
  new.updated_at := clock_timestamp();
  return new;
end $$;

-- =============================================================================================================
-- 2. Tables (columns match lib/types.ts)
-- =============================================================================================================

create table if not exists public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  emoji text not null default '',
  settings jsonb not null default '{"week_starts":1,"time_format":"12h","default_reminders":[30],"day_start":"08:00","day_end":"22:00","weekly_digest":true}',
  updated_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  emoji text not null default '',
  color text not null,
  created_by uuid not null,
  invite_token text not null default public.random_token(),
  invite_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists groups_invite_token on public.groups (invite_token);

-- A person in a group: an account (user_id) or a managed member without one (user_id null).
create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid references auth.users on delete cascade,
  display_name text not null,
  color text not null,
  role text not null default 'member',
  share_mode text not null default 'details',
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists group_members_name on public.group_members (group_id, lower(display_name));
create unique index if not exists group_members_color on public.group_members (group_id, color);
create unique index if not exists group_members_user on public.group_members (group_id, user_id) where user_id is not null;
create unique index if not exists group_members_one_owner on public.group_members (group_id) where role = 'owner';
create index if not exists group_members_by_user on public.group_members (user_id) where user_id is not null;

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  title text not null,
  emoji text not null default '',
  target int not null default 1,
  period text not null default 'month',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists goals_group on public.goals (group_id);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups on delete cascade, -- null = "Just me"
  created_by uuid not null default auth.uid(),
  title text not null,
  notes text not null default '',
  location text not null default '',
  all_day boolean not null default false,
  start_at text not null,
  end_at text not null,
  repeat text not null default 'none',
  repeat_until date,
  skip_dates date[] not null default '{}',
  attendees uuid[] not null default '{}',
  kind text not null default 'event',
  goal_id uuid references public.goals on delete set null,
  reminders int[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists events_group on public.events (group_id) where group_id is not null;
create index if not exists events_just_me on public.events (created_by) where group_id is null;
create index if not exists events_goal on public.events (goal_id) where goal_id is not null;

create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  name text not null,
  emoji text not null default '',
  kind text not null default 'todo',
  sort double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lists_group on public.lists (group_id);

create table if not exists public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists on delete cascade,
  group_id uuid not null references public.groups on delete cascade,
  text text not null,
  qty text not null default '',
  done boolean not null default false,
  done_by uuid references public.group_members on delete set null,
  done_at timestamptz,
  assignee uuid references public.group_members on delete set null,
  due_date date,
  sort double precision not null default 0,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists list_items_list on public.list_items (list_id);
create index if not exists list_items_group on public.list_items (group_id);
create index if not exists list_items_assignee on public.list_items (assignee) where assignee is not null;
create index if not exists list_items_done_by on public.list_items (done_by) where done_by is not null;

create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups on delete cascade,
  member_id uuid references public.group_members on delete set null,
  title text not null,
  kind text not null default 'other',
  date date not null,
  year_known boolean not null default true,
  remind_days int[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists milestones_group on public.milestones (group_id);
create index if not exists milestones_member on public.milestones (member_id) where member_id is not null;

-- Connected calendars: a secret iCal address refreshed by the ics-sync function, or a one-off .ics import.
create table if not exists public.calendar_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null,
  url text,
  color text not null,
  enabled boolean not null default true,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists calendar_sources_user on public.calendar_sources (user_id);
create index if not exists calendar_sources_due on public.calendar_sources (last_synced_at) where kind = 'url' and enabled;

-- Occurrences from connected calendars, already expanded for -30..+180 days.
create table if not exists public.external_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source_id uuid not null references public.calendar_sources on delete cascade,
  uid text not null default '',
  title text not null default '',
  all_day boolean not null default false,
  start_at text not null,
  end_at text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists external_events_user on public.external_events (user_id);
create index if not exists external_events_source on public.external_events (source_id);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

-- Reminder queue. The app writes planned rows (lib/reminders.ts); the push function sends due ones each minute.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,
  fire_at timestamptz not null,
  title text not null,
  body text not null default '',
  url text not null default '/',
  source text not null default 'plan', -- plan: re-planned by the app; snooze: made by a notification button; test
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists notifications_due on public.notifications (fire_at) where sent_at is null;
create index if not exists notifications_user_unsent on public.notifications (user_id) where sent_at is null;
create index if not exists notifications_sent on public.notifications (sent_at) where sent_at is not null;

-- The secret address of each account's calendar feed (feed function). Anyone holding the link can read the
-- feed, so Settings can replace the token, which stops the old link.
create table if not exists public.calendar_feeds (
  user_id uuid primary key references auth.users on delete cascade,
  token text not null unique default public.random_token(),
  created_at timestamptz not null default now()
);

-- =============================================================================================================
-- 3. Constraints (replaced on every run; NOT VALID so a re-run never fails on rows saved under older rules,
--    while every new or changed row is checked)
-- =============================================================================================================

do $$
declare c record;
begin
  -- Same-owner reference: an occurrence must belong to the owner of its calendar (foreign keys ignore RLS).
  if not exists (select 1 from pg_constraint where conname = 'calendar_sources_id_user_key') then
    alter table public.calendar_sources add constraint calendar_sources_id_user_key unique (id, user_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'external_events_source_owner_fk') then
    alter table public.external_events add constraint external_events_source_owner_fk
      foreign key (source_id, user_id) references public.calendar_sources (id, user_id) on delete cascade;
  end if;

  for c in select * from (values
    ('profiles', 'profiles_rules',
     $c$char_length(display_name) <= 40 and char_length(emoji) <= 8
        and jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 2000$c$),
    ('groups', 'groups_rules',
     $c$char_length(name) between 1 and 40 and btrim(name) <> '' and char_length(emoji) <= 8
        and color = any (public.member_colors()) and invite_token ~ '^[A-Za-z0-9_-]{20,64}$'$c$),
    ('group_members', 'group_members_rules',
     $c$char_length(display_name) between 1 and 40 and btrim(display_name) <> ''
        and color = any (public.member_colors()) and role in ('owner', 'member')
        and share_mode in ('details', 'busy', 'none') and (role = 'member' or user_id is not null)$c$),
    ('goals', 'goals_rules',
     $c$char_length(title) between 1 and 60 and btrim(title) <> '' and char_length(emoji) <= 8
        and target between 1 and 31 and period in ('week', 'month')$c$),
    ('events', 'events_rules',
     $c$char_length(title) between 1 and 120 and btrim(title) <> '' and char_length(notes) <= 2000
        and char_length(location) <= 200 and public.span_ok(all_day, start_at, end_at)
        and repeat in ('none', 'daily', 'weekly', 'biweekly', 'monthly', 'yearly')
        and (repeat_until is null or repeat_until between '1900-01-01' and '2200-12-31')
        and cardinality(skip_dates) <= 500 and array_position(skip_dates, null) is null
        and cardinality(attendees) <= 6 and array_position(attendees, null) is null
        and kind in ('event', 'plan')
        and cardinality(reminders) <= 5 and array_position(reminders, null) is null
        and 0 <= all (reminders) and 40320 >= all (reminders)
        and (group_id is not null or (cardinality(attendees) = 0 and goal_id is null))$c$),
    ('lists', 'lists_rules',
     $c$char_length(name) between 1 and 60 and btrim(name) <> '' and char_length(emoji) <= 8
        and kind in ('todo', 'grocery', 'other') and sort between -1e15 and 1e15$c$),
    ('list_items', 'list_items_rules',
     $c$char_length(text) between 1 and 200 and btrim(text) <> '' and char_length(qty) <= 40
        and (due_date is null or due_date between '1900-01-01' and '2200-12-31') and sort between -1e15 and 1e15$c$),
    ('milestones', 'milestones_rules',
     $c$char_length(title) between 1 and 80 and btrim(title) <> ''
        and kind in ('birthday', 'anniversary', 'other') and date between '1900-01-01' and '2200-12-31'
        and cardinality(remind_days) <= 4 and array_position(remind_days, null) is null
        and 0 <= all (remind_days) and 60 >= all (remind_days)$c$),
    ('calendar_sources', 'calendar_sources_rules',
     $c$char_length(name) between 1 and 60 and btrim(name) <> '' and kind in ('url', 'file')
        and ((kind = 'url' and url ~ '^https://[^\s/?#@]+' and char_length(url) <= 2000) or (kind = 'file' and url is null))
        and color ~ '^#[0-9A-Fa-f]{6}$' and (last_error is null or char_length(last_error) <= 300)$c$),
    ('external_events', 'external_events_rules',
     $c$char_length(uid) <= 500 and char_length(title) <= 200 and public.span_ok(all_day, start_at, end_at)$c$),
    -- Push endpoints: HTTPS on a known browser push service only (the push function checks the same list).
    ('push_subscriptions', 'push_subscriptions_rules',
     $c$endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
        and char_length(endpoint) <= 1000 and char_length(p256dh) <= 200 and char_length(auth) <= 100$c$),
    -- url is a path inside the app ("/calendar/?date=..."), never another site.
    ('notifications', 'notifications_rules',
     $c$char_length(key) between 1 and 200 and char_length(title) between 1 and 120 and char_length(body) <= 300
        and char_length(url) <= 200 and url ~ '^/([^/\\]|$)' and source in ('plan', 'snooze', 'test')$c$),
    ('calendar_feeds', 'calendar_feeds_rules', $c$token ~ '^[A-Za-z0-9_-]{20,64}$'$c$)
  ) as v(tbl, name, def) loop
    execute format('alter table public.%I drop constraint if exists %I', c.tbl, c.name);
    execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.name, c.def);
  end loop;
end $$;

-- =============================================================================================================
-- 4. Membership helper and Row Level Security
-- =============================================================================================================

-- Whether the signed-in account is in a group. Only ever answers about the caller (auth.uid()).
create or replace function public.is_member(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid());
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'groups', 'group_members', 'goals', 'events', 'lists', 'list_items', 'milestones',
                           'calendar_sources', 'external_events', 'push_subscriptions', 'notifications', 'calendar_feeds'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- updated_at drives the "changed on another device" check, so the database owns it.
  foreach t in array array['profiles', 'groups', 'group_members', 'goals', 'events', 'lists', 'list_items', 'milestones', 'external_events'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- A calendar's version changes only when its owner edits it, not when the server records a sync, so turning a
-- calendar on or off right after a background sync is not refused as a stale edit.
create or replace function public.touch_calendar_source() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.name, new.kind, new.url, new.color, new.enabled, new.user_id)
     is distinct from (old.name, old.kind, old.url, old.color, old.enabled, old.user_id) then
    new.updated_at := clock_timestamp();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;
drop trigger if exists touch on public.calendar_sources;
create trigger touch before update on public.calendar_sources for each row execute function public.touch_calendar_source();

-- Drop every policy this file manages, then create them fresh (so a renamed policy never lingers).
do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('profiles', 'groups', 'group_members', 'goals', 'events', 'lists',
             'list_items', 'milestones', 'calendar_sources', 'external_events', 'push_subscriptions', 'notifications', 'calendar_feeds') loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- Own profile only; other people's names come from group_members.display_name.
create policy own_select on public.profiles for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.profiles for insert to authenticated with check (user_id = auth.uid());
create policy own_update on public.profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Groups and members: read by members; no write policies, so direct writes are refused (functions below).
create policy members_read on public.groups for select to authenticated using (public.is_member(id));
create policy members_read on public.group_members for select to authenticated using (public.is_member(group_id));

-- Events: "Just me" rows for their creator; group rows for the group's members.
create policy events_access on public.events for all to authenticated
  using ((group_id is null and created_by = auth.uid()) or (group_id is not null and public.is_member(group_id)))
  with check ((group_id is null and created_by = auth.uid()) or (group_id is not null and public.is_member(group_id)));

create policy members_access on public.lists for all to authenticated using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy members_access on public.list_items for all to authenticated using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy members_access on public.goals for all to authenticated using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy members_access on public.milestones for all to authenticated using (public.is_member(group_id)) with check (public.is_member(group_id));

-- Private to their owner.
create policy own_rows on public.calendar_sources for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_rows on public.external_events for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Devices are added through save_push_subscription (a browser endpoint moves to whoever turned it on last).
create policy own_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy own_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
-- Reminders: read, add and remove your own; never edit them or mark them sent (only the push function does).
create policy own_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.notifications for insert to authenticated with check (user_id = auth.uid());
create policy own_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
-- Feed tokens are made and replaced by calendar_feed_token().
create policy own_select on public.calendar_feeds for select to authenticated using (user_id = auth.uid());

-- Table privileges: nothing for anonymous visitors; signed-in users get only what the policies above can allow.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'groups', 'group_members', 'goals', 'events', 'lists', 'list_items', 'milestones',
                           'calendar_sources', 'external_events', 'push_subscriptions', 'notifications', 'calendar_feeds'] loop
    execute format('revoke all on public.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on public.%I from authenticated', t);
      execute format('grant %s on public.%I to authenticated', case
        when t in ('groups', 'group_members', 'calendar_feeds') then 'select'
        when t = 'profiles' then 'select, insert, update'
        when t = 'push_subscriptions' then 'select, delete'
        when t = 'notifications' then 'select, insert, delete'
        else 'select, insert, update, delete' end, t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant all on public.%I to service_role', t); end if;
  end loop;
end $$;

-- =============================================================================================================
-- 5. Accounts: a profile for every account; leaving cleanly when an account is deleted
-- =============================================================================================================

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, display_name)
  values (new.id, left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40))
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists groupy_on_auth_user_created on auth.users;
create trigger groupy_on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Accounts created before this file was run.
insert into public.profiles (user_id, display_name)
select u.id, left(btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), 40) from auth.users u
on conflict (user_id) do nothing;

-- The name someone gets in a group when they don't type one: profile name, then the start of their email.
create or replace function public.default_name(p_user uuid, p_given text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(btrim(coalesce(p_given, '')), ''),
    nullif(left(btrim((select display_name from public.profiles where user_id = p_user)), 40), ''),
    nullif(left(split_part((select email from auth.users where id = p_user), '@', 1), 40), ''),
    'Friend');
$$;

-- First palette colour nobody in the group uses yet.
create or replace function public.free_color(p_group uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c from unnest(public.member_colors()) with ordinality as p(c, i)
     where not exists (select 1 from public.group_members m where m.group_id = p_group and m.color = p.c)
     order by i limit 1),
    (public.member_colors())[1]);
$$;

-- Takes someone out of a group: drops them from attendees (their past events stay), then deletes their member
-- row (list items they were assigned or ticked, and birthdays linked to them, are unlinked by foreign keys).
create or replace function public.detach_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  -- Locking the row makes a concurrent "add event with this attendee" wait, then fail its check.
  select group_id into g from public.group_members where id = p_member for update;
  if g is null then return; end if;
  update public.events set attendees = array_remove(attendees, p_member) where group_id = g and p_member = any (attendees);
  delete from public.group_members where id = p_member;
end $$;

-- When an account is deleted (Supabase dashboard): owned groups pass to the longest-standing member with an
-- account, or are deleted when nobody else has one; "Just me" events go.
create or replace function public.handle_deleted_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record; heir uuid;
begin
  for m in select * from public.group_members where user_id = old.id order by group_id loop
    perform 1 from public.groups where id = m.group_id for update;
    if m.role = 'owner' then
      select id into heir from public.group_members
      where group_id = m.group_id and user_id is not null and id <> m.id order by joined_at, id limit 1;
      if heir is null then
        delete from public.groups where id = m.group_id;
        continue;
      end if;
      update public.group_members set role = 'member' where id = m.id;
      update public.group_members set role = 'owner' where id = heir;
    end if;
    perform public.detach_member(m.id);
  end loop;
  delete from public.events where group_id is null and created_by = old.id;
  return old;
end $$;
drop trigger if exists groupy_on_auth_user_deleted on auth.users;
create trigger groupy_on_auth_user_deleted before delete on auth.users for each row execute function public.handle_deleted_user();

-- =============================================================================================================
-- 6. Validation triggers (the same rules as the app; the database never trusts the client)
-- =============================================================================================================

create or replace function public.check_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- Who made it is decided here, never taken from the client.
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
  else
    new.created_by := old.created_by;
  end if;
  if cardinality(new.attendees) > 0 then
    -- No duplicates, first mention wins.
    new.attendees := array(select a from unnest(new.attendees) with ordinality as u(a, i) group by a order by min(i));
  end if;

  if new.group_id is null then
    if cardinality(new.attendees) > 0 then perform rule('"Just me" events can''t include other people.'); end if;
    if new.goal_id is not null then perform rule('"Just me" events can''t count toward a group goal.'); end if;
    return new;
  end if;

  -- Only what changed is checked, so cascades (a member or goal removed) never trip over other rows.
  if cardinality(new.attendees) > 0 and (tg_op = 'INSERT' or new.attendees is distinct from old.attendees
                                         or new.group_id is distinct from old.group_id) then
    perform 1 from group_members where id = any (new.attendees) and group_id = new.group_id for share;
    get diagnostics n = row_count;
    if n <> cardinality(new.attendees) then perform rule('Everyone taking part must be in this group.'); end if;
  end if;
  if new.goal_id is not null and (tg_op = 'INSERT' or new.goal_id is distinct from old.goal_id
                                  or new.group_id is distinct from old.group_id) then
    if not exists (select 1 from goals where id = new.goal_id and group_id = new.group_id) then
      perform rule('That goal belongs to another group.');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists check_event on public.events;
create trigger check_event before insert or update on public.events for each row execute function public.check_event();

create or replace function public.check_list() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.group_id is distinct from old.group_id then
    perform rule('A list can''t move to another group.');
  end if;
  return new;
end $$;
drop trigger if exists check_list on public.lists;
create trigger check_list before insert or update on public.lists for each row execute function public.check_list();

create or replace function public.check_list_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
  else
    new.created_by := old.created_by;
    if new.group_id is distinct from old.group_id then perform rule('An item can''t move to another group.'); end if;
  end if;
  if tg_op = 'INSERT' or new.list_id is distinct from old.list_id then
    select group_id into g from lists where id = new.list_id;
    if g is null then perform rule('That list was deleted.'); end if;
    if g <> new.group_id then perform rule('That list belongs to another group.'); end if;
  end if;
  if new.assignee is not null and (tg_op = 'INSERT' or new.assignee is distinct from old.assignee)
     and not exists (select 1 from group_members where id = new.assignee and group_id = new.group_id) then
    perform rule('The person it''s assigned to isn''t in this group.');
  end if;
  if new.done_by is not null and (tg_op = 'INSERT' or new.done_by is distinct from old.done_by)
     and not exists (select 1 from group_members where id = new.done_by and group_id = new.group_id) then
    perform rule('The person who ticked it off isn''t in this group.');
  end if;
  -- Ticked off: remember when and by whom (the caller, unless the app said); unticked: forget both.
  if not new.done then
    new.done_by := null;
    new.done_at := null;
  elsif tg_op = 'INSERT' or not old.done then
    if new.done_at is null then new.done_at := now(); end if;
    if new.done_by is null and auth.uid() is not null then
      select id into new.done_by from group_members where group_id = new.group_id and user_id = auth.uid();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists check_list_item on public.list_items;
create trigger check_list_item before insert or update on public.list_items for each row execute function public.check_list_item();

create or replace function public.check_goal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.group_id is distinct from old.group_id then
    perform rule('A goal can''t move to another group.');
  end if;
  return new;
end $$;
drop trigger if exists check_goal on public.goals;
create trigger check_goal before insert or update on public.goals for each row execute function public.check_goal();

create or replace function public.check_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.member_id is not null and (tg_op = 'INSERT' or new.member_id is distinct from old.member_id
                                    or new.group_id is distinct from old.group_id)
     and not exists (select 1 from group_members where id = new.member_id and group_id = new.group_id) then
    perform rule('That person isn''t in this group.');
  end if;
  -- Year not known: stored as 2000 (a leap year, so 29 February is kept).
  if not new.year_known then
    new.date := make_date(2000, extract(month from new.date)::int, extract(day from new.date)::int);
  end if;
  return new;
end $$;
drop trigger if exists check_milestone on public.milestones;
create trigger check_milestone before insert or update on public.milestones for each row execute function public.check_milestone();

-- A planned reminder from the app must be unsent and not in the past; snoozes come only from the push function.
create or replace function public.check_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.sent_at := null;
    if new.source = 'snooze' then perform rule('Snoozed reminders are made by the reminder service.'); end if;
    if new.fire_at < now() - interval '1 minute' then perform rule('That reminder time is in the past.'); end if;
  end if;
  return new;
end $$;
drop trigger if exists check_notification on public.notifications;
create trigger check_notification before insert on public.notifications for each row execute function public.check_notification();

-- Row limits (SPEC 6), so no account can fill the shared free database. Checked once per statement against the
-- rows it added, so a 500-row import costs one count, not 500.
create or replace function public.enforce_limits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  case tg_table_name
  when 'events' then
    if exists (select 1 from (select distinct group_id from new_rows where group_id is not null) n
               where (select count(*) from events e where e.group_id = n.group_id) > 5000) then
      perform rule('This group has 5000 events, the most allowed. Delete some old ones first.');
    end if;
    if exists (select 1 from (select distinct created_by from new_rows where group_id is null) n
               where (select count(*) from events e where e.group_id is null and e.created_by = n.created_by) > 2000) then
      perform rule('You have 2000 "Just me" events, the most allowed. Delete some old ones first.');
    end if;
  when 'lists' then
    if exists (select 1 from (select distinct group_id from new_rows) n
               where (select count(*) from lists l where l.group_id = n.group_id) > 50) then
      perform rule('This group has 50 lists, the most allowed.');
    end if;
  when 'list_items' then
    if exists (select 1 from (select distinct list_id from new_rows) n
               where (select count(*) from list_items i where i.list_id = n.list_id) > 500) then
      perform rule('This list has 500 items, the most allowed. Clear the done ones first.');
    end if;
  when 'goals' then
    if exists (select 1 from (select distinct group_id from new_rows) n
               where (select count(*) from goals x where x.group_id = n.group_id) > 20) then
      perform rule('This group has 20 goals, the most allowed.');
    end if;
  when 'milestones' then
    if exists (select 1 from (select distinct group_id from new_rows) n
               where (select count(*) from milestones x where x.group_id = n.group_id) > 100) then
      perform rule('This group has 100 dates, the most allowed.');
    end if;
  when 'calendar_sources' then
    if exists (select 1 from (select distinct user_id from new_rows) n
               where (select count(*) from calendar_sources x where x.user_id = n.user_id) > 10) then
      perform rule('You have 10 connected calendars, the most allowed. Remove one first.');
    end if;
  when 'external_events' then
    if exists (select 1 from (select distinct user_id from new_rows) n
               where (select count(*) from external_events x where x.user_id = n.user_id) > 5000) then
      perform rule('Your connected calendars have 5000 events, the most allowed. Remove a calendar first.');
    end if;
  when 'push_subscriptions' then
    if exists (select 1 from (select distinct user_id from new_rows) n
               where (select count(*) from push_subscriptions x where x.user_id = n.user_id) > 10) then
      perform rule('Reminders are on for 10 devices, the most allowed. Turn them off on an old device first.');
    end if;
  when 'notifications' then
    if auth.uid() is not null and exists (select 1 from (select distinct user_id from new_rows) n
               where (select count(*) from notifications x where x.user_id = n.user_id and x.sent_at is null) > 3000) then
      perform rule('Too many reminders are planned.');
    end if;
  else
    null;
  end case;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['events', 'lists', 'list_items', 'goals', 'milestones', 'calendar_sources', 'external_events',
                           'push_subscriptions', 'notifications'] loop
    execute format('drop trigger if exists enforce_limits on public.%I', t);
    execute format('create trigger enforce_limits after insert on public.%I referencing new table as new_rows '
                   'for each statement execute function public.enforce_limits()', t);
  end loop;
end $$;

-- =============================================================================================================
-- 7. Groups and members: the only way to change them (security definer, explicit auth.uid() checks)
-- =============================================================================================================

create or replace function public.require_owner(p_group uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then perform rule('Sign in first.'); end if;
  if not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid()) then
    perform rule('You''re not in this group.');
  end if;
  if not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid() and role = 'owner') then
    perform rule('Only the group''s owner can do that.');
  end if;
end $$;

-- Checks a display name for a group: trimmed, 1..40 characters, nobody else there has it (case-insensitive).
create or replace function public.check_member_name(p_group uuid, p_name text, p_except uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare n text := btrim(coalesce(p_name, ''));
begin
  if char_length(n) not between 1 and 40 then perform rule('Names can be 1 to 40 characters.'); end if;
  if exists (select 1 from group_members where group_id = p_group and lower(display_name) = lower(n)
             and id is distinct from p_except) then
    perform rule(format('Someone in this group is already called %s.', n));
  end if;
  return n;
end $$;

create or replace function public.create_group(p_name text, p_emoji text, p_color text, p_my_name text, p_managed text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  gid uuid;
  my text;
  n text;
  names text[] := '{}';
begin
  if uid is null then perform rule('Sign in first.'); end if;
  p_name := btrim(coalesce(p_name, ''));
  p_emoji := btrim(coalesce(p_emoji, ''));
  p_color := lower(btrim(coalesce(p_color, '')));
  if char_length(p_name) not between 1 and 40 then perform rule('Give the group a name of up to 40 characters.'); end if;
  if char_length(p_emoji) > 8 then perform rule('Pick a single emoji.'); end if;
  if not (p_color = any (member_colors())) then perform rule('Pick one of the colours shown.'); end if;
  my := default_name(uid, p_my_name);
  if char_length(my) > 40 then perform rule('Your name can be up to 40 characters.'); end if;
  foreach n in array coalesce(p_managed, '{}') loop
    n := btrim(coalesce(n, ''));
    continue when n = '';
    if char_length(n) > 40 then perform rule('Names can be 1 to 40 characters.'); end if;
    if lower(n) = lower(my) or exists (select 1 from unnest(names) x where lower(x) = lower(n)) then
      perform rule(format('Two people in a group can''t both be called %s.', n));
    end if;
    names := names || n;
  end loop;
  if cardinality(names) > 5 then perform rule('A group can have up to 6 people, including you.'); end if;

  -- One group change at a time per account, so the 20-group limit holds.
  insert into profiles (user_id) values (uid) on conflict (user_id) do nothing;
  perform 1 from profiles where user_id = uid for update;
  if (select count(*) from group_members where user_id = uid) >= 20 then
    perform rule('You''re in 20 groups, the most allowed. Leave one to make another.');
  end if;

  insert into groups (name, emoji, color, created_by) values (p_name, p_emoji, p_color, uid) returning id into gid;
  insert into group_members (group_id, user_id, display_name, color, role) values (gid, uid, my, p_color, 'owner');
  foreach n in array names loop
    insert into group_members (group_id, display_name, color) values (gid, n, free_color(gid));
  end loop;
  return gid;
end $$;

create or replace function public.update_group(p_group uuid, p_name text default null, p_emoji text default null, p_color text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_group);
  if p_name is not null then
    p_name := btrim(p_name);
    if char_length(p_name) not between 1 and 40 then perform rule('Give the group a name of up to 40 characters.'); end if;
  end if;
  if p_emoji is not null then
    p_emoji := btrim(p_emoji);
    if char_length(p_emoji) > 8 then perform rule('Pick a single emoji.'); end if;
  end if;
  if p_color is not null then
    p_color := lower(btrim(p_color));
    if not (p_color = any (member_colors())) then perform rule('Pick one of the colours shown.'); end if;
  end if;
  update groups set name = coalesce(p_name, name), emoji = coalesce(p_emoji, emoji), color = coalesce(p_color, color)
  where id = p_group;
end $$;

-- A new invite link; the old one stops working.
create or replace function public.reset_invite(p_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare tok text;
begin
  perform require_owner(p_group);
  update groups set invite_token = random_token() where id = p_group returning invite_token into tok;
  return tok;
end $$;

create or replace function public.set_invite_enabled(p_group uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_group);
  update groups set invite_enabled = coalesce(p_enabled, false) where id = p_group;
end $$;

-- What an invite link is for. Nothing else about the group is revealed; no row for an unknown token.
create or replace function public.invite_info(p_token text)
returns table (group_name text, emoji text, member_count int, can_join boolean, already_member boolean)
language sql stable security definer set search_path = public as $$
  select g.name, g.emoji, c.n, g.invite_enabled and c.n < 6,
         exists (select 1 from group_members m where m.group_id = g.id and m.user_id = auth.uid())
  from groups g
  cross join lateral (select count(*)::int as n from group_members m where m.group_id = g.id) c
  where auth.uid() is not null and p_token ~ '^[A-Za-z0-9_-]{20,64}$' and g.invite_token = p_token;
$$;

-- Joins with this name (made unique if taken: "Asha 2") and a free colour. Joining again returns the group.
create or replace function public.join_group(p_token text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  g groups;
  base text;
  nm text;
  i int := 1;
begin
  if uid is null then perform rule('Sign in first.'); end if;
  if coalesce(p_token, '') !~ '^[A-Za-z0-9_-]{20,64}$' then perform rule('That invite link isn''t valid.'); end if;
  -- The group row lock serialises joins, so the 6-person limit and unique names/colours hold.
  select * into g from groups where invite_token = p_token for update;
  if not found then perform rule('That invite link doesn''t work any more. Ask for a new one.'); end if;
  if exists (select 1 from group_members where group_id = g.id and user_id = uid) then return g.id; end if;
  if not g.invite_enabled then perform rule('This invite link is turned off. Ask the group''s owner to turn it on.'); end if;
  if (select count(*) from group_members where group_id = g.id) >= 6 then
    perform rule('This group is full (6 of 6).');
  end if;
  insert into profiles (user_id) values (uid) on conflict (user_id) do nothing;
  perform 1 from profiles where user_id = uid for update;
  if (select count(*) from group_members where user_id = uid) >= 20 then
    perform rule('You''re in 20 groups, the most allowed. Leave one to join another.');
  end if;
  base := left(default_name(uid, p_name), 40);
  nm := base;
  while exists (select 1 from group_members where group_id = g.id and lower(display_name) = lower(nm)) loop
    i := i + 1;
    nm := left(base, 37) || ' ' || i;
  end loop;
  insert into group_members (group_id, user_id, display_name, color) values (g.id, uid, nm, free_color(g.id));
  return g.id;
end $$;

-- Owner adds someone without an account (a child, a grandparent). Counts toward the 6.
create or replace function public.add_managed_member(p_group uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare mid uuid; nm text;
begin
  perform require_owner(p_group);
  perform 1 from groups where id = p_group for update;
  if (select count(*) from group_members where group_id = p_group) >= 6 then
    perform rule('This group is full (6 of 6).');
  end if;
  nm := check_member_name(p_group, p_name, null);
  insert into group_members (group_id, display_name, color) values (p_group, nm, free_color(p_group)) returning id into mid;
  return mid;
end $$;

-- Self: name, colour, share mode. Owner: name and colour of managed members, and handing over ownership.
-- p_seen is the updated_at the app loaded; a different one means someone changed the row meanwhile.
create or replace function public.update_member(p_member uuid, p_seen timestamptz, p_display_name text default null,
  p_color text default null, p_share_mode text default null, p_role text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  m group_members;
  me group_members;
  nm text;
  col text;
begin
  if uid is null then perform rule('Sign in first.'); end if;
  select * into m from group_members where id = p_member;
  if not found then perform rule('This person is no longer in the group.'); end if;
  perform 1 from groups where id = m.group_id for update;
  select * into m from group_members where id = p_member;
  if not found then perform rule('This person is no longer in the group.'); end if;
  select * into me from group_members where group_id = m.group_id and user_id = uid;
  if not found then perform rule('You''re not in this group.'); end if;
  if p_seen is not null and m.updated_at <> p_seen then
    -- GY409, not 40001: PostgREST retries serialization failures (40001) in a loop, so that code would hang.
    raise exception using errcode = 'GY409',
      message = 'Someone changed this a moment ago. The latest version is loaded; please try again.';
  end if;

  if p_role is not null then
    if p_role <> 'owner' then perform rule('Only ownership can be handed over.'); end if;
    if me.role <> 'owner' then perform rule('Only the group''s owner can do that.'); end if;
    if m.id <> me.id and m.user_id is null then perform rule('Someone without an account can''t own the group.'); end if;
  end if;
  if (p_display_name is not null or p_color is not null) and m.id <> me.id then
    if m.user_id is not null then perform rule('Only they can change their own name and colour.'); end if;
    if me.role <> 'owner' then perform rule('Only the group''s owner can do that.'); end if;
  end if;
  if p_share_mode is not null then
    if m.id <> me.id then perform rule('Only they can choose what they share.'); end if;
    if p_share_mode not in ('details', 'busy', 'none') then perform rule('Choose Details, Busy only or Hidden.'); end if;
  end if;

  if p_display_name is not null then nm := check_member_name(m.group_id, p_display_name, m.id); end if;
  if p_color is not null then
    col := lower(btrim(p_color));
    if not (col = any (member_colors())) then perform rule('Pick one of the colours shown.'); end if;
    if exists (select 1 from group_members where group_id = m.group_id and color = col and id <> m.id) then
      perform rule('Someone in this group already has that colour. Pick another.');
    end if;
  end if;

  update group_members
  set display_name = coalesce(nm, display_name), color = coalesce(col, color), share_mode = coalesce(p_share_mode, share_mode)
  where id = m.id;
  if p_role = 'owner' and m.id <> me.id then
    update group_members set role = 'member' where id = me.id;
    update group_members set role = 'owner' where id = m.id;
  end if;
end $$;

-- Owner removes someone else (managed or joined). Their past events stay; they are dropped from attendees.
create or replace function public.remove_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m group_members;
begin
  if auth.uid() is null then perform rule('Sign in first.'); end if;
  select * into m from group_members where id = p_member;
  if not found then perform rule('This person is no longer in the group.'); end if;
  perform require_owner(m.group_id);
  if m.user_id = auth.uid() then perform rule('To leave the group yourself, use Leave group.'); end if;
  perform 1 from groups where id = m.group_id for update;
  perform detach_member(p_member);
end $$;

-- An owner hands over first, unless nobody else in the group has an account: then the group is deleted.
create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me group_members;
begin
  if auth.uid() is null then perform rule('Sign in first.'); end if;
  perform 1 from groups where id = p_group for update;
  select * into me from group_members where group_id = p_group and user_id = auth.uid();
  if not found then perform rule('You''re not in this group.'); end if;
  if me.role = 'owner' then
    if exists (select 1 from group_members where group_id = p_group and user_id is not null and id <> me.id) then
      perform rule('Make someone else the owner before you leave.');
    end if;
    delete from groups where id = p_group;
    return;
  end if;
  perform detach_member(me.id);
end $$;

create or replace function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_group);
  delete from groups where id = p_group;
end $$;

-- =============================================================================================================
-- 8. Busy times of the other members (lib/repo/busy.ts BusyRow)
-- =============================================================================================================

-- For each requested group the caller is in: the other joined members' enabled connected-calendar occurrences
-- and "Just me" events overlapping [p_from, p_to), as their share mode allows (titles null for Busy only,
-- nothing for Hidden). All-day rows are matched with a day of slack either side (the server doesn't know each
-- member's time zone); the app trims them exactly when it unrolls repeats.
create or replace function public.group_busy_rows(p_groups uuid[], p_from timestamptz, p_to timestamptz)
returns table (group_id uuid, member_id uuid, source text, all_day boolean, start_at text, end_at text,
               repeat text, repeat_until text, skip_dates text[], title text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  d_from text;
  d_to text;
begin
  if v_uid is null then perform rule('Sign in first.'); end if;
  if p_from is null or p_to is null or p_to <= p_from or coalesce(cardinality(p_groups), 0) = 0 then return; end if;
  if p_to - p_from > interval '400 days' then perform rule('Busy times can be loaded for up to 400 days at a time.'); end if;
  if cardinality(p_groups) > 50 then perform rule('Too many groups at once.'); end if;
  d_from := to_char((p_from at time zone 'UTC')::date - 1, 'YYYY-MM-DD');
  d_to := to_char((p_to at time zone 'UTC')::date + 1, 'YYYY-MM-DD');

  return query
  with mem as (
    select m.group_id as gid, m.id as mid, m.user_id as muser, m.share_mode as mode
    from group_members m
    where m.group_id = any (p_groups) and m.user_id is not null and m.user_id <> v_uid
      and m.share_mode in ('details', 'busy')
      and exists (select 1 from group_members me where me.group_id = m.group_id and me.user_id = v_uid)
  ), rows as (
    select mem.gid, mem.mid, 'calendar'::text as src, x.all_day as ad, x.start_at as s, x.end_at as e,
           'none'::text as rep, null::text as until, '{}'::text[] as skips,
           case when mem.mode = 'details' then x.title else null end as t, x.id as rid
    from mem
    join external_events x on x.user_id = mem.muser
    join calendar_sources c on c.id = x.source_id and c.enabled
    where case when x.all_day then x.start_at <= d_to and x.end_at >= d_from
               else x.start_at::timestamptz < p_to and x.end_at::timestamptz > p_from end
    union all
    select mem.gid, mem.mid, 'personal'::text, ev.all_day, ev.start_at, ev.end_at, ev.repeat,
           to_char(ev.repeat_until, 'YYYY-MM-DD'),
           coalesce((select array_agg(to_char(d, 'YYYY-MM-DD') order by d) from unnest(ev.skip_dates) d), '{}'::text[]),
           case when mem.mode = 'details' then ev.title else null end, ev.id
    from mem
    join events ev on ev.group_id is null and ev.created_by = mem.muser
    where (case when ev.all_day then ev.start_at <= d_to else ev.start_at::timestamptz < p_to end)
      and (case when ev.repeat <> 'none' then ev.repeat_until is null or to_char(ev.repeat_until, 'YYYY-MM-DD') >= d_from
                when ev.all_day then ev.end_at >= d_from
                else ev.end_at::timestamptz > p_from end)
  )
  select r.gid, r.mid, r.src, r.ad, r.s, r.e, r.rep, r.until, r.skips, r.t
  from rows r
  order by r.gid, r.mid, r.src, r.rid; -- stable order, so the app can page through the result
end $$;

-- =============================================================================================================
-- 9. Devices, calendar feed, reminder queue, connected-calendar sync
-- =============================================================================================================

-- Turns reminders on for this browser. A browser endpoint belongs to whoever turned reminders on there last,
-- so a shared computer never keeps sending one person's reminders to the next.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform rule('Sign in first.'); end if;
  if coalesce(p_endpoint, '') !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
     or char_length(p_endpoint) > 1000 then
    perform rule('This browser''s notification service isn''t supported. Try Chrome, Edge, Firefox or Safari.');
  end if;
  if coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' or char_length(p_p256dh) > 200 or char_length(p_auth) > 100 then
    perform rule('This browser gave an incomplete notification subscription. Try turning reminders on again.');
  end if;
  delete from push_subscriptions where endpoint = p_endpoint and user_id <> uid;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- My calendar-feed token, created on first use; p_reset replaces it so the old address stops working.
create or replace function public.calendar_feed_token(p_reset boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tok text;
begin
  if uid is null then perform rule('Sign in first.'); end if;
  insert into calendar_feeds (user_id) values (uid) on conflict (user_id) do nothing;
  if p_reset then
    update calendar_feeds set token = random_token(), created_at = now() where user_id = uid returning token into tok;
  else
    select token into tok from calendar_feeds where user_id = uid;
  end if;
  return tok;
end $$;

-- The sender's batches: due reminders, oldest first, at most per_user per account, claimed (marked sent) in the
-- same statement so two overlapping runs never send one twice. Service role only.
create or replace function public.claim_due_notifications(batch int default 100, per_user int default 10)
returns setof public.notifications language sql set search_path = public as $$
  with due as (
    select id, fire_at, row_number() over (partition by user_id order by fire_at) as n
    from public.notifications
    where sent_at is null and fire_at <= now() and fire_at >= now() - interval '6 hours'
  ), picked as (
    select id from due where n <= per_user order by fire_at limit batch
  )
  update public.notifications set sent_at = now()
  where id in (select id from picked) and sent_at is null
  returning *;
$$;

-- Replaces one connected calendar's occurrences in a single transaction (the calendar never shows empty
-- half-way) and records the successful sync. Invalid rows are skipped. Returns how many were saved, or -1 when
-- the calendar was removed meanwhile. Service role only (the ics-sync function).
create or replace function public.replace_external_events(p_source uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare src calendar_sources; n int;
begin
  select * into src from calendar_sources where id = p_source for update;
  if not found then return -1; end if;
  delete from external_events where source_id = p_source;
  insert into external_events (user_id, source_id, uid, title, all_day, start_at, end_at)
  select src.user_id, src.id, left(coalesce(r ->> 'uid', ''), 500), left(coalesce(r ->> 'title', ''), 200),
         (r ->> 'all_day')::boolean, r ->> 'start_at', r ->> 'end_at'
  from jsonb_array_elements(case when jsonb_typeof(p_rows) = 'array' then p_rows else '[]'::jsonb end) r
  where jsonb_typeof(r -> 'all_day') = 'boolean'
    and span_ok((r ->> 'all_day')::boolean, r ->> 'start_at', r ->> 'end_at');
  get diagnostics n = row_count;
  update calendar_sources set last_synced_at = now(), last_error = null where id = p_source;
  return n;
end $$;

-- =============================================================================================================
-- 10. Who may call what
-- =============================================================================================================

do $$
declare
  f text;
  -- Called by the app (signed-in users).
  app text[] := array[
    'create_group(text, text, text, text, text[])', 'update_group(uuid, text, text, text)', 'reset_invite(uuid)',
    'set_invite_enabled(uuid, boolean)', 'invite_info(text)', 'join_group(text, text)', 'add_managed_member(uuid, text)',
    'update_member(uuid, timestamptz, text, text, text, text)', 'remove_member(uuid)', 'leave_group(uuid)',
    'delete_group(uuid)', 'group_busy_rows(uuid[], timestamptz, timestamptz)',
    'save_push_subscription(text, text, text)', 'calendar_feed_token(boolean)'];
  -- Used inside row checks, column defaults and policies, which run as the signed-in user. Pure; they reveal
  -- nothing (is_member answers only about the caller).
  shared text[] := array[
    'is_member(uuid)', 'member_colors()', 'random_token()', 'date_ok(text)', 'instant_ok(text)', 'span_ok(boolean, text, text)'];
  -- Server only.
  service text[] := array['claim_due_notifications(int, int)', 'replace_external_events(uuid, jsonb)'];
  -- Internal: triggers and helpers of the functions above. Nobody calls these directly.
  internal text[] := array[
    'rule(text)', 'touch_updated_at()', 'touch_calendar_source()', 'handle_new_user()', 'handle_deleted_user()',
    'default_name(uuid, text)', 'free_color(uuid)', 'detach_member(uuid)', 'check_event()', 'check_list()',
    'check_list_item()', 'check_goal()', 'check_milestone()', 'check_notification()', 'enforce_limits()',
    'require_owner(uuid)', 'check_member_name(uuid, text, uuid)'];
  has_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
  has_service boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  foreach f in array app || shared || service || internal loop
    execute format('revoke all on function public.%s from public', f);
    if has_anon then execute format('revoke all on function public.%s from anon', f); end if;
    if has_auth then execute format('revoke all on function public.%s from authenticated', f); end if;
    if has_service then execute format('revoke all on function public.%s from service_role', f); end if;
  end loop;
  foreach f in array app || shared loop
    if has_auth then execute format('grant execute on function public.%s to authenticated', f); end if;
    if has_service then execute format('grant execute on function public.%s to service_role', f); end if;
  end loop;
  foreach f in array service loop
    if has_service then execute format('grant execute on function public.%s to service_role', f); end if;
  end loop;
end $$;

-- =============================================================================================================
-- 11. Realtime: the app reloads when someone in a group changes something (RLS still applies)
-- =============================================================================================================

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publication supabase_realtime not found: live updates are off until Realtime is enabled.';
    return;
  end if;
  if (select puballtables from pg_publication where pubname = 'supabase_realtime') then
    return; -- already publishes every table
  end if;
  foreach t in array array['groups', 'group_members', 'events', 'lists', 'list_items', 'goals', 'milestones'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
