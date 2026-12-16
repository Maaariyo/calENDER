# Groupy

![Groupy on a phone: Home, the week view with busy lanes and free-together time, Find a time, and a group](docs/screens/hero.png)

**Download:** Android APK and iPhone IPA on the [Releases page](https://github.com/Maaariyo/calENDER/releases/latest) (install steps in [`docs/RELEASE.md`](docs/RELEASE.md)).

**One calendar for your people.** Couples, flatmates, families and friend groups of **2 to 6 people**, in as many groups as you like (up to 20). See who's free, plan together, keep shared lists, never miss a birthday. Dark AMOLED design (true black, easy on OLED batteries).

One codebase gives you three apps:

- a **website** that installs to the home screen (PWA) and works offline,
- an **Android app** (APK),
- an **iPhone/iPad app** (IPA).

It runs in two modes:

| | Demo mode | Connected mode |
| --- | --- | --- |
| Needs | nothing | a free [Supabase](https://supabase.com) project |
| Data | stays in this browser or phone | synced between members' devices, live |
| Accounts and invites | a sample account with sample groups | real accounts, invite links |
| Good for | trying it, showing it | using it with your people |

## Screenshots

All taken from the demo build on a phone (390 × 844). Regenerate with `npm run build && node e2e/release-shots.mjs`.

| Home | Calendar (month) | Week: busy lanes | Event |
| --- | --- | --- | --- |
| <img src="docs/screens/home.png" alt="Home: next up, today's agenda, milestones and goals" width="200"> | <img src="docs/screens/calendar.png" alt="Calendar month view for one group" width="200"> | <img src="docs/screens/week.png" alt="Week view for a couple: the partner's busy time as a thin striped lane, and green 'free together' time" width="200"> | <img src="docs/screens/event.png" alt="An event opened in the event sheet" width="200"> |

| Find a time | Group | Lists | Together |
| --- | --- | --- | --- |
| <img src="docs/screens/find.png" alt="Find a time: the best time card and more times as chips" width="200"> | <img src="docs/screens/group.png" alt="A group with members, share modes and the invite link" width="200"> | <img src="docs/screens/lists.png" alt="A shared chores list with assignees and due dates" width="200"> | <img src="docs/screens/together.png" alt="Hangout goals with progress rings" width="200"> |

## What it does

The full spec is in [`SPEC.md`](SPEC.md); this is the short version.

| Feature | What you get | Spec |
| --- | --- | --- |
| **Groups of 2 to 6** | Up to 20 groups per person. Invite by link (turn it off or replace it any time). Owners, and **managed members**: a child or grandparent without an account whose plans the group keeps. | §1, §3 Groups |
| **Shared calendar** | Month, week, day and agenda views. Group events everyone sees and edits; pick who takes part. Repeats (daily to yearly), skip one date, reminders. "Just me" events for yourself. | §3 Calendar, Event sheet |
| **Connected calendars** | Add Google, Outlook or iCloud calendars by their secret iCal address; the server refreshes them every 30 minutes. Or import an `.ics` file once (works in demo mode too). | §1, §3 Settings |
| **Privacy per group** | You choose, group by group, whether others see your own calendars in **Details**, **Busy only** (striped blocks) or **Hidden**. | §1, §6 |
| **Calendar feed** | A private link to subscribe to in Google, Apple or Outlook Calendar, so group plans show up there. "Add to my calendar" on any event. | §1, §3 Settings |
| **Lists** | To-do, Grocery (with quantities) and other lists per group. Assign items, set due dates, tick off (shows who did it), clear done. | §3 Lists |
| **Hangout goals** | "Date night 4 a month", "Game night 1 a week". Plans count toward the goal; progress rings and a "Plan one" shortcut. | §3 Together |
| **Milestones** | Birthdays, anniversaries and other yearly dates, with countdowns and reminders days before. | §3 Together |
| **Find a time** | Picks slots when everyone (or all but one) is free, from busy times, group events and your calendar. | §3 Together |
| **Quick add** | Type "Dinner Fri 7pm at Toit with Asha" and the event fills itself in. Works offline; no paid AI. | §1, §3 Home |
| **Reminders** | Event and milestone reminders, items due, a Sunday-evening digest. Web push on the hosted site; phone notifications in the Android and iOS apps (also in demo mode). | §1, §6 |
| **Built for everyone** | Members always show as initials plus colour, never colour alone. Big touch targets, keyboard and screen-reader friendly, safe areas on notched phones. | §2 |

Out of scope for now (and why) is listed in [`SPEC.md` §9](SPEC.md).

## Try it (demo mode, 2 minutes)

Needs [Node.js](https://nodejs.org) 22 (22.18 or newer).

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. With no Supabase settings, Groupy runs in **demo mode**: you are "Riya", with three sample groups (a couple, a flat of four, a full trekking group of six), events, lists, goals and birthdays. Everything is saved in your browser only; **Settings → Your data → Reset demo data** starts over.

## Connect Supabase (free)

Follow [`docs/SUPABASE.md`](docs/SUPABASE.md) (about 30 minutes): create a free project, run `supabase/schema.sql`, deploy three small functions, and put two values in `.env.local` (template: [`.env.example`](.env.example)):

| Variable | What it is |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | your project's address, `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the project's **publishable** key (never a secret key) |
| `NEXT_PUBLIC_SITE_URL` | your hosted site's address, used in invite links from the apps |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | public key for web push reminders (optional) |

With both Supabase values set, the site shows a sign-in screen instead of the demo.

## Host it free

[`docs/HOSTING.md`](docs/HOSTING.md) compares the free options and walks you through them click by click. Short version: **Cloudflare Pages** for the website (free, unlimited bandwidth, commercial use allowed), **Supabase Free** for the backend, **GitHub Actions** for the app builds. The only things that cost money are optional: a custom domain and the app stores.

`npm run build` writes a plain static site to `out/`; any static host can serve it. The security headers (a strict Content-Security-Policy that only allows this site and `*.supabase.co`) are in [`public/_headers`](public/_headers) (Cloudflare Pages, Netlify) and [`vercel.json`](vercel.json) (Vercel). [`netlify.toml`](netlify.toml) is ready for Netlify.

## Android and iOS downloads

Ready-made apps are on the [**Releases** page](https://github.com/Maaariyo/calENDER/releases):

- **Android**: `Groupy-<version>.apk`. Download it on the phone, allow installs from your browser, install.
- **iPhone/iPad**: `Groupy-<version>-unsigned.ipa`. Install it with AltStore or Sideloadly and a free Apple ID (it needs re-signing every 7 days), or sign it with a paid Apple Developer account. Without a computer, use the website: Safari → Share → **Add to Home Screen**.

Each release says whether its apps are connected to Supabase or run in demo mode. To publish your own (a tag such as `v0.1.0` builds both apps in GitHub Actions and attaches them to a release), see [`docs/RELEASE.md`](docs/RELEASE.md).

## Development

```bash
npm test                         # logic tests (time zones, repeats, find-a-time, quick add, iCal...)
npm run lint                     # TypeScript check
node scripts/check-headers.mjs   # vercel.json and public/_headers must match
npm run build                    # static export to out/
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all of these plus `npm audit` on every push and pull request. Dependabot ([`.github/dependabot.yml`](.github/dependabot.yml)) proposes library and Actions updates weekly.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run icons` | Re-draws every icon and splash screen from [`assets/icon.svg`](assets/icon.svg) (needs Playwright; see the script's header). |
| `npm run native:android` / `npm run native:ios` | Builds the site and opens the native project in Android Studio / Xcode (Xcode needs a Mac). |
| `node e2e/screens.mjs` | After a build: screenshots every screen on phone and desktop and reports console errors (needs Playwright). |
| `bash supabase/test/run.sh` | Database rules tests on a throwaway local PostgreSQL ([`docs/SUPABASE.md`](docs/SUPABASE.md)). |

Project layout:

```
app/            screens (Next.js App Router, static export: no server code)
components/     UI kit, app shell, calendar, groups, lists, together, event sheet
lib/            pure logic (dates, repeats, agenda, find-a-time, quick add, goals, milestones, reminders, iCal) and its tests
lib/repo/       data layer: the Repo interface, LocalRepo (demo) and SupabaseRepo (connected)
supabase/       schema.sql (tables, Row Level Security, functions), cron.sql, Edge Functions push / feed / ics-sync, tests
public/         icons, service worker, security headers
assets/         icon master (icon.svg) and the native icon and splash sources it renders to
scripts/        icons.mjs (renders the icons), check-headers.mjs (header parity check)
e2e/            browser screenshot check
docs/           BRIEF.md (product, market, plan), SUPABASE.md, HOSTING.md, RELEASE.md, screens/
.github/        CI, app release builds, Dependabot
```

Stack: Next.js 16 (static export), React 19, Tailwind CSS 4, Supabase (Postgres, Auth, Row Level Security, Realtime, Edge Functions, pg_cron), Capacitor 8 for Android and iOS. Rules for AI coding sessions are in [`CLAUDE.md`](CLAUDE.md).

## Licence and credits

The code, the Groupy name and the Groupy mark ([`assets/icon.svg`](assets/icon.svg)) are the repository owner's. All rights reserved unless a `LICENSE` file in this repository says otherwise.

Groupy contains no third-party brand assets: no other app's code, name, logo, artwork or text. Open-source parts keep their own licences: the [Plus Jakarta Sans](https://fonts.google.com/specimen/Plus+Jakarta+Sans) typeface (SIL Open Font License, bundled into the build by Next.js), [Lucide](https://lucide.dev) icons (ISC), and the npm packages listed in `package.json`.
