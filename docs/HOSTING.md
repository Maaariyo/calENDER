# Hosting Groupy for free

This guide puts Groupy online for ₹0 a month and says plainly what each free plan allows, where it breaks, and what you would pay for later. It is written as advice for running a pilot with real people (classmates, flatmates, family), not just a demo.

> **About the numbers.** Free plans change often. Every figure below is **as of December 2026; verify it on the provider's pricing page** (linked in each section) before you rely on it. Where providers changed their plans recently, this guide says so.

---

## 0. The short answer

| Need | Use | Cost |
| --- | --- | --- |
| Website / installable web app | **Cloudflare Pages** | Free (unlimited bandwidth, commercial use allowed) |
| Accounts, database, live sync, reminders, calendar sync | **Supabase Free** | Free (pauses after 7 days without activity) |
| Sign-up and password-reset emails | **Brevo** (no domain needed) or **Resend** (needs your own domain) as SMTP | Free |
| Push reminders on the web | Web Push with your own VAPID keys | Free |
| Android and iOS app builds, downloads | **GitHub Actions** + **GitHub Releases** (public repository) | Free |
| Uptime alerts, visitor stats, error reports | UptimeRobot, Cloudflare Web Analytics, Sentry (optional) | Free |
| Address | `groupy.pages.dev` | Free |
| Your own domain (`groupy.in`) | any registrar | **~₹800-1,200 a year** (optional) |
| Google Play listing | Play Console | **US$25 once** (optional) |
| Apple App Store listing | Apple Developer Program | **US$99 a year** (optional) |

Everything in the first seven rows is free. The last three are optional and are the only things that cost money.

What runs where:

```
 Phones and laptops
   ├─ Website / PWA  ──────────── Cloudflare Pages  (static files from out/, security headers from public/_headers)
   ├─ Android app (APK) ┐
   └─ iOS app (IPA)     ┘──────── GitHub Releases   (built by .github/workflows/release.yml)
          │
          └── all three talk to ── Supabase (your project)
                                     ├─ Postgres + Row Level Security + Realtime   (groups, events, lists...)
                                     ├─ Auth  ── emails via Brevo / Resend SMTP
                                     ├─ Edge Functions: push (web push), feed (iCal link), ics-sync
                                     └─ pg_cron: reminders every minute, calendar refresh every 30 min
```

The site is a plain static export (`npm run build` writes `out/`), so any static host works. The backend is the same whichever host you choose.

---

## 1. Website hosting compared

| | **Cloudflare Pages** | Netlify Free | Vercel Hobby | GitHub Pages |
| --- | --- | --- | --- | --- |
| Bandwidth | **Unlimited** | New accounts: a 300-credit monthly allowance; bandwidth costs 20 credits per GB and every production deploy 15 credits. Accounts created before 4 Sep 2025 (legacy Free): 100 GB a month | 100 GB a month of data transfer (check the Hobby page) | 100 GB a month (soft limit) |
| Builds | 500 a month, 1 at a time | each production deploy uses credits (about 20 deploys would use the whole allowance) | generous for one project | through GitHub Actions |
| Commercial use | **Allowed** | Allowed | **Not allowed** (personal, non-commercial only) | Not for running a business or SaaS |
| Security headers (`public/_headers`, `vercel.json`) | Yes | Yes | Yes | **No**: the strict Content-Security-Policy can't be sent |
| Private repository | Yes | Yes | Yes | Free plan: public repositories only |
| Serves at the site root | Yes | Yes | Yes | **No** for a project site: `maaariyo.github.io/calENDER/`, which breaks Groupy's links unless the build is changed to use a base path |
| When you go over | nothing to go over for a site like this | Free sites stop until next month (or upgrade) | Vercel may pause the account until the 30-day window resets | GitHub may ask you to reduce usage |
| Verdict | **Recommended** | Fine for a small pilot; watch credits | Fine for a personal pilot; move before you charge anyone | Not recommended for Groupy |

