# Groupy: product and build spec

Groupy is a shared calendar for **groups of 2 to 6 people**: couples, flatmates, families, friend groups. One person can be in **many groups**. It has every feature of the couples app Cupla (as listed on its public App Store page), generalised from 2 people to up to 6, in a **dark AMOLED** theme. It is an original product: no Cupla code, name, branding, artwork or text.

Delivered as one codebase: a static website (installable as a PWA) plus Android and iOS apps (Capacitor wrappers of the same site).

## 1. Feature map (Cupla to Groupy)

| Cupla (public listing) | Groupy |
| --- | --- |
| Merges your calendars (Apple, Google, Outlook) with your partner's | **Connected calendars**: paste a calendar's secret iCal address (Google, Outlook, iCloud); the server refreshes it every 30 min and on "Sync now". Or import an .ics file once (works in demo mode too). Each member's calendars show to each of their groups as set by that member. |
| Shared events and dates you both see | **Group events**: every member sees and can edit them. Pick who takes part (attendees), default everyone. |
| Shared events also appear in your normal calendar | **Calendar feed**: a private iCal link per account to subscribe to in Google/Apple/Outlook (all group events you take part in, your "Just me" events, group milestones). Plus "Add to my calendar" (.ics) on any event (web). |
| Add dates or tasks to your partner's schedule | Attendee picker on events; assign list items to a member. |
| Choose whether to share details or only busy/free | **Share mode per group**: Details, Busy only, or Hidden. Applies to your connected calendars and your "Just me" events. Group events are always visible in their group. |
| Shared to-do lists, grocery list | **Lists** per group: To-do, Grocery (with quantities), Other. Assign, due date, tick off (shows who did it), clear done. |
| Date-night goals | **Hangout goals** per group: "Date night 4 a month", "Game night 1 a week". Events of kind *Plan* linked to a goal count toward it. Progress ring and "Plan one" shortcut. |
| Birthday and anniversary reminders | **Milestones** per group: birthdays (linked to a member), anniversaries, other yearly dates; countdowns; reminders N days before. |
| Cupla AI turns plans into schedules | **Find a time**: picks slots when the chosen members are all free (or all but N), from everyone's busy blocks, group events and your own calendar. **Quick add**: type "Dinner Fri 7pm at Toit with Asha" and Groupy fills the event. Deterministic, free, works offline. No paid AI API. |
| Home-screen widget | Not in v1 (needs native widget code per platform). The PWA and apps open straight to Home. |
| 2 people | **2 to 6 people per group, any number of groups (up to 20)**, invite links, and **managed members** (a child, a grandparent: someone without an account whose plans the group keeps; Cupla reviewers asked for this). |
| Reminders | Event reminders, milestone reminders, items due, weekly digest (Sunday 7 pm). Web: push notifications (hosted). Android/iOS apps: notifications scheduled on the phone (also in demo mode). |

## 2. Rules every screen follows

- **Dark AMOLED only**: background `#000`. Use the theme tokens in `app/globals.css` (`bg-paper`, `bg-card`, `bg-raised`, `border-line`, `text-ink`, `text-muted`, `text-accent`, `bg-accent text-on-accent`, `text-danger`, `text-ok`, `text-warn`). Never hard-code light colours. No light mode.
- **Colour is never the only cue**: members show as coloured initials (`components/Avatars.tsx`) with names on tap/hover; busy blocks are striped and labelled.
- Mobile first (360 px wide) and comfortable on desktop. Touch targets at least 44 px. Safe-area insets respected (`env(safe-area-inset-*)`).
- Accessible: real buttons and labels, `aria-pressed` on toggles, sheets via `components/Sheet.tsx` (focus handling built in), headings in order, visible focus ring.
- Every write goes through `useStore().run(fn, "Saved")` so errors become toasts and data reloads.
- Text limits in the UI match the database limits in `lib/types.ts` comments (use `maxLength`).
- Times show in the user's `settings.time_format` with `lib/dates.ts` helpers. Weeks start on `settings.week_starts`.
- Static export: no API routes, no server actions, no dynamic route segments. Use query strings (`/group/?id=…`) read with `useSearchParams()` inside a `<Suspense>` boundary. Links end with `/` (`trailingSlash: true`).
- Import with explicit `.ts`/`.tsx` extensions inside `lib/` (Node runs the tests directly); components may use the `@/` alias.
- No new npm dependencies without the lead's approval. Icons from `lucide-react`.

## 3. Screens

Navigation: phone bottom tab bar (Home, Calendar, Lists, Together, Groups) with Settings from the avatar in the top bar; desktop (md and up) left sidebar with the same items plus Settings. A small "Demo" pill shows in demo mode.

