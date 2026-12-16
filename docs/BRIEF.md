# Groupy: the full brief

Product, market, business model, technology, free hosting stack, release, legal and the to-do list, in one place. Written as an advisor's memo, so it is direct about risks.

---

## 0. Status

**Built and verified (16 Dec 2026), release v0.1.0.**

| What | Result |
| --- | --- |
| Web app (Next.js static export, PWA) | Production build passes; 9 screens; no console errors on phone or desktop |
| Logic (recurrence, agenda, find-a-time, quick add, goals, milestones, iCal, reminders) | **145 unit tests pass** (137 in India time + 8 daylight-saving cases in New York time) |
| Supabase backend (schema, Row Level Security, 12 server functions, 3 Edge Functions) | **19 SQL test sections pass on real PostgreSQL 16**, run twice for idempotency; the real data layer passes **9/9** against PostgREST; **13/13** Edge Function tests |
| Click-through in a real browser (demo mode) | **11/11 flows pass**: quick add, edit, skip a repeat, delete, multi-day all-day events, groups up to 6 (7th refused), invite link join, lists, goals, milestones, Find a time, settings, .ics import, keyboard and headings |
| Code review | 11 findings, none high severity; 10 fixed (stale edit sheets, invite lost after email confirmation, live deletes not shown to others, reminders lost when an event moves, iOS 15.0-15.3 ids, and smaller ones) |
| Android APK | Builds (debug-signed, 5.6 MB, Android 7.0+, targets Android 16) locally and in GitHub Actions |
| iOS IPA | Built in GitHub Actions on macOS (unsigned; see flag 3) |

**Known limitations in v0.1.0**
- Built in **demo mode** (no Supabase secrets yet): sample groups, data on the phone only. Connected apps need runbook steps 2-8, then a new tag.
- **Signing**: v0.1.0 and v0.1.1 APKs are debug-signed. From v0.1.2, APKs are signed with Groupy's permanent release key (created 16 Dec 2026, valid to 2054), so later versions install over earlier ones. Anyone on v0.1.0 or v0.1.1 uninstalls it once. Keep the key backup safe: losing it means no more in-place updates.
- Live updates (Supabase Realtime) are coded to the documented API but were not tested against a live project.
- In week and day views, busy lanes name people in the legend above the grid and on tap, not inside the 5-9 px lane.
- The calendar feed writes repeating events in UTC on the server: correct for India, but an hour off after daylight-saving changes in DST countries.


---

## 1. Flags (read these first)

| # | Severity | Flag | What to do |
| --- | --- | --- | --- |
| 1 | Red | **REA was never run on Cupla.** The environment change needed to download Cupla's APK was not approved, so no reverse engineering happened. Groupy was built from Cupla's **public App Store and help-centre feature lists only**. That is also the legally cleaner route: features and ideas are not protected; code, artwork and text are. | Nothing, unless you specifically want a technical teardown. If you do, do it only on a build you are allowed to inspect and keep it to understanding behaviour. |
| 2 | Red | **Your differentiator is not unique.** "Groups up to 6, many groups" is TimeTree's core model (67M+ users claimed, free). Groupy wins only if it combines Cupla's *relationship features* (goals, milestones, busy/free privacy, find-a-time) with small private circles better than TimeTree does. | Pick one wedge: e.g. flatmates + students in India, or couples + close family. Do not position as "Cupla for groups" in public. |
| 3 | Red | **iOS has no free, permanent install path.** The release pipeline makes an *unsigned* IPA. It installs only by sideloading (AltStore/Sideloadly with a free Apple ID, re-signed every 7 days, max 3 apps) or by signing with a paid Apple Developer account ($99/year). | For iPhone users, ship the **PWA** (Safari > Share > Add to Home Screen; push works on iOS 16.4+). Treat the IPA as a developer artefact. |
| 4 | Amber | **The repository `Maaariyo/calENDER` is public.** Good for distribution (anyone can download releases) and cost (unlimited free Actions minutes, macOS included). The flip side: all code, the database schema and docs are visible to anyone. Never commit keys; the app only ever ships the Supabase *publishable* key, which is designed to be public and is protected by Row Level Security. | Keep secrets in GitHub repository secrets and Supabase secrets only. If you'd rather keep the code private, switch visibility, but then release downloads need repo access and Actions minutes are capped (2,000/month, macOS counts 10x). |
| 5 | Amber | **Supabase free projects pause after 7 days without activity.** A paused project means sign-in and sync fail until you press Restore in the dashboard. | Use the app weekly, or accept manual restores; upgrade to Pro ($25/month) when you have real users. |
| 6 | Amber | **Apps built without Supabase secrets run in demo mode** (data only on that phone, sample groups). | Add the repository secrets listed in section 7 before cutting the release you share. |
| 7 | Amber | **"Groupy" is not trademark-cleared.** A web search found no major app with this name, but that is not a trademark search. | Search IP India (classes 9 and 42) before any commercial launch or store listing. |
| 8 | Amber | **India DPDP Act 2023 / DPDP Rules 2025**: core duties (notice, consent, security, breach reporting, erasure) apply from about **13 May 2027**. Calendars are personal data, including data about managed members (children). | Publish a privacy policy and in-app account deletion before public launch; keep data in the Mumbai region. |
| 9 | Amber | **Hosting fine print**: Vercel Hobby is non-commercial only. Cloudflare Pages allows commercial use with unlimited bandwidth on the free plan, so it is the recommended host. | Use Cloudflare Pages (steps in docs/HOSTING.md). |
| 10 | Info | **No paid AI.** Cupla's "AI" scheduling is replaced by deterministic Find-a-time and Quick-add, which are free, private and work offline. | Add an LLM later only if users ask; it creates a running cost. |
| 11 | Info | **Not in v1**: home-screen widgets, reading the phone's calendar directly (use the secret iCal link instead), deep links that open the app from invites, activity notifications to other members, chat. | Roadmap in section 10. |