**Recommendation: Cloudflare Pages.** It is the only option that is free, unlimited in bandwidth and allowed for commercial use, and it reads `public/_headers` (Groupy's security headers) with no extra setup. Netlify (`netlify.toml` is ready) and Vercel (`vercel.json` is ready) are good fallbacks. Avoid GitHub Pages for Groupy: it can't send security headers, and its sub-path addresses break the app's links.

Sources: [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [Netlify credit-based plans](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/), [Netlify April 2026 pricing update](https://www.netlify.com/changelog/2026-04-14-pricing-updates-april-2026/), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines).

### 1a. Cloudflare Pages, click by click (recommended)

Allow 15 minutes. Dashboard labels move around now and then; if one isn't where this says, search the dashboard for the name in bold.

1. **Sign up** at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) (email and password; no card needed for Pages).
2. In the left sidebar open **Compute (Workers) → Workers & Pages** (older dashboards: **Workers & Pages**).
3. Click **Create application**. Cloudflare now opens this page on *Workers*; choose the **Pages** tab, or the link **"Looking to deploy Pages? Get started"** at the bottom.
4. Under **Import an existing Git repository**, click **Get started**, then **Connect GitHub**. On GitHub choose **Only select repositories → `Maaariyo/calENDER`**, then **Install & Authorize**.
5. Back in Cloudflare select **calENDER** and click **Begin setup**.
6. **Project name**: `groupy`. This becomes your address `https://groupy.pages.dev` (if the name is taken, Cloudflare shows the address it will use instead; note it). **Production branch**: `main`.
7. **Build settings**:
   - Framework preset: **None** (the Next.js presets expect server features Groupy doesn't use).
   - Build command: `npm run build`
   - Build output directory: `out`
   - Root directory: leave empty.
8. **Environment variables (advanced) → Add variable**, one per row:

   | Name | Value |
   | --- | --- |
   | `NODE_VERSION` | `22` |
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<your-ref>.supabase.co` (leave out for a demo-only site) |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | your **publishable** key `sb_publishable_...` (leave out for demo) |
   | `NEXT_PUBLIC_SITE_URL` | `https://groupy.pages.dev` (your address from step 6) |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | the public VAPID key (section 4), if you set up web push |

   These are built into the site's JavaScript, which is why only public values go here. Never put a Supabase **secret** or **service_role** key in any of them.
9. Click **Save and Deploy**. The first build takes about 3 minutes. Open the address when it says **Success**.
10. **Check the security headers** are live:

    ```bash
    curl -sI https://groupy.pages.dev/ | grep -iE "content-security-policy|x-frame-options"
    ```

    Both lines should print. If not, check that `public/_headers` is in the repository; the build copies it into `out/`.
11. In Supabase, **Authentication → URL Configuration**: set **Site URL** to `https://groupy.pages.dev` and add `https://groupy.pages.dev/**` under **Redirect URLs** (details in [`SUPABASE.md`](SUPABASE.md) step 3).
12. Open the site, create your account, and run the smoke test in [`SUPABASE.md`](SUPABASE.md) step 10.

After that:

- **Every push to `main` redeploys** the site. Pull requests and other branches get their own preview address (`<id>.groupy.pages.dev`). Preview builds only get variables you add under **Settings → Variables and Secrets → Preview**; leaving them out keeps previews in demo mode, which is the safe choice (sign-in emails would point at the production address anyway).
- **Changed a variable?** It only applies to new builds: **Deployments →** latest production deployment **→ ⋯ → Retry deployment**.
- **Rolling back**: **Deployments →** an older deployment **→ ⋯ → Rollback to this deployment**.
- **Cloudflare's docs now suggest Workers for new sites.** Workers can also serve a static site, but they need a `wrangler` config file that Groupy doesn't include. Pages is still supported and is the simplest route for a static export; use it unless Cloudflare removes the option.

### 1b. Vercel, click by click (alternative)

Use Vercel only for a personal, non-commercial pilot (Hobby terms). Allow 10 minutes.

1. Go to [vercel.com/signup](https://vercel.com/signup), choose **Hobby**, and **Continue with GitHub**.
2. **Add New… → Project**. Under **Import Git Repository**, click **Install** next to GitHub if asked, choose **Only select repositories → `Maaariyo/calENDER`**, then click **Import** next to calENDER.
3. **Framework Preset**: **Next.js** (detected). Leave **Build Command**, **Output Directory** and **Install Command** on their defaults: Vercel sees `output: "export"` and serves the static export.
4. Open **Environment Variables** and add the same variables as Cloudflare step 8, except `NODE_VERSION` (choose Node 22 under **Settings → Build and Deployment → Node.js Version** after the first deploy if it isn't already 22). `NEXT_PUBLIC_SITE_URL` is `https://<project>.vercel.app`.
5. Click **Deploy**. Your address is shown when it finishes (if `groupy.vercel.app` is taken, Vercel adds a suffix; **Settings → Domains** shows and edits it). If the address differs from what you put in `NEXT_PUBLIC_SITE_URL`, fix the variable and redeploy (**Deployments → ⋯ → Redeploy**).
6. `vercel.json` adds the security headers automatically; check with the `curl` command above.
7. Set the Supabase **Site URL** and **Redirect URLs** to the Vercel address (Cloudflare step 11).

Gotchas: Hobby is personal and non-commercial only. If you start charging, take sponsorship or run it as a business, move to Cloudflare Pages or pay for Vercel Pro. If Vercel thinks a Hobby account went over its limits it can pause it until the 30-day window resets.

### 1c. Netlify (alternative)

`netlify.toml` already sets the build (`npm run build`, publish `out`, Node 22) and `public/_headers` adds the headers. **Add new project → Import an existing project → GitHub →** calENDER, add the environment variables (Cloudflare step 8, without `NODE_VERSION`), **Deploy**. The address is `https://<name>.netlify.app`.

Gotcha: on accounts created since September 2025 every production deploy and every GB served uses credits from a 300-credit monthly allowance, and a free project stops until next month when they run out. Each push to `main` (including merged Dependabot updates) is a production deploy. Fine for a small pilot; keep an eye on **Usage & billing**.

---

## 2. Supabase Free (backend)

Setup: [`SUPABASE.md`](SUPABASE.md). What the free plan gives you, and what Groupy uses:

| Free plan (as of Dec 2026, verify at [supabase.com/pricing](https://supabase.com/pricing)) | What it means for Groupy |
| --- | --- |
| **500 MB database** per project | A group of 6 uses a few MB a year; Groupy's row limits stop any one account from filling it. Hundreds of active groups fit. |
| **50,000 monthly active users** | Far more than a pilot needs. |
| **5 GB egress** (data sent out) a month | The first limit you would meet: each app open downloads that person's groups. Fine for dozens of active people; watch **Usage** if a pilot grows past ~100 daily users. |
| 1 GB file storage | Groupy stores no files. |
| 500,000 Edge Function calls a month | Reminders (1 call a minute ≈ 45,000) + calendar sync + calendar-app feed refreshes. |
| Realtime: 200 connections at once | One per open app. |
| **2 active free projects** per account | Groupy needs one. Use the second for testing. |
| **Pauses after 7 days without activity** | See below. |
| No automatic backups | Use **Settings → Your data → Download my data** in Groupy, or `npx supabase db dump -f backup.sql`. |

**The 7-day pause, honestly.** If nobody uses the project for about a week, Supabase pauses it. While paused, sign-in and sync fail (people see the last copy their device loaded), reminders stop and connected calendars don't refresh. **Nothing is deleted.** To restore: open the project in the [Supabase dashboard](https://supabase.com/dashboard) and click **Restore project**; it takes a few minutes. Supabase emails the project's owner about the pause, so make sure that inbox is one you read. A paused project can be restored from the dashboard for 90 days; after that, check the dashboard's options for downloading your data.

How to live with it: a group that uses Groupy weekly never pauses. For a pilot, make "open Groupy on Sunday evening" a habit (the weekly digest helps). Some people keep free projects awake with a scheduled ping; Supabase doesn't promise that counts as activity, and it goes against the spirit of the free tier. When you have real users who depend on it, **Supabase Pro (US$25 a month per organization)** removes pausing and adds daily backups.

---

## 3. Sign-up and password-reset emails

Supabase's **built-in email sender is for testing only**: about 2 emails an hour, and only to members of your Supabase organization. Anyone else never receives the confirmation or reset email.

Choose one:

1. **Turn off Confirm email** (Supabase **Authentication → Sign In / Providers → Email**). Simplest for a closed group of people you know. "Forgot password" still needs SMTP (option 2 or 3) for anyone outside your Supabase organization.
2. **Brevo, no domain needed** (free: **300 emails a day**; free-plan emails carry a small Brevo footer). Sign up at [brevo.com](https://www.brevo.com), add and verify a sender address (**Senders, Domains & Dedicated IPs → Senders**). Then **SMTP & API → SMTP → Generate a new SMTP key**. Gotcha: sending "from" a Gmail address through Brevo often lands in spam; a sender on your own domain delivers far better.
3. **Resend, with your own domain** (free: **3,000 emails a month, 100 a day, 1 domain**). Sign up at [resend.com](https://resend.com), **Domains → Add Domain**, add the DNS records it shows at your registrar, wait for **Verified**, then **API Keys → Create API Key**. Gotcha: without a verified domain Resend only sends test emails to your own address, so this option needs the paid custom domain (section 5).

Put the SMTP details into Supabase: **Authentication → Emails → SMTP Settings → Enable custom SMTP**.

| Field | Brevo | Resend |
| --- | --- | --- |
| Sender email | your verified sender | `no-reply@yourdomain.in` |
| Sender name | `Groupy` | `Groupy` |
| Host | `smtp-relay.brevo.com` | `smtp.resend.com` |
| Port | `587` | `465` |
| Username | the SMTP login shown on Brevo's SMTP page | `resend` |
| Password | the SMTP key | the API key |

Then raise **Authentication → Rate Limits → emails per hour** from its low default to what you expect (for example 30). Send yourself a "Forgot password" email to test.

Sources: [Resend pricing](https://resend.com/pricing), [Brevo free plan limits](https://help.brevo.com/hc/en-us/articles/208580669).

---

## 4. Push reminders

- **Website**: reminders are sent with the free Web Push standard. You make one key pair (VAPID) yourself:

  ```bash
  npx web-push generate-vapid-keys
  ```

  The **public** key goes into the website's variables as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (and the GitHub secret of the same name); the **private** key goes only into Supabase's function secrets ([`SUPABASE.md`](SUPABASE.md) step 7). The browsers' push services (Google, Mozilla, Apple) are free.
- **iPhone (web)**: push only works after **Safari → Share → Add to Home Screen** and opening Groupy from that icon (iOS 16.4 or newer).
- **Android and iOS apps**: reminders are scheduled on the phone itself, so they need no server, no keys and work in demo mode too.

---

## 5. Domain

- **Free**: `groupy.pages.dev` (Cloudflare), `<name>.vercel.app`, `<name>.netlify.app`. Perfectly fine for a pilot; HTTPS is included.
- **Your own domain is not free**: a `.in` or `.com` costs about **₹800-1,200 a year**. First-year offers are often cheaper and renewals dearer: compare the **renewal** price. Avoid "free domain" offers (the best-known one, Freenom, shut down).
- **Student tip**: with a university email, the [GitHub Student Developer Pack](https://education.github.com/pack) has included a free domain for a year from partner registrars; offers change, so check what's in it now.
- **Adding it later** (Cloudflare Pages): **your project → Custom domains → Set up a custom domain**, follow the DNS steps. Then update `NEXT_PUBLIC_SITE_URL` (host variables and GitHub secret), Supabase's **Site URL** and **Redirect URLs**, and redeploy. The security headers need no change (`'self'` follows the domain).

---

## 6. Monitoring (all free)

| Tool | Free allowance (verify) | Set-up | Gotcha |
| --- | --- | --- | --- |
| [UptimeRobot](https://uptimerobot.com) | 50 monitors, checked every 5 minutes, email alerts | **New monitor → HTTP(s)** → your site address; optionally a **Keyword** monitor for the word `Groupy` | It checks the website, not that Supabase is awake: a paused project still shows the site. Check its terms if you use it commercially. |
| [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) | Free, no cookies, no consent banner needed | Pages project **→ Metrics → Web Analytics → Enable** | It adds a script from `static.cloudflareinsights.com` that Groupy's strict security policy **blocks**. Add `https://static.cloudflareinsights.com` to `script-src` and `https://cloudflareinsights.com` to `connect-src` in **both** `public/_headers` and `vercel.json`, then run `node scripts/check-headers.mjs`. |
| [Sentry](https://sentry.io) Developer plan | 1 user, about 5,000 errors a month | Needs the Sentry SDK (a new npm dependency) and its ingest host in `connect-src` | Optional. Add it once you have users who won't report bugs themselves. |
| Supabase dashboard | Built in | **Reports** and **Logs** (Auth, Edge Functions, Postgres) | Shows usage against the free limits; check monthly. |

---

## 7. GitHub: code, checks, app builds and downloads

| | Public repository (Groupy's now) | Private repository |
| --- | --- | --- |
| GitHub Actions minutes (standard runners) | **Free and unlimited**, macOS included | 2,000 a month on the Free plan; **macOS minutes count 10x** |
| One release (Android ~10 min + iOS ~10-15 min on macOS) | free | about **110-160 of your 2,000 minutes** |
| Release downloads (APK/IPA) | anyone with the link | only people with access to the repository |
| Artifact storage | free | 500 MB |

So keep the repository **public** while you share the apps through GitHub Releases. Public means anyone can read the code and schema: that is fine because no secret lives in the code. The website only ever contains the Supabase **publishable** key, which is designed to be public; Row Level Security decides what each person can see. Real secrets live in **GitHub repository secrets** and **Supabase function secrets** only.

Already set up in this repository:

- **CI** (`.github/workflows/ci.yml`): tests, type check, header check, build and `npm audit` on every push and pull request.
- **Release** (`.github/workflows/release.yml`): builds the APK and IPA and publishes them; see [`RELEASE.md`](RELEASE.md).
- **Dependabot** (`.github/dependabot.yml`): weekly update pull requests for libraries and Actions.

Turn on **Settings → Code security → Secret Protection / push protection** (free for public repositories) so GitHub blocks a push that contains a key by mistake.

Sources: [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [GitHub Actions pricing update](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/).

---

## 8. App stores and Android verification (the only non-free items)

You don't need a store for a pilot: the APK and IPA on GitHub Releases, plus the website, cover everyone. The stores matter when you want strangers to find and trust the app.

| | Google Play | Apple App Store |
| --- | --- | --- |
| Fee | **US$25 once** | **US$99 a year** |
| Before the first public release | New **personal** accounts (created after 13 Nov 2023) must run a **closed test with at least 12 testers for 14 days in a row** before applying for production. Organisation accounts are exempt but need a D-U-N-S number. | App Review. Apps that are "just a website in a wrapper" risk rejection (guideline 4.2): Groupy's phone notifications help, but expect questions. |
| What else you need | Privacy policy URL, Data safety form, an Android App Bundle (`.aab`) rather than an APK, your own signing key | Privacy policy URL, privacy "nutrition" labels, **in-app account deletion** for apps with sign-up, a signing certificate (the build can stay in GitHub Actions on macOS) |

Steps for both are in [`RELEASE.md`](RELEASE.md) ("Publishing to the stores later").

**Android developer verification (affects APKs from GitHub too).** Google now requires apps installed on certified Android phones to come from a **verified developer** with the app registered to them. Enforcement started on **30 September 2026 in Brazil, Indonesia, Singapore and Thailand**, and Google says it rolls out **globally from 2027** (news reports mention January to March 2027; check the current date for India). Google has said that sideloading stays possible: there is an "advanced flow" for installing unregistered apps and ADB still works, and a free **limited-distribution account** for students and hobbyists (sharing with up to about 20 devices, no fee or government ID) was announced. What to do now:

1. Set up the **release keystore** ([`RELEASE.md`](RELEASE.md)), because verification registers your package name (`app.groupy.calendar`) together with your signing key, and the debug key changes on every build.
2. Before it reaches India, register as a developer (Play Console or the Android Developer Console) and register `app.groupy.calendar` with your release key's certificate.
3. Check [developer.android.com/developer-verification](https://developer.android.com/developer-verification) for the current rules and dates.

Sources: [Android developer verification](https://developer.android.com/developer-verification/guides), [Google's rollout announcement](https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html), [Understanding Android developer verification](https://support.google.com/android-developer-console/answer/16561738), [Android Central on the global timeline](https://www.androidcentral.com/apps-software/google-play-store/androids-sideloading-freedom-is-about-to-get-a-lot-more-complicated-worldwide), [Google Play testing requirement](https://support.google.com/googleplay/android-developer/answer/14151465).

---

## 9. When free stops being enough

| Signal | Upgrade | Cost (verify) |
| --- | --- | --- |
| People depend on it and the 7-day pause or missing backups hurt | Supabase Pro | US$25 a month |
| Supabase egress near 5 GB a month | Supabase Pro (250 GB included) | US$25 a month |
| You want a memorable address or your own email sender | Custom domain | ~₹800-1,200 a year |
| Android users outside your circle; Android verification reaches India | Google Play developer account | US$25 once |
| iPhone users who won't sideload or use the web app | Apple Developer Program | US$99 a year |
| You charge money while on Vercel Hobby | Move to Cloudflare Pages (free) | ₹0 |

---

## 10. Checklist: everything to do, in order

| # | Step | Where | Cost | How |
| --- | --- | --- | --- | --- |
| 1 | Keep the repository public; turn on push protection | GitHub → Settings → Code security | Free | Section 7 |
| 2 | Check CI is green on `main` | GitHub → Actions → CI | Free | Fix anything red first |
| 3 | Create the Supabase project (Mumbai region) | supabase.com | Free | [`SUPABASE.md`](SUPABASE.md) step 1 |
| 4 | Run `supabase/schema.sql` | Supabase → SQL Editor | Free | [`SUPABASE.md`](SUPABASE.md) step 2 |
| 5 | Decide on email: Confirm email off, or Brevo/Resend SMTP; set the email rate limit | Supabase → Authentication | Free | Section 3 |
| 6 | Make VAPID keys and a cron secret; save them as function secrets | Terminal + Supabase | Free | Section 4; [`SUPABASE.md`](SUPABASE.md) step 7 |
| 7 | Deploy the `push`, `feed` and `ics-sync` functions | Terminal (`npx supabase`) | Free | [`SUPABASE.md`](SUPABASE.md) steps 5-6 |
| 8 | Run `supabase/cron.sql` with your values pasted in the editor | Supabase → SQL Editor | Free | [`SUPABASE.md`](SUPABASE.md) step 8 |
| 9 | Create the Cloudflare Pages project with the variables | dash.cloudflare.com | Free | Section 1a, steps 1-9 |
| 10 | Check the security headers | Terminal (`curl`) | Free | Section 1a, step 10 |
| 11 | Set Supabase **Site URL** and **Redirect URLs** to the live address | Supabase → Authentication → URL Configuration | Free | Section 1a, step 11 |
| 12 | Create your account and run the smoke test (two accounts, invite, busy times, feed, push) | The live site | Free | [`SUPABASE.md`](SUPABASE.md) step 10 |
| 13 | Close sign-ups once your group has joined (optional) | Supabase → Authentication | Free | [`SUPABASE.md`](SUPABASE.md) step 3 |
| 14 | Add the GitHub secrets for the apps: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | GitHub → Settings → Secrets and variables → Actions | Free | [`RELEASE.md`](RELEASE.md) |
| 15 | Create the Android release keystore, back it up, add its 4 secrets | Terminal + GitHub | Free | [`RELEASE.md`](RELEASE.md) |
| 16 | Tag `v0.1.0` and push; wait for the Release | Terminal + GitHub → Actions | Free | [`RELEASE.md`](RELEASE.md) |
| 17 | Install the APK; sideload the IPA or use the web app on iPhone | Phones | Free | [`RELEASE.md`](RELEASE.md) |
| 18 | Add UptimeRobot for the site; optionally Cloudflare Web Analytics (with the CSP edit) | uptimerobot.com, Cloudflare | Free | Section 6 |
| 19 | Weekly: open Groupy (avoids the pause), merge Dependabot pull requests once CI passes | App, GitHub | Free | Sections 2, 7 |
| 20 | Monthly: check Supabase **Usage** and download a backup | Supabase, Groupy Settings | Free | Section 2 |
| 21 | Before Android verification reaches India: register as a developer and register `app.groupy.calendar` | Android Developer Console / Play Console | Free or US$25 | Section 8 |
| 22 | Later, if needed: custom domain, Supabase Pro, Google Play, Apple Developer Program | Various | Paid | Sections 5, 8, 9 |
