# Setting up Groupy's hosted backend (Supabase, free plan)

Without Supabase, Groupy runs in **demo mode**: everything stays in one browser or phone, and you can't share a group with anyone. Connecting a free Supabase project gives you accounts, shared groups (2 to 6 people, up to 20 groups each), live updates, connected calendars that refresh on the server, a private calendar feed, and push reminders on the web.

Allow about 30 minutes. Everything below is free: you need a GitHub (or email) account, Node.js 20 or newer, and this repository on your computer.

| You will set up | Where | Step |
| --- | --- | --- |
| The project (database, accounts, API) | supabase.com | 1 |
| Tables, security rules, database functions | SQL Editor, `supabase/schema.sql` | 2 |
| Sign-in settings | Authentication | 3 |
| The site's two keys | `.env.local`, your host, GitHub secrets | 4 |
| Three Edge Functions: `push`, `feed`, `ics-sync` | Supabase CLI (via `npx`) | 5, 6 |
| Function secrets (push keys, cron secret) | CLI or dashboard | 7 |
| Background jobs (reminders, calendar refresh, clean-up) | SQL Editor, `supabase/cron.sql` | 8 |
| Live updates check | Database, Publications | 9 |

---

## 1. Create the project

1. Go to [supabase.com](https://supabase.com) and click **Start your project**. Sign in with GitHub (or email).
2. Create an **organization** if asked: any name, plan **Free**.
3. Click **New project**:
   - **Name**: `groupy`.
   - **Database password**: click **Generate a password** and save it in your password manager. Groupy never needs it, but database tools do.
   - **Region**: **South Asia (Mumbai)** (`ap-south-1`). Pick the region closest to your group; Mumbai is fastest for India.
   - **Plan**: Free.
4. Click **Create new project** and wait about two minutes until the dashboard says the project is ready.
5. Note your **project reference**: the part of the address `https://supabase.com/dashboard/project/abcdefghijklmnop` after `/project/` (also under **Project Settings → General**). Your project's address is `https://abcdefghijklmnop.supabase.co`.

## 2. Create the database (schema.sql)

1. In the left sidebar open **SQL Editor** and click **New query** (the `+`).
2. Open [`supabase/schema.sql`](../supabase/schema.sql) from this repository, copy **all** of it, paste it into the editor and click **Run** (or Ctrl/Cmd + Enter).
3. You should see **Success. No rows returned**. If Supabase warns that the query has "destructive operations", that is the file replacing its own policies and triggers: click **Run this query**.
4. Check: **Table Editor** lists 13 tables (`profiles`, `groups`, `group_members`, `events`, `lists`, `list_items`, `goals`, `milestones`, `calendar_sources`, `external_events`, `push_subscriptions`, `notifications`, `calendar_feeds`), each without the red "RLS disabled" label.

The file is safe to run again at any time, and you should run it again after updating Groupy: it creates only what is missing and replaces functions, rules and policies.

What it sets up, in short (details in the file's comments and in [`SPEC.md`](../SPEC.md) section 6):

- **Row Level Security on every table.** Members read and write their groups' events, lists, goals and dates; connected calendars, reminders and devices are private to their owner; profiles are private (others see your name in each group).
- **Groups and members only change through checked functions** (`create_group`, `join_group`, `update_member`, `leave_group`...). They enforce 6 people per group (under a lock, so two people joining at once can't make 7), unique names and colours in a group, owner-only actions, and the leave rules.
- **Triggers that never trust the app**: attendees must be in the group, a plan's goal must be in the same group, "Just me" events have no attendees or goal, list items belong to their list's group, who-created-it is set by the database, plus row limits (20 groups per account, 5000 events per group, 500 items per list...) so no one account can fill the free database.
- **Stale edits are refused**: every change says which version it edited; if someone else changed it first, the app reloads and asks you to try again.
- **Busy times** (`group_busy_rows`): other members' connected calendars and "Just me" events, filtered by each member's choice (Details, Busy only, Hidden) in each group.

## 3. Sign-in settings

Open **Authentication** in the sidebar.

1. **Sign In / Providers → Email**: keep **Email** enabled.
2. **Confirm email**: choose one.
   - **Off** (simplest for a private group of friends): people can use Groupy straight after signing up.
   - **On** (recommended if the site is public): Supabase's built-in email sender only delivers to members of your Supabase organization and only about 2 emails an hour, so also set up a free email provider: **Authentication → Emails → SMTP Settings**, with for example [Resend](https://resend.com) (free: 3,000 emails a month, 100 a day) or [Brevo](https://www.brevo.com) (free: 300 a day). The same applies to "Forgot password" emails.
3. **Minimum password length**: 8 is a good choice.
4. **Allow new users to sign up** (under **Sign In / Providers**, user signups): keep it **on** while your group members create accounts. Turn it off afterwards to close the site: the sign-in screen then says "New sign-ups are closed."
5. **URL Configuration**:
   - **Site URL**: your hosted site, for example `https://groupy.vercel.app` (see [`HOSTING.md`](HOSTING.md)). Password-reset and confirmation links return here.
   - **Redirect URLs**: add `https://groupy.vercel.app/**` (your site) and, for local development, `http://localhost:3000/**`.

## 4. Put the keys in the site

1. Open **Project Settings → API Keys**. Copy the **Publishable key** (`sb_publishable_...`). If your project only shows **Legacy API keys**, copy the **anon public** key instead. Never use a **secret** or **service_role** key in the site: it bypasses every security rule.
2. Your **Project URL** is `https://<project-ref>.supabase.co` (also shown under **Project Settings → Data API**).
3. For local development, create `.env.local` in the repository root (it is git-ignored):

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://abcdefghijklmnop.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_xxxxxxxxxxxxxxxxxxxx
   # Your hosted site's address: used in invite links shared from the Android/iOS apps and in emails.
   NEXT_PUBLIC_SITE_URL=https://groupy.vercel.app
   # The public VAPID key from step 7, for push reminders on the web.
   NEXT_PUBLIC_VAPID_PUBLIC_KEY=
   ```

4. Add the same variables to your web host (Vercel/Netlify/Cloudflare Pages: **Settings → Environment Variables**) and redeploy. They are built into the site, so a change needs a new deploy.
5. For the Android and iOS apps, add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SITE_URL` as **repository secrets** on GitHub (**Settings → Secrets and variables → Actions → New repository secret**). The release workflow builds the apps in hosted mode when they exist ([`RELEASE.md`](RELEASE.md)).

The publishable key is meant to be public: it only lets the browser talk to your project, and Row Level Security decides what each signed-in person can see.

Now `npm run dev` (or your hosted site) shows the sign-in screen instead of the demo. Create your account; the name you enter is the default name in your groups.

## 5. Install nothing: use the Supabase CLI through npx

The Edge Functions are deployed with the official command-line tool, run straight from npm:

```bash
npx supabase@latest --version
npx supabase login             # opens the browser once to authorise the CLI
npx supabase link --project-ref abcdefghijklmnop
```

Run these from the repository root. `supabase/config.toml` (in the repo) already turns off the gateway login check for these three functions, so the `--no-verify-jwt` flags below are a belt-and-braces repeat.

## 6. Deploy the three functions

```bash
npx supabase functions deploy push --no-verify-jwt
npx supabase functions deploy feed --no-verify-jwt
npx supabase functions deploy ics-sync --no-verify-jwt
```

If the CLI complains that Docker isn't running, add `--use-api` to each command (the bundling then happens on Supabase's side).

`--no-verify-jwt` is deliberate: browsers' notification buttons, calendar apps and the scheduled jobs can't send a Supabase login. Each function checks its caller itself:

| Function | Called by | How it checks the caller |
| --- | --- | --- |
| `push` | the scheduled job, every minute; notification buttons | the cron secret; a button carries its notification's unguessable id |
| `feed` | Google/Apple/Outlook calendar, `GET ?token=` | the account's secret feed token (Settings can replace it) |
| `ics-sync` | the app ("Add by link", "Sync now"); the scheduled job | the signed-in person's access token (only their calendars); or the cron secret |

`ics-sync` only downloads public `https://` addresses on the standard port (no IP addresses, `localhost`, `.local`, `.internal`...), re-checks every redirect, gives up after 10 seconds or 2 MB, and records any problem on the calendar so the app can show it.

Check: **Edge Functions** in the dashboard lists `push`, `feed` and `ics-sync`.

## 7. Function secrets

1. Make a push key pair (VAPID) and a cron secret:

   ```bash
   npx web-push generate-vapid-keys
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

2. Save them as function secrets (replace the values):

   ```bash
   npx supabase secrets set \
     VAPID_PUBLIC_KEY=BPxxxxxxxx \
     VAPID_PRIVATE_KEY=xxxxxxxx \
     VAPID_SUBJECT=mailto:you@example.com \
     CRON_SECRET=the-long-random-string
   ```

   Or in the dashboard: **Edge Functions → Secrets → Add new secret**, one per line above. `SUPABASE_URL` and the service key are provided to functions automatically; don't add them.

3. Put the **public** VAPID key in the site as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (step 4) and redeploy the site. The private key stays only in Supabase.

## 8. Background jobs (cron.sql)

1. **SQL Editor → New query**. Paste all of [`supabase/cron.sql`](../supabase/cron.sql).
2. **In the editor** (not in your repository), replace the two placeholders near the top:
   - `YOUR-PROJECT-REF` with your project reference (`https://YOUR-PROJECT-REF.supabase.co` becomes `https://abcdefghijklmnop.supabase.co`),
   - `YOUR-CRON-SECRET` with the same `CRON_SECRET` as in step 7.
3. Click **Run**. It turns on the `pg_cron` and `pg_net` extensions, stores the two values encrypted in **Supabase Vault**, and schedules:

   | Job | When | What |
   | --- | --- | --- |
   | `groupy-push` | every minute | sends due reminders by web push |
   | `groupy-ics-sync` | at :07 and :37 every hour | refreshes each connected calendar not synced in the last 25 minutes, one request per calendar |
   | `groupy-purge` | daily 03:17 UTC | deletes sent reminders after 14 days, missed ones after 2 days, and week-old job logs |

4. Check: **Integrations → Cron** (or **Database → Cron Jobs**) shows the three jobs; after a minute, `groupy-push` has successful runs. To see what the functions answered:

   ```sql
   select created, status_code, left(content::text, 200) from net._http_response order by created desc limit 10;
   ```

   `200 {"sent":0}` is normal when nothing is due. `403` means the cron secret in Vault and the function secret differ: fix it and run `cron.sql` again (with placeholders left in, a re-run keeps the stored values; with new values it replaces them).

Never commit the real secret into `cron.sql`: anyone who can read the repository could then trigger your jobs.

## 9. Check live updates

`schema.sql` already added the shared tables to Supabase Realtime. Check **Database → Publications → supabase_realtime**: `groups`, `group_members`, `events`, `lists`, `list_items`, `goals` and `milestones` are switched on.

Test: sign in as two members of the same group in two browsers (one in a private window). Add an event in one; the other shows it within a couple of seconds. Row Level Security applies to live updates too: nobody receives another group's changes.

## 10. Smoke test

1. Create a group, open it, copy the invite link, and open it in a private window with a second account: **Join**.
2. As the second person, set your share mode to **Busy only** and import an `.ics` file in **Settings → Connected calendars**. The first person's calendar shows striped "Busy" blocks with the second person's name.
3. **Settings → Connected calendars → Add by link**: paste a secret iCal address (Google Calendar: Settings → your calendar → *Secret address in iCal format*). It appears with "last synced".
4. **Settings → Calendar feed**: copy the link and add it in Google Calendar (*Other calendars → + → From URL*). Group events you take part in appear (Google refreshes feeds every few hours).
5. **Settings → Notifications**: turn on push for this device, then **Send a test**. It arrives within a minute.

## Free plan: limits and what to expect

Numbers as published on [supabase.com/pricing](https://supabase.com/pricing) at the time of writing; check there for changes.

| Free plan allowance | Groupy's typical use |
| --- | --- |
| 2 free projects per account | Groupy needs one |
| 500 MB database | A busy group of 6 uses a few MB; Groupy's row limits stop any one account from filling it |
| 50,000 monthly active users | far more than you need |
| 5 GB data transfer (egress) a month | each app load downloads your groups' rows; fine for dozens of people |
| 500,000 Edge Function calls a month | about 45,000 for reminders (1 a minute) + 1,440 per connected calendar + calendar-app feed refreshes |
| Realtime: 200 connections at once, 2 million messages a month | one connection per open app |
| Edge Functions: 150 s per call, 2 s of CPU | why calendar sync makes one call per calendar |
| No automatic backups | use **Settings → Download my data** now and then, or `npx supabase db dump -f backup.sql` |

**The 7-day pause.** Supabase pauses free projects after about a week with little activity. While paused, the site can't load (people see the offline copy on devices that loaded it before), reminders stop, and calendars don't refresh. Nothing is lost: open the project in the dashboard and click **Restore project** (it takes a few minutes; a paused project can be restored for 90 days). Background jobs may not count as activity, so if your group can go a week without opening Groupy, check the dashboard when someone reports it not loading. Reminders that are more than 6 hours late when the project comes back are dropped instead of arriving all at once.

**Email.** The built-in sender is for testing: about 2 emails an hour, only to your Supabase organization's members. Turn **Confirm email** off, or add free SMTP (step 3), before inviting others.

## Updating Groupy

After pulling a new version: run `supabase/schema.sql` again (step 2), redeploy the three functions (step 6), and redeploy the site. `cron.sql` only needs re-running if it changed.

## Troubleshooting

| You see | Cause and fix |
| --- | --- |
| "This site's database isn't set up for this version of Groupy" | `schema.sql` hasn't been run, or is older than the site: run it again (step 2). |
| "New sign-ups are closed." | **Allow new users to sign up** is off (step 3). |
| "This site can't send email to that address yet" | Built-in email only reaches your Supabase team: add SMTP (step 3) or turn **Confirm email** off. |
| "Calendar sync isn't set up on this site yet" | `ics-sync` isn't deployed (step 6). |
| A connected calendar shows an error | The message says what the calendar's server answered. "HTTP 404/403": the secret address was reset in Google/Outlook/iCloud; copy it again and add it again. |
| Reminders never arrive | Check `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is set on the site and matches `VAPID_PUBLIC_KEY`; check the `groupy-push` job runs (step 8) and **Edge Functions → push → Logs**. On iPhone, web push needs the site added to the Home Screen (iOS 16.4+); the iOS app uses phone notifications instead. |
| "Someone changed this a moment ago" | Another member (or your other device) saved first. The latest version is loaded; make your change again. |
| Sign-in links open `localhost` | Set **Site URL** and **Redirect URLs** (step 3) and `NEXT_PUBLIC_SITE_URL` (step 4). |

## Checking the database code yourself

The schema has an automated test suite that runs on a throwaway local PostgreSQL, not on your project:

```bash
sudo apt-get install -y postgresql      # Ubuntu/Debian; any PostgreSQL 15+ works (PGBIN=/path/to/bin)
bash supabase/test/run.sh
```

It runs `schema.sql` twice (it must be safe to re-run), then acts as several accounts to check the rules above: groups fill at 6, outsiders see nothing, busy times follow share modes, stale edits are refused, owner-only actions, leaving and deleting, limits, the reminder queue and account deletion; then checks `cron.sql`'s jobs against stand-ins for `pg_cron`, `pg_net` and Vault. With a [PostgREST](https://github.com/PostgREST/postgrest/releases) v12 binary (`POSTGREST=/path/to/postgrest bash supabase/test/run.sh`) it also runs the app's own `lib/repo/supabase.ts` against it end to end. The Edge Functions' helpers have unit tests: `node --test supabase/functions/*/*.test.ts`.