---

## 2. Product brief

**One line.** Groupy is one calendar for your people: couples, flatmates, families and friend groups of up to 6, with as many groups as you like.

**Problem.** Small circles coordinate across WhatsApp, Google Calendar and memory. Each person's calendar is private, so "when are we all free?" takes a 30-message thread. Shared to-dos and birthdays live in yet another app. Couples apps (Cupla, Between) cap the circle at 2; family hubs (Cozi, FamilyWall) assume one household; TimeTree does groups but feels utilitarian and has no goals, privacy controls or find-a-time.

**Who it's for (pick one wedge to launch with).**
1. **Flatmates and hostel groups (India, 18-30):** rent, cleaning rota, groceries, house dinners, who is home this weekend.
2. **Couples who also run a second circle** (close family, best friends): one app for "us" and "family".
3. **Small friend groups that travel or meet weekly:** trips, packing lists, "game night every Thursday".

**What it does (feature map against Cupla's public listing).**

| Cupla | Groupy |
| --- | --- |
| Merged calendars (Apple, Google, Outlook) | Connected calendars via each provider's secret iCal address, refreshed every 30 min; one-off .ics import |
| Shared events you both see | Group events every member sees and edits; choose who takes part |
| Events appear in your normal calendar | Private calendar-feed link to subscribe to in Google/Apple/Outlook; "Add to my calendar" per event |
| Add plans to your partner's schedule | Attendee picker; assign list items |
| Share details or busy/free only | Per-group share mode: Details, Busy only, Hidden |
| Shared to-do and grocery lists | To-do, Grocery (with quantities), Other lists per group |
| Date-night goals | Hangout goals per group (N per week or month) with progress rings |
| Birthday and anniversary reminders | Milestones with countdowns and reminders |
| Cupla AI scheduling | Find a time (everyone free, or all but one) + natural-language Quick add |
| 2 people | 2 to 6 per group, up to 20 groups, invite links, managed members (kids or grandparents without an account) |
| Free plan: 30 days ahead | No time limit in Groupy |

**Design.** Dark AMOLED: pure black background (OLED pixels off, battery-friendly), near-black cards, one violet accent, 8 member colours tuned for contrast on black. Members always show as coloured initials so colour is never the only cue.

---

## 3. Market brief

**Cupla (the benchmark).** Cupla Limited, Auckland, New Zealand; co-founders Erika Palmer (CEO) and Will Palmer. Seed funding reported at USD 210-250K (aggregator data, unverified). Claims 500K+ couples, 4.7-4.8 rating. Freemium: the free plan plans only 30 days ahead; Premium unlocks unlimited range and higher Cupla AI limits; one subscription covers both partners; 14-day trial on the annual plan only. Prices vary by region (third-party reports range from USD 1.99 to 4.99 a month; confirm in the store).

**Competitors.**

| App | Model | Strength | Weakness Groupy attacks |
| --- | --- | --- | --- |
| TimeTree | Free, ads; premium tier | Multiple group calendars, 67M+ users (company claim), comments | Utilitarian; no busy/free privacy, goals, find-a-time |
| Cozi | Free; Gold USD 39/year per family | Household lists, meals | One household, US-centric, ads |
| FamilyWall | Premium about USD 4.99/month | Family hub with chat, photos | Heavy, family-only |
| Howbout | Free; Howbout+ about USD 3.99/month | Friend availability | Not a shared calendar the group maintains |
| Google / Apple shared calendars | Free, preinstalled | Default, reliable | No lists, goals, roles or privacy modes; awkward invites |
| Cupla | Freemium | Couples focus, polish, AI | Capped at 2 people |

**The honest read.** The category is crowded and the default (Google Calendar) is free and good enough for many. Groupy's only defensible angle is **small private circles + privacy-first availability + rituals (goals, milestones)**, executed better than TimeTree for a specific community. Distribution beats features here: each group brings up to 5 new users, so growth depends on how easy the invite is and whether the second member stays.

---

## 4. Business model and metrics

**Recommended:** freemium with **group-level** pricing (one payment covers the whole group, as Cupla covers both partners).

| Tier | Price hypothesis (India) | What's in it |
| --- | --- | --- |
| Free | ₹0 | Everything in v1, up to 3 groups, 2 connected calendars |
| Groupy Plus (per group) | ₹79-99/month or ₹699/year | Unlimited groups and calendars, custom themes, longer history, priority sync (every 10 min) |

Test willingness to pay before building billing; Play and App Store fees are 15% for the first USD 1M.

**Unit economics on the free stack.** Hosting cost is ₹0 until the Supabase free limits (500 MB database, 50K monthly active users, 5 GB egress; verify on supabase.com/pricing). Rough sizing: 1 active user ≈ 50-200 KB of rows, so 500 MB holds well over 2,500 active users; egress, not storage, is the first wall. Next step up: Supabase Pro USD 25/month.

**North-star and funnel.**
- Activation: a group where the **second member joins within 48 h**.
- Engagement: weekly active groups (at least 2 members opened in the week).
- Virality: invites sent per new group; joins per invite (k-factor = invites × join rate).
- Retention: week-4 group retention.
- Monetisation (later): % of groups with 4+ members on Plus.

---

## 5. Technology brief

```
            ┌──────────── one codebase (Next.js 16 static export) ────────────┐
 Web/PWA ── │ app/ screens · components/ · lib/ pure logic (dates, recur,     │ ── Android app (Capacitor 8, APK)
            │ agenda, find-a-time, quick-add, ics, reminders) · Repo layer    │ ── iOS app (Capacitor 8, IPA)
            └──────────────┬──────────────────────────────┬──────────────────┘
                     demo mode                       hosted mode
               LocalRepo (localStorage)         SupabaseRepo (supabase-js)
                                                       │
                       Supabase: Postgres + Row Level Security + RPCs + Realtime
                       Edge Functions: push (web push), feed (iCal), ics-sync
                       pg_cron: push every minute, calendar sync every 30 min
```

- **Why this stack:** it is your Home Base stack, so you already know how to run it; one codebase serves web, Android and iOS; static hosting is free everywhere; Supabase gives auth, database, realtime and functions on one free plan.
- **Security:** Row Level Security on every table; groups and members change only through server functions that check membership and the 6-person cap under a row lock; busy/free sharing enforced in the database (titles removed for "Busy only"); conditional updates stop two people overwriting each other; strict Content-Security-Policy.
- **Privacy by design:** each member decides per group whether others see details, busy blocks or nothing from their other calendars.
- **Offline:** the web app caches every screen; hosted mode shows the last loaded copy with an Offline banner; the native apps bundle everything.
- **Notifications:** web push from a Supabase Edge Function (hosted); on Android and iOS the app schedules reminders on the phone itself (works even in demo mode).

---

## 6. Free hosting and services

| Need | Use | Free allowance (Dec 2026, verify) | Gotcha |
| --- | --- | --- | --- |
| Website / PWA | **Cloudflare Pages** | Unlimited bandwidth, 500 builds/month, commercial use OK | Set the build command and the `out` folder |
| Alternative host | Netlify / Vercel Hobby | Netlify 100 GB/month; Vercel Hobby non-commercial only | Vercel Hobby not allowed for a business |
| Database, auth, realtime, functions | **Supabase Free** | 500 MB DB, 50K MAU, 5 GB egress, 2 projects | Pauses after 7 days idle |
| Auth emails | Supabase built-in → **Resend** (3,000/month) or **Brevo** (300/day) SMTP | | Built-in sender only reaches your team and allows about 2/hour |
| Push notifications | Web Push with your own VAPID keys | Free | iOS needs the PWA installed (16.4+) |
| Android/iOS builds | **GitHub Actions** | Unlimited on public repos; 2,000 min/month private (macOS 10x) | Make the repo public |
| App downloads | **GitHub Releases** | Free | Private repo = private downloads |
| Uptime | UptimeRobot | 50 monitors, 5-min checks | |
| Analytics | Cloudflare Web Analytics | Free, no cookies | |
| Errors | Sentry Developer | 5K errors/month | Needs a CSP allowance if added |
| Domain | `*.pages.dev` | Free | A custom `.in`/`.com` costs about ₹800-1,200/year |
| Google Play | | USD 25 one-time | Not free |
| Apple App Store | | USD 99/year | Not free |

Step-by-step instructions: `docs/HOSTING.md` (web), `docs/SUPABASE.md` (backend), `docs/RELEASE.md` (apps).

---

## 7. What you need to do, in order

Do these in order. Each step links to the detailed guide. Times are for a first-timer.

| # | Step | Where | Time | Cost |
| --- | --- | --- | --- | --- |
| 1 | Try the demo: install the APK from the latest Release, or run `npm install` then `npm run dev` | GitHub Releases / your laptop | 5 min | ₹0 |
| 2 | Create a Supabase project in **Mumbai (ap-south-1)**; run `supabase/schema.sql` in the SQL editor | `docs/SUPABASE.md` §1-2 | 10 min | ₹0 |
| 3 | Auth settings: email sign-in on, "Confirm email" off for a pilot, site URL set later | `docs/SUPABASE.md` §3 | 5 min | ₹0 |
| 4 | Make VAPID keys (`npx web-push generate-vapid-keys`); deploy the `push`, `feed` and `ics-sync` functions; set the function secrets | `docs/SUPABASE.md` §5-7 | 20 min | ₹0 |
| 5 | Run `supabase/cron.sql` after replacing its two placeholders (project URL, cron secret) | `docs/SUPABASE.md` §8 | 5 min | ₹0 |
| 6 | Host the site on **Cloudflare Pages**: connect `Maaariyo/calENDER`, build `npm run build`, output `out`, add the four `NEXT_PUBLIC_*` variables | `docs/HOSTING.md` §1a | 15 min | ₹0 |
| 7 | Put the live address into Supabase (Site URL, redirect URLs) and into the `NEXT_PUBLIC_SITE_URL` variable | `docs/HOSTING.md` §1a, `docs/SUPABASE.md` §3 | 5 min | ₹0 |
| 8 | Add the same four values as **GitHub repository secrets** so the Android/iOS builds are connected, not demo | `docs/RELEASE.md` §1a | 5 min | ₹0 |
| 9 | Create an Android release key (`keytool`), store it as 4 secrets, **back it up offline** | `docs/RELEASE.md` §1b | 10 min | ₹0 |
| 10 | Make sure GitHub Actions runs on the repo (Actions tab → enable workflows) | GitHub → Actions | 2 min | ₹0 |
| 11 | Tag a release: `git tag v0.2.0 && git push --tags` → APK + IPA appear on Releases | `docs/RELEASE.md` §2 | 15 min (build) | ₹0 |
| 12 | Set up custom SMTP (Resend or Brevo) before inviting people outside your Supabase team | `docs/HOSTING.md` §3 | 15 min | ₹0 |
| 13 | Add UptimeRobot (keeps an eye on the site) and Cloudflare Web Analytics | `docs/HOSTING.md` §6 | 10 min | ₹0 |
| 14 | Before going public: privacy policy page, in-app account deletion, trademark search for "Groupy" | Section 9 above | 1-2 days | ₹0-5,000 (search/filing) |
| 15 | Optional, paid: Google Play (USD 25 one-time) and Apple Developer (USD 99/year) store listings | `docs/RELEASE.md` §7 | 1-2 weeks incl. review | see left |

Total to a working, connected, free pilot: about **2 hours**.

---

## 8. Distribution

- **Web/PWA (everyone, free):** share the Cloudflare Pages link. Android Chrome: menu > Install app. iPhone Safari: Share > Add to Home Screen.
- **Android APK (free):** download from the GitHub Release, allow "Install unknown apps", install. Google is rolling out developer verification for apps installed on certified Android devices (phased from 2026); check the current status before you distribute widely outside the Play Store.
- **iOS IPA:** unsigned; sideload with AltStore or Sideloadly using a free Apple ID (re-sign every 7 days), or sign with a paid Apple Developer account. For most iPhone users the PWA is the better free option.
- **Stores (later, paid):** Google Play USD 25 one-time; Apple USD 99/year. Both need a privacy policy URL, screenshots and a support contact.

---

## 9. Legal and compliance

- **Building a feature-equivalent product is lawful**: features and ideas aren't protected by copyright. What is protected is Cupla's code, name, logo, artwork, UI text and trade dress. Groupy uses none of them. Don't market it as a "Cupla clone"; describe what it does.
- **Reverse engineering** (REA) is restricted by most app terms of service and by law in some places; it was not done here (flag 1).
- **Trademark:** clear "Groupy" in classes 9 and 42 before a commercial launch (flag 7).
- **DPDP (India):** be ready by May 2027: notice and consent at sign-up, purpose limitation, security safeguards, breach reporting, account and data deletion, a grievance contact. Managed members may be children, so collect only a name for them.
- **Store policies:** a privacy policy, account deletion in the app, and the data-safety form (Play) or privacy labels (Apple).

---

## 10. Roadmap

| Version | Scope |
| --- | --- |
| v1 (this build) | Everything in section 2 |
| v1.1 | Activity notifications ("Asha added Movie night"), comments on events, deep links from invites into the app, account deletion screen, privacy policy page |
| v1.2 | Android home-screen widget (Kotlin) and iOS widget (SwiftUI) via Capacitor plugins; Google Calendar OAuth two-way sync |
| v2 | Groupy Plus billing, themes, optional AI planner (bring-your-own-key), shared expenses (port Home Base's Split) |

---

## 11. Go-to-market (campus pilot, 6 weeks)

1. **Week 0-1:** seed 20 groups in your own batch (study groups, flatmates). Measure second-member join rate.
2. **Week 2-3:** fix the top 3 drop-offs in the invite flow; add the privacy-mode explainer to the invite screen.
3. **Week 4-6:** expand to 2 hostels or clubs; target 150 weekly active groups; interview 10 groups that churned.
4. **Decision gate:** continue only if week-4 group retention is above 35% and at least 50% of new groups get a second member within 48 h.

---

## 12. Sources

- Cupla App Store listing: https://apps.apple.com/us/app/cupla/id1557764033
- Cupla help, free vs paid: https://www.cupla.app/help/en/articles/15051405-what-is-the-difference-between-the-free-and-paid-version
- Cupla help, subscriptions: https://www.cupla.app/help/en/articles/15051409-how-does-my-subscription-work
- Cupla team: https://cupla.app/team/ ; NZ Business profile: https://nzbusiness.co.nz/money/growth/balancing-business-demands-with-relationship-reality
- Funding aggregators (unverified): https://www.vcbacked.co/company/cupla , https://startup-seeker.com/company/cupla~app
- Competitor round-ups: https://blog.mailfence.com/best-family-calendar-app/ , https://morgen.so/blog-posts/shared-calendar-app , https://capterra.com/p/246790/TimeTree/
- DPDP Rules 2025 timeline: https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months , https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/
- REA (Reverse Engineer Anything): https://github.com/morluto/rea