### Home `/`
Greeting and date; `GroupSwitcher`; `QuickAdd`; "Next up" card (next event I take part in, with countdown); Today's agenda (my events + group events in scope, connected calendars); next 7 days (compact); upcoming milestones (next 3, countdown); goals progress (rings) for groups in scope; list items assigned to me that are due within 7 days or overdue. No groups yet: welcome card with "Create a group" and "Join with a link".

### Calendar `/calendar/?date=YYYY-MM-DD&view=month|week|day|agenda`
Header: month/week title, previous / today / next, view switcher (default month on phone, week on desktop). `GroupSwitcher`. Layer toggles: Busy times, My calendars, Milestones. When the scope is one group: member filter chips (show only events those members attend, and only their busy blocks). Month: 6-week grid, each day shows up to 3 coloured bars plus "+N", tap a day to open the day view. Week/day: hour grid (all-day row on top), overlapping items side by side (`agenda.layoutDay`), current-time line, tap an empty slot to start a new event there. Agenda: next 60 days grouped by day. Busy blocks are striped in the member's colour with their name and the title or "Busy". Tapping an event opens `EventSheet`; tapping a busy block, connected-calendar item or milestone opens a small info sheet. Floating "+" button.

### Event sheet (global, `components/EventSheet.tsx`, opened via `store.setEditor`)
View: title, time range, repeat label, group (or "Just me"), attendees, kind Plan and its goal, location (opens maps), notes (links clickable), reminders. Actions: Edit, Add to my calendar (.ics download; hidden in the native apps), Skip this date (repeating events, from the tapped instance), Delete (repeating: "Delete every date"). Edit/new form: title; group (my groups + "Just me"); all-day toggle; start and end (date or date-time); repeat (none, daily, weekly, every 2 weeks, monthly, yearly) and until; attendees (chips of the group's members, "Everyone" = empty list); kind Event or Plan, and for Plan the goal (goals of that group); location; notes; reminders (multi-select from `REMINDER_CHOICES`, max 5; new events start with `settings.default_reminders`). Validation: title required, end after start (all-day: end day on or after start day), limits. Changing group clears attendees and goal.

### Groups `/groups/` and `/groups/?join=TOKEN`
Cards for my groups (emoji, name, `AvatarStack`, "4 of 6"). "New group" sheet: name, emoji (a small picker of 24 emojis), colour, my name in this group (defaults to my profile name), up to 5 managed members by name. "Join with a link": paste a link or token. Opening `?join=TOKEN` shows the invite (group name, emoji, "3 of 6 people") with my display name, then **Join**. Full group or link off: says so, no button. Already in it: "You're already in this group" + Open. Signed out (hosted): the token is kept in `sessionStorage` (`groupy.join`) through sign-in/sign-up and the invite reopens afterwards.

### Group `/group/?id=GROUP_ID`
Header with emoji, name, colour. Members: avatar, name, "You", "Owner", "No account" for managed, and their share mode ("Shares details" / "Busy only" / "Hidden"). **Me in this group**: display name, colour (only free colours), share mode (radio with a one-line explanation each). **Invite** (owner): the link (`siteUrl()` + `/groups/?join=TOKEN`) with Copy and Share, "x of 6", Invite link on/off, "New link" (old one stops working); when full: "This group is full (6 of 6)". **Managed members** (owner): add by name, rename. Owner actions on another member: Make owner, Remove (confirm). **Group settings** (owner): name, emoji, colour. Shortcuts: Lists and Together for this group (sets scope, navigates). **Leave group** (owner must make someone else owner first unless they are the only person with an account, then leaving deletes the group: say so). **Delete group** (owner; confirm by typing the group name).

### Lists `/lists/` and `/lists/?id=LIST_ID`
Index (respects scope): cards per list with emoji, name, group, kind, "5 open". New list sheet: group, name, emoji, kind. Detail: add-item field (grocery: also quantity), items with checkbox, assignee avatar, due chip (overdue in danger colour); tap an item to edit (text, qty, assignee, due date, delete). Done items collapse under "Done (n)" with "Clear done". List menu: rename, change emoji, delete (confirm).

### Together `/together/?tab=goals|milestones|find`
- **Goals**: per goal: ring, "2 of 4 planned · 1 done", period label, group; "Plan one" opens a new Plan event for that group and goal; new/edit sheet (group, title, emoji, target 1-31, per week/month, active).
- **Milestones**: sorted by next date; countdown ("in 12 days"), label from `milestones.milestoneLabel`; new/edit sheet (group, kind, title, member for birthdays, date, "I know the year", reminders days before: chips 0, 1, 3, 7, 14, 30; max 4).
- **Find a time**: group (from scope or a picker), members (chips; default every member with an account; managed members optional), duration (30 min, 1 h, 1.5 h, 2 h, 3 h, all evening = 4 h), range (next 7, 14, 30 days), daily window (defaults from settings), "Everyone" or "All but one". Busy for each member = their busy blocks (`useBusy`) + group events they attend in any of my groups that I can see; for me: my events, my connected calendars. Results grouped by day: "Sat 21 Dec · 4–6 pm · Everyone free" or "5 of 6 free · Dev busy". Tapping a result opens a new Plan event draft (group, start, end, attendees = free members).

### Settings `/settings/`
Profile (name, emoji). Preferences (week starts, time format, default reminders, Find-a-time window, weekly digest). Notifications: web (hosted): turn on push for this device, send a test; native app: turn on phone notifications. Connected calendars: list (colour, name, kind, last synced, error, on/off, Sync now, remove); "Add by link" (hosted; help text for getting the secret iCal address in Google Calendar, Outlook and iCloud); "Import .ics file" (both modes). Calendar feed (hosted): link, copy, reset, how to subscribe. Data: download my data (JSON); demo: reset demo data. Account (hosted): email, change password, sign out. About: version, mode (Demo / Connected), privacy note.

### Sign in (hosted only, `components/LoginScreen.tsx`)
Sign in / Create account (email, password, display name) / Forgot password; "Set a new password" after a reset link. Closed sign-ups show "New sign-ups are closed." Errors in plain words.

## 4. Data

Types: `lib/types.ts` (the contract). Data access: `lib/repo/types.ts` `Repo` interface, two implementations:
- `LocalRepo` (demo): localStorage key `groupy.demo.v1`, seeded by `lib/repo/seed.ts` relative to today so the demo always looks alive. Signed in as the sample user. Simulates other members (their busy blocks come from seed rows). Invite links say they need the hosted version; joining a demo group's token works for the demo's built-in tokens.
- `SupabaseRepo` (hosted): Postgres + Row Level Security + RPCs, see section 6.

Demo seed: me = **Riya** (`demo-user`). Groups: **Us** 💜 (Riya, Kabir; goal "Date night" 4/month, weekly Friday date-night Plan, anniversary milestone, grocery list), **Flat 4B** 🏠 (Riya, Asha, Meera, Dev; rent due monthly on the 1st (all-day), weekly cleaning, house dinner, Chores to-do list with assignments, Groceries list, Asha's birthday), **Trek Crew** 🏔️ (6 people, full: Riya, Zoya, Neel, Arjun, Ira, Sam; a multi-day trek, a planning call, Packing list, goal "Trek" 1/month). "Just me": gym Mon/Wed/Fri 7 am, a dentist appointment. One imported calendar "Work" with a few weekday meetings. Other members get deterministic busy blocks (work hours, classes) with mixed share modes, so Find a time has realistic results.

Busy blocks: `lib/repo/busy.ts` `expandBusy(rows, from, to)`; both repos produce `BusyRow`s (connected-calendar occurrences and "Just me" definitions of other members, filtered by share mode, titles null for Busy only) and expand them.

## 5. Logic modules (pure, unit-tested; signatures are fixed in the files)

`lib/dates.ts` (done), `lib/people.ts` (done), `lib/recur.ts`, `lib/agenda.ts`, `lib/freetime.ts`, `lib/quickadd.ts`, `lib/goals.ts`, `lib/milestones.ts`, `lib/reminders.ts`, `supabase/functions/_shared/ics.ts` (re-exported by `lib/ics.ts`). Tests: `lib/*.test.ts`, run by `npm test` with `TZ=Asia/Kolkata`, plus DST cases in `lib/dst.test.ts` run with `TZ=America/New_York`.

## 6. Hosted security model (Supabase)

- **RLS on every table.** Helper `is_member(group_id)` (security definer, `auth.uid()`), never callable to probe other users.
- `profiles`: own row only. Other people's names come from `group_members.display_name`.
- `groups`, `group_members`: members read; **no direct writes**. All changes through security-definer RPCs that check the caller and repeat the UI's rules: `create_group`, `update_group`, `reset_invite`, `set_invite_enabled`, `invite_info` (returns only name, emoji, count, can_join, already_member), `join_group` (locks the group row; refuses at 6 members; unique name and colour), `add_managed_member` (owner; counts toward 6), `update_member` (self: name, colour, share mode; owner: managed members' name/colour, hand over ownership), `remove_member` (owner; removes them from attendees, unassigns their items), `leave_group`, `delete_group` (owner).
- `events`: read/write if `group_id is null and created_by = auth.uid()` or `is_member(group_id)`. A trigger checks attendees are members of that group, goal belongs to the same group, "Just me" has no attendees or goal, formats and limits; `created_by` is set by the database, not trusted from the client.
- `lists`, `list_items`, `goals`, `milestones`: members read/write; triggers check item.group_id matches its list, assignee/done_by/member_id are members of that group.
- `calendar_sources`, `external_events`, `push_subscriptions`, `notifications`, `calendar_feeds`: owner only.
- `group_busy_rows(p_groups uuid[], p_from timestamptz, p_to timestamptz)`: security definer; for each requested group the caller is in, returns `BusyRow`s of the **other** joined members with share_mode details/busy (titles nulled for busy), from enabled connected calendars and "Just me" events.
- **Optimistic concurrency**: `updated_at` set by trigger; client updates are conditional on the `updated_at` it loaded (`ConflictError` otherwise). Deletes always win.
- **Limits**: 20 groups per account, 6 members per group, 5000 events per group, 2000 "Just me" events per account, 50 lists and 20 goals and 100 milestones per group, 500 items per list, 10 calendar sources and 5000 external events per account, text length checks on every column.
- **Edge Functions**: `push` (pg_cron every minute, cron secret; sends due notifications by Web Push/VAPID; button actions by unguessable id), `feed` (GET `?token=`; the account's iCal feed), `ics-sync` (signed-in user: sync my sources now; cron secret: all sources due; HTTPS only, no IP literals or private hosts, 10 s timeout, 2 MB cap, replaces that source's occurrences for -30..+180 days, records last_error).
- **Realtime**: `groups`, `group_members`, `events`, `lists`, `list_items`, `goals`, `milestones` in the `supabase_realtime` publication; RLS applies; the app reloads on change.
- **Browser headers** (`vercel.json`, `public/_headers`): CSP limiting scripts to self, network to self + `*.supabase.co` (+ `wss://*.supabase.co` for realtime), no framing, nosniff, referrer and permissions policies.

## 7. Native apps

Capacitor 8 (`capacitor.config.ts`, appId `app.groupy.calendar`) bundles `out/`. Built in GitHub Actions (`.github/workflows/release.yml`): Android debug-signed APK (or release-signed when keystore secrets exist); iOS unsigned IPA (sideload with AltStore/Sideloadly, or sign with a paid Apple account). Built with Supabase settings when the repository secrets `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` exist, otherwise demo mode. Reminders use `@capacitor/local-notifications`. Android back button closes the open sheet, else goes back. Invite links use `NEXT_PUBLIC_SITE_URL`.

## 8. File ownership during the build

| Area | Files |
| --- | --- |
| Lead (contracts) | `lib/types.ts`, `lib/repo/types.ts`, `lib/repo/index.ts`, `lib/repo/busy.ts`, `lib/store.tsx`, `lib/dates.ts`, `lib/people.ts`, `components/ui.tsx`, `components/Sheet.tsx`, `components/Avatars.tsx`, `components/GroupSwitcher.tsx`, `app/layout.tsx`, `app/globals.css`, configs, `SPEC.md` |
| Logic | `lib/recur.ts`, `lib/agenda.ts`, `lib/freetime.ts`, `lib/quickadd.ts`, `lib/goals.ts`, `lib/milestones.ts`, `lib/reminders.ts`, `supabase/functions/_shared/ics.ts`, `lib/*.test.ts` |
| Demo repo | `lib/repo/local.ts`, `lib/repo/seed.ts` |
| Supabase | `supabase/schema.sql`, `supabase/cron.sql`, `supabase/functions/{push,feed,ics-sync}/`, `lib/repo/supabase.ts`, `docs/SUPABASE.md` |
| Shell | `components/AppShell.tsx`, `components/LoginScreen.tsx`, `components/QuickAdd.tsx`, `app/page.tsx`, `app/settings/page.tsx`, `lib/native.ts`, `lib/push.ts`, `public/sw.js`, `app/manifest.ts` |
| Calendar | `app/calendar/page.tsx`, `components/calendar/*`, `components/EventSheet.tsx` |
| Groups | `app/groups/page.tsx`, `app/group/page.tsx`, `components/groups/*` |
| Lists and Together | `app/lists/page.tsx`, `components/lists/*`, `app/together/page.tsx`, `components/together/*` |
| Native, CI, docs | `.github/`, `scripts/`, `assets/`, `public/icon*`, `public/apple-touch-icon.png`, `vercel.json`, `public/_headers`, `netlify.toml`, `README.md`, `docs/HOSTING.md`, `docs/RELEASE.md` |

## 9. Out of scope (v1)

Home-screen widgets; reading the phone's own calendars directly (use the secret iCal link); Google/Microsoft OAuth calendar write-back; deep links that open the native app from an invite link; activity notifications to other members when someone adds an event; chat; photo attachments; paid AI features; App Store / Play Store listing (needs paid developer accounts).
