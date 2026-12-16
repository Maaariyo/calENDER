// Browser QA of every main flow in demo mode. Phone 390x844; the calendar flows run at 1280x860 too.
// Each flow gets a fresh browser context (fresh localStorage, so fresh demo data), fails on any console error or
// page error, and checks what it changed AFTER A RELOAD. A wrong result is recorded and the flow carries on, so
// one bug doesn't hide the next; every failure saves a screenshot to e2e/.shots/fail-*.png.
//
// Run after `npm run build`:  node e2e/flows.mjs [flow-name-prefix ...]
// Flows: home, calendar-phone, calendar-desktop, allday-phone, allday-desktop, groups, join, lists, together,
// settings, keyboard. Exit code 1 when anything failed.
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "./serve.mjs";
import { addDays, addMonths, diffDays, dow, fmtDate, fmtMonth, fmtRange, MONTHS_LONG, parseYmd, startOfWeek, WEEKDAYS, WEEKDAYS_LONG, ymd } from "../lib/dates.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

// The demo's home town; the unit tests use the same zone. Node's own date helpers follow it too.
const TZ = "Asia/Kolkata";
process.env.TZ = TZ;

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 860 };
const SHOTS = "e2e/.shots";
const TIMEOUT = 8000;
const only = process.argv.slice(2);
/** FLOWS_DEBUG=1 prints what the flows read from the page. */
const DEBUG = !!process.env.FLOWS_DEBUG;

const { server, url: BASE } = await serve("out");
await mkdir(SHOTS, { recursive: true });
const browser = await chromium.launch();
const scratch = await mkdtemp(join(tmpdir(), "groupy-flows-"));

/** One line per failure: { flow, what, detail, shot }. */
const failures = [];
const passed = [];

// ---------------------------------------------------------------------------------------------------------------
// Harness

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const today = () => ymd(new Date());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Calls fn until it returns something truthy (errors count as "not yet"), for up to `timeout` ms. */
async function poll(fn, { timeout = TIMEOUT, interval = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await Promise.resolve()
      .then(fn)
      .catch(() => undefined);
    if (value || Date.now() > end) return value;
    await sleep(interval);
  }
}

class FlowError extends Error {}

async function flow(name, viewport, body) {
  if (only.length && !only.some((p) => name.startsWith(p))) return;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: "dark", timezoneId: TZ });
  ctx.setDefaultTimeout(TIMEOUT);
  const page = await ctx.newPage();
  const errors = [];
  let allowed = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (!allowed.some((re) => re.test(text))) errors.push(`console error: ${text}`);
  });
  page.on("pageerror", (e) => errors.push(`page error: ${e.message}`));
  // confirm() asks (delete list, clear many, reset demo): say yes.
  page.on("dialog", (d) => void d.accept());

  let shots = 0;
  const before = failures.length;
  const shot = async (tag) => {
    const file = `${SHOTS}/fail-${name}${tag ? `-${tag}` : ""}.png`;
    await page.screenshot({ path: file, fullPage: true }).catch(() => {});
    return file;
  };
  const fail = async (what, detail = "") => {
    failures.push({ flow: name, what, detail, shot: await shot(String(++shots)) });
  };

  const t = {
    name,
    page,
    log: (...args) => DEBUG && console.log(`  [${name}]`, ...args),
    desktop: viewport === DESKTOP,
    /** Soft check: records a failure (with a screenshot) and carries on. */
    async check(ok, what, detail = "") {
      if (!ok) await fail(what, detail);
      return !!ok;
    },
    async eq(actual, expected, what) {
      const ok = actual === expected;
      if (!ok) await fail(what, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      return ok;
    },
    /** Waits until fn() returns truthy; records a failure if it never does. */
    async eventually(fn, what, detail = "") {
      const ok = await poll(fn);
      if (!ok) await fail(what, typeof detail === "function" ? await detail().catch((e) => String(e)) : detail);
      return !!ok;
    },
    allowConsole(re) {
      allowed.push(re);
      return () => (allowed = allowed.filter((x) => x !== re));
    },
    async go(path) {
      await page.goto(BASE + path, { waitUntil: "networkidle" });
      await ready(page);
    },
    async reload() {
      await page.reload({ waitUntil: "networkidle" });
      await ready(page);
    },
    dialog(name) {
      return page.getByRole("dialog", { name, exact: true });
    },
    async openDialog(name) {
      const d = t.dialog(name);
      await d.waitFor({ state: "visible" }).catch(async () => {
        const open = await page.getByRole("dialog").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
        throw new FlowError(`Expected a "${name}" sheet to open; open sheets: ${JSON.stringify(open)}`);
      });
      return d;
    },
    /** Waits for a toast containing `text` (string or RegExp). Throws, listing the toasts on screen, if none comes. */
    async toast(text) {
      const toasts = page.locator('[aria-live="polite"] > [role="status"], [aria-live="polite"] > [role="alert"]');
      const want = toasts.filter({ hasText: text });
      try {
        await want.first().waitFor({ state: "visible" });
      } catch {
        const seen = await toasts.allInnerTexts().catch(() => []);
        throw new FlowError(`Expected a toast "${text}"; toasts on screen: ${JSON.stringify(seen)}`);
      }
      return want.first();
    },
    async h1() {
      return (await page.locator("h1").first().innerText()).trim();
    },
  };

  const started = Date.now();
  try {
    await body(t);
  } catch (e) {
    failures.push({ flow: name, what: "flow stopped", detail: e instanceof FlowError ? e.message : (e?.stack ?? String(e)).split("\n").slice(0, 4).join("\n"), shot: await shot("") });
  }
  for (const e of [...new Set(errors)]) failures.push({ flow: name, what: "error in the browser console", detail: e, shot: "" });
  await ctx.close();
  const ok = failures.length === before;
  if (ok) passed.push(name);
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}

/** The app shell has loaded data and the page has its heading. */
async function ready(page) {
  await page.locator("main#main").waitFor({ state: "attached" });
  await page.locator("main#main h1").first().waitFor({ state: "attached" }).catch(() => {});
  await page.waitForTimeout(150);
}

/** Picks the <option> whose text ends with `text` (options carry an emoji prefix). */
async function pick(select, text) {
  const value = await select.evaluate((s, text) => {
    const o = [...s.options].find((o) => o.textContent.trim().endsWith(text));
    return o ? o.value : null;
  }, text);
  if (value === null) throw new FlowError(`No option "${text}" in the select`);
  await select.selectOption(value);
}

const selectedText = (select) => select.evaluate((s) => s.selectedOptions[0]?.textContent?.trim() ?? "");
const pressed = async (loc) => (await loc.getAttribute("aria-pressed")) === "true";
/** "2026-12-18T19:00" -> Date in the browser's (and this process's) zone. */
const localDate = (v) => new Date(`${v}:00`);
/** The first `weekday` (0 = Sunday) on or after `from`. */
const nextWeekday = (from, weekday) => addDays(from, (weekday - dow(from) + 7) % 7);

/**
 * The control of a ui.tsx <Field label=…>: <label><span>label</span><control/>…</label>. (Matching by accessible
 * name is unreliable here: a <select> inside its label adds the chosen option to its own name.)
 */
function field(scope, label) {
  return scope.locator(`xpath=.//label[span[1][normalize-space()=${JSON.stringify(label)}]]//*[self::input or self::select or self::textarea]`).first();
}

/** The event sheet's form fields. */
function eventForm(dlg) {
  return {
    title: field(dlg, "Title"),
    group: field(dlg, "Group"),
    starts: field(dlg, "Starts"),
    ends: field(dlg, "Ends"),
    firstDay: field(dlg, "First day"),
    lastDay: field(dlg, "Last day"),
    location: field(dlg, "Location"),
    allDay: dlg.getByRole("switch", { name: "All day" }),
    goal: field(dlg, "Counts toward"),
    everyone: dlg.getByRole("button", { name: "Everyone", exact: true }),
    plan: dlg.getByRole("button", { name: "Plan", exact: true }),
    member: (n) => dlg.getByRole("button", { name: new RegExp(`\\b${esc(n)}\\b`) }),
  };
}

/** Agenda / grid buttons: their accessible name starts with the title and a comma (calendar/shared.tsx occLabel). */
const occ = (page, title) => page.getByRole("button", { name: new RegExp(`^${esc(title)}, `) });

/** "Wednesday 16 December, 6 to 7 pm, everyone free" (FindResults slotSpeech) -> { day, start, end, everyone }. */
function parseSlot(label, from) {
  const m = /(?:Today|Tomorrow)?,?\s*(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) (\d{1,2}) ([A-Z][a-z]+)(?: (\d{4}))?, (.+?) to (.+?), (.+)$/.exec(label);
  if (!m) return null;
  const month = MONTHS_LONG.indexOf(m[2]);
  let day = null;
  for (let i = 0; i <= 31; i++) {
    const d = addDays(from, i);
    const p = parseYmd(d);
    if (p.getDate() === +m[1] && p.getMonth() === month && (!m[3] || p.getFullYear() === +m[3])) {
      day = d;
      break;
    }
  }
  if (!day) return null;
  const tm = (s, fallback) => {
    const r = /^(\d{1,2})(?::(\d{2}))?(?: (am|pm))?$/.exec(s.trim());
    if (!r) return null;
    const suffix = r[3] ?? fallback;
    let h = +r[1] % 12;
    if (suffix === "pm") h += 12;
    return { h, m: +(r[2] ?? 0), suffix };
  };
  const end = tm(m[5]);
  const start = end && tm(m[4], end.suffix);
  if (!start || !end) return null;
  const at = (x) => {
    const d = parseYmd(day);
    d.setHours(x.h, x.m, 0, 0);
    return d;
  };
  return { day, start: at(start), end: at(end), everyone: m[6].startsWith("everyone free") };
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Home and Quick add

await flow("home", PHONE, async (t) => {
  const { page } = t;
  const T = today();
  await t.go("/");
  await t.check(/^(Good morning|Good afternoon|Good evening|Hi), Riya$/.test(await t.h1()), "Home greets Riya by name", `h1: ${await t.h1()}`);
  await t.check((await page.getByText(`${WEEKDAYS_LONG[dow(T)]}, ${parseYmd(T).getDate()} ${MONTHS_LONG[parseYmd(T).getMonth()]}`).count()) > 0, "Home shows today's date");

  await page.getByRole("group", { name: "Show groups" }).getByRole("button", { name: "Us", exact: true }).click();
  await page.getByLabel("Quick add: type a plan in your own words").fill("Dinner Fri 7pm at Toit with Kabir");
  await page.getByRole("button", { name: "Add this event" }).click();
  const dlg = await t.openDialog("New event");
  const f = eventForm(dlg);
  await t.eq(await f.title.inputValue(), "Dinner", "Quick add: title");
  await t.check((await selectedText(f.group)).endsWith("Us"), "Quick add: group is Us (the scope)", await selectedText(f.group));
  const starts = await f.starts.inputValue();
  const ends = await f.ends.inputValue();
  const fri = starts.slice(0, 10);
  await t.check(dow(fri) === 5 && diffDays(T, fri) >= 0 && diffDays(T, fri) <= 7, "Quick add: 'Fri' is the coming Friday", starts);
  await t.eq(starts.slice(11), "19:00", "Quick add: starts at 7 pm");
  await t.eq(ends, `${fri}T20:00`, "Quick add: ends an hour later");
  await t.eq(await f.location.inputValue(), "Toit", "Quick add: location");
  await t.check((await pressed(f.member("Kabir"))) || (await pressed(f.everyone)), "Quick add: Kabir takes part (or Everyone, which includes him)");
  await dlg.getByRole("button", { name: "Add event" }).click();
  await t.toast("Event added");
  await dlg.waitFor({ state: "hidden" });

  await t.reload();
  // Home: today's agenda or the next-7-days row of that Friday (3 shown per day, then "+N more").
  if (fri === T) {
    await t.check((await page.locator('section[aria-labelledby="today"]').innerText()).includes("Dinner"), "Home: Dinner in Today after reload");
  } else {
    const row = page.locator(`a[href="/calendar/?date=${fri}&view=day"]`).first();
    const text = await row.innerText();
    await t.check(text.includes("Dinner") || /\+\d+ more/.test(text), "Home: Dinner in the next 7 days after reload", text);
  }
  await t.go(`/calendar/?date=${fri}&view=day`);
  const ev = occ(page, "Dinner");
  if (await t.eventually(async () => (await ev.count()) === 1, "Calendar day view shows Dinner after reload")) {
    await ev.click();
    const view = await t.openDialog("Event");
    const text = await view.innerText();
    await t.check(text.includes("Toit") && text.includes("Kabir") && text.includes("7–8 pm") && text.includes("Us"), "Saved Dinner: 7–8 pm at Toit, Us, with Kabir", text);
    const [download] = await Promise.all([page.waitForEvent("download"), view.getByRole("button", { name: "Add to my calendar" }).click()]);
    await t.eq(download.suggestedFilename(), "Dinner.ics", "Add to my calendar: file name");
    const ics = await readFile(await download.path(), "utf8");
    await t.check(/SUMMARY:Dinner\r?\n/.test(ics) && /LOCATION:Toit\r?\n/.test(ics), "Add to my calendar: the .ics has the title and place", ics.slice(0, 400));
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 2. Calendar: views, navigation, edit, skip a repeat, delete

for (const [name, viewport] of [
  ["calendar-phone", PHONE],
  ["calendar-desktop", DESKTOP],
]) {
  await flow(name, viewport, async (t) => {
    const { page } = t;
    const T = today();
    const tParts = parseYmd(T);
    await t.go("/calendar/");
    const views = page.getByRole("group", { name: "Calendar view" });
    const viewBtn = (v) => views.getByRole("button", { name: v, exact: true });
    await t.eventually(async () => (await views.locator('[aria-pressed="true"]').count()) === 1, "Calendar: one view is selected");
    await t.eq(await views.locator('[aria-pressed="true"]').innerText(), t.desktop ? "Week" : "Month", "Calendar: default view (month on phones, week on desktop)");

    const h1Is = (want, what) => t.eventually(async () => (await t.h1()) === want, what, async () => `h1: ${await t.h1()}, want ${want}`);
    const todayBtn = page.getByRole("button", { name: "Today", exact: true });
    /** Today is disabled while today is shown. */
    const toToday = async () => (await todayBtn.isEnabled()) && (await todayBtn.click());

    // Month
    await viewBtn("Month").click();
    await h1Is(fmtMonth(tParts.getFullYear(), tParts.getMonth()), "Month view title");
    await page.getByRole("button", { name: "Next month" }).click();
    const next = parseYmd(addMonths(T, 1));
    await h1Is(fmtMonth(next.getFullYear(), next.getMonth()), "Next month");
    await t.check(page.url().includes(`date=${addMonths(T, 1)}`), "Next month: URL has the date", page.url());
    await page.getByRole("button", { name: "Previous month" }).click();
    await page.getByRole("button", { name: "Previous month" }).click();
    const prev = parseYmd(addMonths(T, -1));
    await h1Is(fmtMonth(prev.getFullYear(), prev.getMonth()), "Previous month");
    await todayBtn.click();
    await h1Is(fmtMonth(tParts.getFullYear(), tParts.getMonth()), "Today goes back to this month");
    await t.check(await todayBtn.isDisabled(), "Today is disabled on today");
    const monthCells = page.getByRole("button", { name: / Open day\.$/ });
    await t.eq(await monthCells.count(), 42, "Month view: 6-week grid");
    await page.getByRole("button", { name: new RegExp(`^${esc(fmtDate(addDays(T, 1), { year: true }))}: `) }).click();
    await t.eventually(async () => (await views.locator('[aria-pressed="true"]').innerText()) === "Day", "Tapping a month day opens the day view");

    // Week
    await toToday();
    await viewBtn("Week").click();
    const wk = startOfWeek(T, 1);
    const heads = page.getByRole("button", { name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d+ \w+ \d{4}(, today)?\..* Open day\.$/ });
    await t.eventually(async () => (await heads.count()) === 7, "Week view: 7 day headings");
    await t.check((await heads.first().getAttribute("aria-label")).startsWith(fmtDate(wk, { year: true })), "Week view starts on Monday by default", await heads.first().getAttribute("aria-label"));
    const weekTitle = await t.h1();
    await page.getByRole("button", { name: "Next week" }).click();
    await t.eventually(async () => (await heads.first().getAttribute("aria-label")).startsWith(fmtDate(addDays(wk, 7), { year: true })), "Next week");
    await page.getByRole("button", { name: "Previous week" }).click();
    await page.getByRole("button", { name: "Previous week" }).click();
    await t.eventually(async () => (await heads.first().getAttribute("aria-label")).startsWith(fmtDate(addDays(wk, -7), { year: true })), "Previous week");
    await todayBtn.click();
    await h1Is(weekTitle, "Today goes back to this week");

    // Day
    await viewBtn("Day").click();
    const dayTitle = (d) => `${WEEKDAYS_LONG[dow(d)]} ${fmtDate(d, { weekday: false, year: d.slice(0, 4) !== T.slice(0, 4) })}`;
    await toToday();
    await h1Is(dayTitle(T), "Day view title");
    await page.getByRole("button", { name: "Next day" }).click();
    await h1Is(dayTitle(addDays(T, 1)), "Next day");
    await page.getByRole("button", { name: "Previous day" }).click();
    await page.getByRole("button", { name: "Previous day" }).click();
    await h1Is(dayTitle(addDays(T, -1)), "Previous day");
    await todayBtn.click();
    await h1Is(dayTitle(T), "Today goes back to today");

    // Agenda
    await viewBtn("Agenda").click();
    await h1Is("Next 60 days", "Agenda title");
    await page.getByRole("button", { name: "Next 60 days" }).click();
    await t.eventually(async () => page.url().includes(`date=${addDays(T, 60)}`), "Agenda: next 60 days", page.url());
    await todayBtn.click();
    await h1Is("Next 60 days", "Agenda: back to today");
    await t.reload();
    await t.eq(await views.locator('[aria-pressed="true"]').innerText(), "Agenda", "The view is kept after a reload (URL)");

    // Edit a one-off event: view -> Edit -> new title -> Save.
    const lunch = occ(page, "Sunday lunch with Kabir's parents");
    await lunch.first().click();
    let dlg = await t.openDialog("Event");
    await dlg.getByRole("button", { name: "Edit", exact: true }).click();
    dlg = await t.openDialog("Edit event");
    await eventForm(dlg).title.fill("Lunch at Kabir's parents");
    await dlg.getByRole("button", { name: "Save", exact: true }).click();
    await t.toast("Event saved");
    dlg = await t.openDialog("Event");
    await t.check((await dlg.getByRole("heading", { level: 2 }).innerText()) === "Lunch at Kabir's parents", "After Save the sheet shows the new title");
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden" });

    // Repeating event: skip one date.
    const gyms = occ(page, "Gym");
    const before = await gyms.count();
    t.log("gym dates in the agenda:", before);
    await t.check(before >= 10, "Agenda lists the repeating Gym", `count ${before}`);
    const target = await gyms.nth(1).getAttribute("aria-label");
    await gyms.nth(1).click();
    dlg = await t.openDialog("Event");
    await t.check((await dlg.innerText()).includes("Every week"), "Gym says it repeats", await dlg.innerText());
    await dlg.getByRole("button", { name: "Skip this date" }).click();
    await t.toast(/^Skipped /);
    await dlg.waitFor({ state: "hidden" });
    // The demo has one weekly Gym per weekday (Mon, Wed, Fri): reopen the one that was skipped.
    const weekday = /^Gym, (\w{3}) /.exec(target)?.[1];
    await page.getByRole("button", { name: new RegExp(`^Gym, ${weekday} `) }).first().click();
    dlg = await t.openDialog("Event");
    await t.check((await dlg.innerText()).includes("1 date skipped"), "Gym says one date is skipped", await dlg.innerText());
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden" });

    // Delete a one-off event.
    await occ(page, "Dentist").first().click();
    dlg = await t.openDialog("Event");
    await dlg.getByRole("button", { name: "Delete", exact: true }).click();
    await dlg.getByRole("button", { name: "Delete", exact: true }).click();
    await t.toast("Event deleted");
    await dlg.waitFor({ state: "hidden" });

    await t.reload();
    await t.eq(await occ(page, "Lunch at Kabir's parents").count(), 1, "Edited title persists");
    await t.eq(await occ(page, "Sunday lunch with Kabir's parents").count(), 0, "Old title is gone");
    await t.eq(await gyms.count(), before - 1, "Skip this date removes exactly one Gym date");
    await t.eq(await page.getByRole("button", { name: target, exact: true }).count(), 0, "The skipped Gym date is gone");
    await t.eq(await occ(page, "Dentist").count(), 0, "Deleted event stays deleted");

    // The edited event also shows in its week, on the time grid.
    const lunchDay = nextWeekday(addDays(T, 3), 0);
    await t.go(`/calendar/?date=${lunchDay}&view=week`);
    await t.eventually(async () => (await occ(page, "Lunch at Kabir's parents").count()) === 1, "Week view shows the edited event");

    // Tapping an empty slot starts a new event there (Wednesday next week, 1 pm).
    const wed = nextWeekday(addDays(startOfWeek(T, 1), 7), 3);
    await t.go(`/calendar/?date=${wed}&view=week`);
    const columns = page.locator("main div.relative.cursor-pointer");
    await t.eq(await columns.count(), 7, "Week grid has 7 day columns");
    await columns.nth(2).click({ position: { x: 3, y: 13 * 48 + 10 } });
    const slot = await t.openDialog("New event");
    await t.eq(await eventForm(slot).starts.inputValue(), `${wed}T13:00`, "Tapped slot: starts at 1 pm that day");
    await t.eq(await eventForm(slot).ends.inputValue(), `${wed}T14:00`, "Tapped slot: one hour long");
    await page.keyboard.press("Escape");
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 3. All-day, three days, in Flat 4B

for (const [name, viewport] of [
  ["allday-phone", PHONE],
  ["allday-desktop", DESKTOP],
]) {
  await flow(name, viewport, async (t) => {
    const { page } = t;
    const S = `${addMonths(today(), 1).slice(0, 7)}-10`;
    const days = [S, addDays(S, 1), addDays(S, 2)];
    await t.go(`/calendar/?view=month&date=${S}`);
    await page.locator("button.fixed[aria-label='New event']").click();
    const dlg = await t.openDialog("New event");
    const f = eventForm(dlg);
    await f.title.fill("Flat trip");
    await pick(f.group, "Flat 4B");
    await f.allDay.check();
    await f.firstDay.fill(S);
    await f.lastDay.fill(days[2]);
    await dlg.getByRole("button", { name: "Add event" }).click();
    await t.toast("Event added");
    await dlg.waitFor({ state: "hidden" });

    await t.reload();
    const cell = (d) => page.getByRole("button", { name: new RegExp(`^${esc(fmtDate(d, { year: true }))}(, today)?: `) });
    for (const d of days) await t.check((await cell(d).innerText()).includes("Flat trip"), `Month view: Flat trip on ${d}`, await cell(d).innerText());
    for (const d of [addDays(S, -1), addDays(S, 3)]) await t.check(!(await cell(d).innerText()).includes("Flat trip"), `Month view: no Flat trip on ${d} (end day is inclusive, not one more)`);

    await cell(days[1]).click();
    await t.eventually(async () => (await occ(page, "Flat trip").count()) === 1, "Day view (middle day) shows Flat trip");
    await occ(page, "Flat trip").click();
    let view = await t.openDialog("Event");
    const range = fmtRange({ all_day: true, start: parseYmd(S), end: parseYmd(addDays(S, 3)) });
    await t.check((await view.innerText()).includes(range), `Event shows ${range}`, await view.innerText());
    await t.check((await view.innerText()).includes("Flat 4B"), "Event is in Flat 4B");
    await view.getByRole("button", { name: "Edit", exact: true }).click();
    const edit = await t.openDialog("Edit event");
    await t.eq(await eventForm(edit).firstDay.inputValue(), S, "Edit: first day");
    await t.eq(await eventForm(edit).lastDay.inputValue(), days[2], "Edit: last day is inclusive");
    await page.keyboard.press("Escape");

    await t.go(`/calendar/?view=agenda&date=${S}`);
    const rows = await occ(page, "Flat trip").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    await t.eq(rows.length, 3, "Agenda lists Flat trip on each of its 3 days");
  });
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Groups: create, fill to 6, settings, managed members, ownership, leave and delete

await flow("groups", PHONE, async (t) => {
  const { page } = t;
  await t.go("/groups/");
  await page.getByRole("button", { name: "New group" }).click();
  let dlg = await t.openDialog("New group");
  await dlg.getByLabel("Group name").fill("Test");
  const addPerson = dlg.getByRole("button", { name: "Add a person" });
  const people = ["Ann", "Ben", "Xia", "Yan", "Zed"];
  for (const [i, who] of people.entries()) {
    await addPerson.click();
    await dlg.getByLabel(`Person ${i + 1} name`).fill(who);
  }
  await t.check(await addPerson.isDisabled(), "New group: no 6th extra person (you + 5)");
  await t.check((await dlg.innerText()).includes("6 of 6 people · the group is full"), "New group: says the group would be full", await dlg.innerText());
  for (const n of [5, 4, 3]) await dlg.getByRole("button", { name: `Remove person ${n} (${people[n - 1]})`, exact: true }).click();
  await t.check((await dlg.innerText()).includes("3 of 6 people"), "New group: 3 of 6 people", await dlg.innerText());
  await dlg.getByRole("button", { name: "Create group" }).click();
  await t.toast("Group created");
  await page.waitForURL(/\/group\/\?id=/);
  await ready(page);
  await t.eq(await t.h1(), "Test", "Group page opens");
  const sub = () => page.locator("main header p").first().innerText();
  await t.eventually(async () => (await sub()).startsWith("3 of 6 people"), "Group page: 3 of 6", sub);

  // Managed members up to 6.
  const addField = page.getByLabel("Add someone by name");
  const addForm = page.locator("form", { has: addField });
  for (const [n, who] of [
    [4, "Cal"],
    [5, "Dee"],
    [6, "Eve"],
  ]) {
    await addField.fill(who);
    await addForm.getByRole("button", { name: "Add", exact: true }).click();
    await t.toast(`${who} added`);
    await t.eventually(async () => (await sub()).startsWith(`${n} of 6 people`), `Group page: ${n} of 6 after adding ${who}`, sub);
  }
  await t.eq(await addField.count(), 0, "Full group: no way to add a 7th");
  await t.check((await page.getByText("The group is full (6 of 6), so nobody else can be added.").count()) === 1, "Full group: says why nobody else can be added");
  await t.check((await page.getByText("This group is full (6 of 6).").count()) >= 1, "Full group: invite card says it's full");

  // Only colours nobody else uses are offered (8 colours, 5 other people).
  await t.eq(await page.getByRole("group", { name: "Your colour" }).getByRole("button").count(), 3, "Colour picker offers only free colours (mine + 2)");

  // Rename, my colour, share mode.
  await page.getByLabel("Group name").fill("Test Crew");
  await page.getByRole("button", { name: "Save changes" }).click();
  await t.toast("Group saved");
  await t.eventually(async () => (await t.h1()) === "Test Crew", "Rename shows in the header");
  const colours = page.getByRole("group", { name: "Your colour" }).getByRole("button");
  const was = await page.getByRole("group", { name: "Your colour" }).locator('[aria-pressed="true"]').getAttribute("aria-label");
  const pickColour = colours.and(page.locator('[aria-pressed="false"]')).first();
  const newColour = await pickColour.getAttribute("aria-label");
  await pickColour.click();
  await t.toast("Colour changed");
  await page.getByRole("radio", { name: /^Busy only/ }).check();
  await t.toast("Sharing updated");

  await t.reload();
  await t.eq(await t.h1(), "Test Crew", "Rename persists");
  await t.eq(await page.getByRole("group", { name: "Your colour" }).locator('[aria-pressed="true"]').getAttribute("aria-label"), newColour, `My colour persists (was ${was})`);
  await t.check(await page.getByRole("radio", { name: /^Busy only/ }).isChecked(), "Share mode persists");
  const meRow = page.locator("li", { has: page.getByText("You", { exact: true }) }).first();
  await t.check((await meRow.innerText()).includes("Busy only"), "Members list shows my share mode", await meRow.innerText());

  // A managed member: no Make owner; rename; remove.
  await page.getByRole("button", { name: "Manage Ann" }).click();
  dlg = await t.openDialog("Ann");
  await t.eq(await dlg.getByRole("button", { name: "Make owner" }).count(), 0, "Managed member can't be made owner");
  await dlg.getByLabel("Name", { exact: true }).fill("Annie");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await t.toast("Name saved");
  dlg = await t.openDialog("Annie");
  await dlg.getByRole("button", { name: "Remove from group" }).click();
  dlg = await t.openDialog("Remove Annie?");
  await dlg.getByRole("button", { name: "Remove", exact: true }).click();
  await t.toast("Annie removed");
  await t.eventually(async () => (await sub()).startsWith("5 of 6 people"), "5 of 6 after removing Annie", sub);
  await t.reload();
  await t.check((await sub()).startsWith("5 of 6 people"), "Removal persists", await sub());
  await t.eq(await page.getByText("Annie", { exact: true }).count(), 0, "Annie is gone after reload");
  await t.eq(await page.getByLabel("Add someone by name").count(), 1, "Room again: the add field is back");

  // Leave rules: the only account here, so leaving deletes the group (cancel).
  const leaveHint = page.locator("#leave-hint");
  await t.check((await leaveHint.innerText()).includes("leaving deletes the group"), "Only account: leave hint says it deletes the group", await leaveHint.innerText());
  await page.getByRole("button", { name: "Leave group" }).click();
  dlg = await t.openDialog("Leave and delete Test Crew?");
  await dlg.getByRole("button", { name: "Cancel" }).click();

  // Delete by typing the name.
  await page.getByRole("button", { name: "Delete group" }).click();
  dlg = await t.openDialog("Delete group?");
  const del = dlg.getByRole("button", { name: "Delete for everyone" });
  await t.check(await del.isDisabled(), "Delete is off until the name is typed");
  await dlg.getByRole("textbox").fill("Test");
  await t.check(await del.isDisabled(), "Delete stays off for a different name");
  await dlg.getByRole("textbox").fill("Test Crew");
  await t.check(await del.isEnabled(), "Delete is on once the name matches");
  await del.click();
  await t.toast("Test Crew deleted");
  await page.waitForURL(/\/groups\/$/);
  await t.reload();
  await t.eq(await page.locator('a[href*="/group/?id="]', { hasText: "Test Crew" }).count(), 0, "Deleted group stays gone");

  // Owner of a group with other accounts can't leave before handing over.
  await page.locator('a[href*="/group/?id="]', { hasText: "Flat 4B" }).click();
  await page.waitForURL(/\/group\/\?id=/);
  await ready(page);
  await t.check(await page.getByRole("button", { name: "Leave group" }).isDisabled(), "Owner with other accounts: Leave is off");
  await t.check((await page.locator("#leave-hint").innerText()).includes("Make someone else with an account the owner first"), "Owner: hint says to hand over first");
  await page.getByRole("button", { name: "Lists for Flat 4B" }).click();
  await page.waitForURL(/\/lists\/$/);
  await ready(page);
  await t.check((await page.locator("main header p").first().innerText()).includes("Flat 4B"), "Group shortcut opens Lists for that group");
  await t.check(await pressed(page.getByRole("group", { name: "Show groups" }).getByRole("button", { name: "Flat 4B", exact: true })), "Group shortcut sets the scope");

  // Hand over Us to Kabir, then leave it.
  await t.go("/groups/");
  await page.locator('a[href*="/group/?id="]', { hasText: "Us" }).first().click();
  await page.waitForURL(/\/group\/\?id=/);
  await ready(page);
  await t.eq(await t.h1(), "Us", "Us opens");
  await page.getByRole("button", { name: "Manage Kabir" }).click();
  dlg = await t.openDialog("Kabir");
  await dlg.getByRole("button", { name: "Make owner" }).click();
  dlg = await t.openDialog("Make Kabir the owner?");
  await dlg.getByRole("button", { name: "Make owner" }).click();
  await t.toast("Kabir is now the owner");
  await t.reload();
  await t.check((await sub()).includes("Owner: Kabir"), "Ownership persists", await sub());
  await t.eq(await page.getByRole("button", { name: "Manage Kabir" }).count(), 0, "No longer owner: no member actions");
  await t.eq(await page.getByText("Group settings", { exact: true }).count(), 0, "No longer owner: no group settings");
  const leave = page.getByRole("button", { name: "Leave group" });
  await t.check(await leave.isEnabled(), "Member can leave");
  await leave.click();
  dlg = await t.openDialog("Leave Us?");
  await dlg.getByRole("button", { name: "Leave group" }).click();
  await t.toast("You left Us");
  await page.waitForURL(/\/groups\/$/);
  await t.reload();
  await t.eq(await page.locator('a[href*="/group/?id="]', { hasText: /^\s*💜?\s*Us\b/ }).count(), 0, "Left group stays gone");
  await t.eq(await page.getByRole("list", { name: "My groups" }).getByRole("listitem").count(), 2, "Two groups left (Flat 4B, Trek Crew)");
});

// ---------------------------------------------------------------------------------------------------------------
// 5. Join with the demo invite link

await flow("join", PHONE, async (t) => {
  const { page } = t;
  await t.go("/groups/?join=demo-book-club");
  let dlg = await t.openDialog("Invitation");
  await t.eventually(async () => (await dlg.innerText()).includes("Book Club"), "Invite shows the group name");
  const text = await dlg.innerText();
  await t.check(text.includes("3 of 6 people") && text.includes("You're invited to"), "Invite shows 3 of 6 people", text);
  await t.eq(await dlg.getByLabel(/Your name in this group/).inputValue(), "Riya", "Invite: name defaults to mine");
  await dlg.getByRole("button", { name: "Join", exact: true }).click();
  await t.toast("You joined Book Club");
  await page.waitForURL(/\/group\/\?id=/);
  await ready(page);
  await t.reload();
  await t.eq(await t.h1(), "Book Club", "Joined group page after reload");
  await t.check((await page.locator("main header p").first().innerText()).startsWith("4 of 6 people"), "Book Club: 4 of 6 after joining");
  await t.go("/groups/");
  await t.eq(await page.locator('a[href*="/group/?id="]', { hasText: "Book Club" }).count(), 1, "Book Club in my groups");
  await t.go("/calendar/?view=agenda");
  await t.check((await occ(page, "Book Club meet").count()) >= 1, "Book Club's events show in my calendar");

  await t.go("/groups/?join=demo-book-club");
  dlg = await t.openDialog("Invitation");
  await t.eventually(async () => (await dlg.innerText()).includes("You're already in this group."), "Second visit: already in this group", () => dlg.innerText());
  await dlg.getByRole("link", { name: "Open" }).click();
  await page.waitForURL(/\/group\/\?id=/);
  await ready(page);
  await t.eq(await t.h1(), "Book Club", "Open goes to the group");

  await t.go("/groups/?join=not-a-real-token");
  dlg = await t.openDialog("Invitation");
  await t.eventually(async () => (await dlg.innerText()).includes("This invite link doesn't work"), "Unknown token: says the link doesn't work", () => dlg.innerText());
});

// ---------------------------------------------------------------------------------------------------------------
// 6. Lists

await flow("lists", PHONE, async (t) => {
  const { page } = t;
  const T = today();
  await t.go("/lists/");
  await page.getByRole("button", { name: "New list" }).first().click();
  let dlg = await t.openDialog("New list");
  await pick(field(dlg, "Group"), "Us");
  await field(dlg, "Name").fill("Party shopping");
  await dlg.getByRole("button", { name: "Grocery", exact: true }).click();
  await dlg.getByRole("button", { name: "Create list" }).click();
  await t.toast("List created");
  await page.waitForURL(/\/lists\/\?id=/);
  await ready(page);
  await t.check((await t.h1()).includes("Party shopping"), "New list opens", await t.h1());

  for (const [item, qty] of [
    ["Chips", "3 packs"],
    ["Soda", "2 L"],
    ["Cake", "1"],
  ]) {
    await page.getByLabel("New item").fill(item);
    await page.getByLabel("Quantity").fill(qty);
    await page.getByLabel("New item").press("Enter");
    await t.eventually(async () => (await page.getByRole("checkbox", { name: `${item}, ${qty}` }).count()) === 1, `Item ${item} (${qty}) added`);
  }

  // Assign Chips to Kabir, due tomorrow.
  await page.getByRole("button", { name: /^Edit: Chips/ }).click();
  dlg = await t.openDialog("Edit item");
  await dlg.getByRole("button", { name: /Kabir/ }).click();
  await dlg.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await t.eq(await dlg.getByLabel("Due date", { exact: true }).inputValue(), addDays(T, 1), "Tomorrow fills the due date");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await t.toast("Saved");
  const chipsRow = page.locator("li", { has: page.getByRole("checkbox", { name: "Chips, 3 packs" }) });
  await t.eventually(async () => /Due tomorrow/.test(await chipsRow.innerText()) && /Assigned to Kabir/.test(await chipsRow.textContent()), "Chips shows Kabir and Due tomorrow", () => chipsRow.textContent());

  // Tick, untick, tick again, clear done.
  const soda = page.getByRole("checkbox", { name: "Soda, 2 L" });
  await soda.click();
  const doneToggle = page.getByRole("button", { name: /^Done \(\d+\)$/ });
  await t.eventually(async () => (await doneToggle.count()) === 1 && (await doneToggle.innerText()) === "Done (1)", "Ticked item moves to Done (1)");
  await t.reload();
  await doneToggle.click();
  const sodaRow = page.locator("li", { has: soda });
  await t.check((await soda.getAttribute("aria-checked")) === "true", "Tick persists");
  await t.check(/Done by you/i.test(await sodaRow.innerText()), "Done item says it was done by you", await sodaRow.innerText());
  await soda.click();
  await t.eventually(async () => (await soda.getAttribute("aria-checked")) === "false" && (await doneToggle.count()) === 0, "Untick puts it back");
  await soda.click();
  await t.eventually(async () => (await doneToggle.count()) === 1, "Ticked again");
  await page.getByRole("button", { name: "Clear done" }).click();
  await t.toast("Cleared 1 item");
  await t.eventually(async () => (await soda.count()) === 0, "Clear done removes it");

  // Delete with Undo.
  await page.getByRole("button", { name: /^Edit: Cake/ }).click();
  dlg = await t.openDialog("Edit item");
  await dlg.getByRole("button", { name: "Delete item" }).click();
  const toast = await t.toast('Deleted "Cake"');
  await t.eventually(async () => (await page.getByRole("checkbox", { name: "Cake, 1" }).count()) === 0, "Deleted item disappears");
  await toast.getByRole("button", { name: "Undo" }).click();
  await t.toast("Item restored");

  await t.reload();
  await t.eq(await page.getByRole("checkbox", { name: "Cake, 1" }).count(), 1, "Undo brings the item back (after reload)");
  await t.eq(await soda.count(), 0, "Cleared item stays gone");
  await t.check(/Due tomorrow/.test(await chipsRow.innerText()) && /Assigned to Kabir/.test(await chipsRow.textContent()), "Assignment and due date persist", await chipsRow.textContent());
  await t.go("/lists/");
  const card = page.locator('a[href*="/lists/?id="]', { hasText: "Party shopping" });
  await t.check((await card.innerText()).includes("2 open"), "Lists index: 2 open", await card.innerText());
  await card.click();
  await page.waitForURL(/\/lists\/\?id=/);
  await ready(page);

  // Rename and delete.
  await page.getByRole("button", { name: "List options" }).click();
  dlg = await t.openDialog("Edit list");
  await field(dlg, "Name").fill("Party run");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await t.toast("List saved");
  await t.reload();
  await t.check((await t.h1()).includes("Party run"), "Rename persists", await t.h1());
  await page.getByRole("button", { name: "List options" }).click();
  dlg = await t.openDialog("Edit list");
  await dlg.getByRole("button", { name: "Delete list" }).click();
  await t.toast("List deleted");
  await page.waitForURL(/\/lists\/$/);
  await t.reload();
  await t.eq(await page.locator('a[href*="/lists/?id="]', { hasText: "Party run" }).count(), 0, "Deleted list stays gone");
});

// ---------------------------------------------------------------------------------------------------------------
// 7. Together: goals, milestones, find a time

await flow("together", PHONE, async (t) => {
  const { page } = t;
  const T = today();
  await t.go("/together/?tab=goals");
  const goalCard = (title) => page.locator("li", { has: page.getByRole("heading", { name: title, exact: true }) });

  // New goal, then Plan one for it.
  await page.getByRole("button", { name: "New goal" }).first().click();
  let dlg = await t.openDialog("New goal");
  await pick(field(dlg, "Group"), "Us");
  await field(dlg, "Goal").fill("Game night");
  await dlg.getByRole("button", { name: "One more" }).click();
  await t.eq(await dlg.getByLabel("Times per period").inputValue(), "3", "Goal target 3");
  await dlg.getByRole("button", { name: "Add goal" }).click();
  await t.toast("Goal added");
  await t.eventually(async () => (await goalCard("Game night").innerText()).includes("0 of 3 planned · 0 done"), "New goal: 0 of 3 planned", () => goalCard("Game night").innerText());

  const planOne = async (title) => {
    await goalCard(title).getByRole("button", { name: "Plan one" }).click();
    const d = await t.openDialog("New event");
    const f = eventForm(d);
    await t.eq(await f.title.inputValue(), title, `Plan one (${title}): title`);
    await t.check(await pressed(f.plan), `Plan one (${title}): kind Plan`);
    await t.check((await selectedText(f.goal)).endsWith(title), `Plan one (${title}): counts toward the goal`, await selectedText(f.goal).catch(() => "no goal field"));
    const starts = await f.starts.inputValue();
    await t.check(dow(starts.slice(0, 10)) === 5 && starts.endsWith("T19:00"), `Plan one (${title}): next Friday 7 pm`, starts);
    await d.getByRole("button", { name: "Add event" }).click();
    await t.toast("Event added");
    await d.waitFor({ state: "hidden" });
    return starts.slice(0, 10);
  };
  const planned = await planOne("Game night");
  t.log("Plan one date:", planned);
  const sameMonth = planned.slice(0, 7) === T.slice(0, 7);
  await t.check(sameMonth, "Plan one picks a date inside the goal's period", `planned ${planned}, today ${T}`);
  await t.eventually(async () => (await goalCard("Game night").innerText()).includes("1 of 3 planned"), "Plan one raises the goal's progress", () => goalCard("Game night").innerText());
  const trekBefore = await goalCard("Trek").innerText();
  await planOne("Trek");
  await t.reload();
  await t.check((await goalCard("Game night").innerText()).includes("1 of 3 planned"), "Goal progress persists", await goalCard("Game night").innerText());
  const trekAfter = await goalCard("Trek").innerText();
  await t.check(trekBefore.includes("0 of 1 planned") && trekAfter.includes("Goal met"), "Trek goal: 0 of 1 -> Goal met", `${trekBefore} | ${trekAfter}`);

  // Birthday with the year: label "Dev's birthday · turns N" and a countdown.
  await page.getByRole("tab", { name: "Milestones" }).click();
  await page.getByRole("button", { name: "New milestone" }).first().click();
  dlg = await t.openDialog("New milestone");
  await pick(field(dlg, "Group"), "Flat 4B");
  await t.check(await pressed(dlg.getByRole("button", { name: "Birthday", exact: true })), "Milestone kind defaults to Birthday");
  await dlg.getByRole("button", { name: /\bDev\b/ }).click();
  const next = addDays(T, 20);
  const born = `${Number(next.slice(0, 4)) - 25}${next.slice(4)}`;
  await field(dlg, "Date").fill(born);
  await t.check(await dlg.getByRole("switch", { name: /I know the year/ }).isChecked(), "'I know the year' is on");
  await dlg.getByRole("button", { name: "Add milestone" }).click();
  await t.toast("Milestone added");
  await t.reload();
  const row = page.getByRole("button", { name: /Dev's birthday/ });
  await t.eventually(async () => (await row.count()) === 1, "Birthday shows after reload");
  const rowText = await row.innerText();
  await t.check(rowText.includes("Dev's birthday · turns 25"), "Birthday label: turns 25", rowText);
  await t.check(rowText.includes("in 20 days"), "Birthday countdown: in 20 days", rowText);
  await t.check(rowText.includes(fmtDate(next, { year: next.slice(0, 4) !== T.slice(0, 4) })), "Birthday shows its next date", rowText);
  await t.go(`/calendar/?view=agenda&date=${T}`);
  await t.eq(await occ(page, "Dev's birthday · turns 25").count(), 1, "Birthday shows in the calendar on its day");
  await t.go("/");
  const coming = page.locator('section[aria-labelledby="milestones"]');
  await t.check((await coming.innerText()).includes("Dev's birthday · turns 25"), "Home: birthday in Coming up", await coming.innerText());
  await t.go("/together/?tab=milestones");

  // Find a time in Us -> best time -> plan -> it's busy now.
  await page.getByRole("tab", { name: "Find a time" }).click();
  const chooseUs = () => page.getByRole("group", { name: "Group", exact: true }).getByRole("button", { name: "Us", exact: true }).click();
  await chooseUs();
  const best = page.getByRole("button", { name: /^Plan it: / });
  await t.eventually(async () => (await best.count()) === 1, "Find a time: a best time is offered");
  const bestLabel = (await best.getAttribute("aria-label")).replace(/^Plan it: /, "");
  const slot = parseSlot(bestLabel, T);
  t.log("best time:", bestLabel, slot && `${slot.start.toString()} -> ${slot.end.toString()}`);
  if (!(await t.check(slot, "Best time label can be read", bestLabel))) return;
  await t.check(slot.everyone, "Best time: everyone free", bestLabel);
  await best.click();
  dlg = await t.openDialog("New event");
  const f = eventForm(dlg);
  const starts = await f.starts.inputValue();
  const ends = await f.ends.inputValue();
  await t.eq(localDate(starts).getTime(), slot.start.getTime(), `Draft starts at the best time (${bestLabel})`);
  await t.eq(localDate(ends).getTime(), slot.end.getTime(), "Draft ends at the end of the best time");
  await t.check((await selectedText(f.group)).endsWith("Us"), "Draft is in Us");
  await t.check(await pressed(f.plan), "Draft is a Plan");
  await t.check((await pressed(f.everyone)) || ((await pressed(f.member("Riya"))) && (await pressed(f.member("Kabir")))), "Draft: the free people take part");
  await f.title.fill("Coffee walk");
  await dlg.getByRole("button", { name: "Add event" }).click();
  await t.toast("Event added");

  await t.go(`/calendar/?date=${slot.day}&view=day`);
  await t.eventually(async () => (await occ(page, "Coffee walk").count()) === 1, "The planned time shows in the calendar");

  await t.go("/together/?tab=find");
  await chooseUs();
  await t.eventually(async () => (await best.count()) === 1, "Find a time again: results");
  const labels = [
    (await best.getAttribute("aria-label")).replace(/^Plan it: /, ""),
    ...(await page.locator("section button[aria-describedby]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))),
  ];
  t.log("after planning, best:", labels[0], `(${labels.length} results)`, labels.slice(1, 6));
  const clash = labels.map((l) => [l, parseSlot(l, T)]).filter(([, s]) => s && s.everyone && s.start < slot.end && s.end > slot.start);
  await t.check(clash.length === 0, "Find a time no longer offers the planned slot as everyone free", clash.map(([l]) => l).join(" | "));
  await t.check(labels[0] !== bestLabel, "The best time moved on", labels[0]);

  // Longer: every result is 2 hours.
  await page.getByRole("group", { name: "How long" }).getByRole("button", { name: "2 h", exact: true }).click();
  await t.eventually(async () => {
    const s = parseSlot((await best.getAttribute("aria-label")).replace(/^Plan it: /, ""), T);
    return s && s.end - s.start === 2 * 3600_000;
  }, "2 h: the best time is 2 hours long", async () => best.getAttribute("aria-label"));
});

// ---------------------------------------------------------------------------------------------------------------
// 8. Settings

await flow("settings", PHONE, async (t) => {
  const { page } = t;
  const T = today();
  await t.go("/settings/");
  await page.getByLabel("Your name").fill("Riya Kapoor");
  await page.getByRole("group", { name: "Weeks start on" }).getByRole("button", { name: "Sunday" }).click();
  await page.getByRole("group", { name: "Time format" }).getByRole("button", { name: /24-hour/ }).click();
  const rem = page.getByRole("group", { name: "Reminders for new events" });
  await rem.getByRole("button", { name: "1 h before", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await t.toast("Settings saved");

  await t.reload();
  await t.eq(await page.getByLabel("Your name").inputValue(), "Riya Kapoor", "Name persists");
  await t.check(await pressed(page.getByRole("group", { name: "Weeks start on" }).getByRole("button", { name: "Sunday" })), "Week start persists");
  await t.check(await pressed(page.getByRole("group", { name: "Time format" }).getByRole("button", { name: /24-hour/ })), "Time format persists");
  await t.check((await pressed(rem.getByRole("button", { name: "30 min before", exact: true }))) && (await pressed(rem.getByRole("button", { name: "1 h before", exact: true }))), "Default reminders persist");
  await t.check((await page.getByRole("link", { name: "Settings (Riya Kapoor)" }).count()) === 1, "Top bar uses the new name");

  // Weeks start on Sunday.
  await t.go(`/calendar/?view=month&date=${T}`);
  const headers = await page.evaluate(() => {
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const row = [...document.querySelectorAll("main div")].find((d) => d.children.length === 7 && [...d.children].every((c) => names.includes(c.textContent.trim())));
    return row ? [...row.children].map((c) => c.textContent.trim()) : [];
  });
  await t.eq(headers.join(" "), "Sun Mon Tue Wed Thu Fri Sat", "Month headers start on Sunday");
  const firstCell = await page.getByRole("button", { name: / Open day\.$/ }).first().getAttribute("aria-label");
  await t.check(firstCell.startsWith("Sun "), "Month grid starts on a Sunday", firstCell);
  await t.go(`/calendar/?view=week&date=${T}`);
  const firstHead = page.getByRole("button", { name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d+ \w+ \d{4}(, today)?\..* Open day\.$/ }).first();
  await t.check((await firstHead.getAttribute("aria-label")).startsWith(fmtDate(startOfWeek(T, 0), { year: true })), "Week view starts on Sunday", await firstHead.getAttribute("aria-label"));

  // 24-hour times.
  await t.go(`/calendar/?view=agenda&date=${T}`);
  const agenda = await page.locator("main").innerText();
  await t.check(agenda.includes("19:30 – 22:30"), "24-hour: Date night shows 19:30 – 22:30");
  await t.check(!/\b\d{1,2}(:\d{2})?\s?(am|pm)\b/.test(agenda), "24-hour: no am/pm left in the agenda", (agenda.match(/.{0,30}\b\d{1,2}(:\d{2})?\s?(am|pm)\b.{0,10}/) ?? [""])[0]);

  // New events start with the default reminders.
  await page.locator("button.fixed[aria-label='New event']").click();
  const dlg = await t.openDialog("New event");
  const remFs = dlg.locator("fieldset", { hasText: "Reminders" });
  await t.check((await pressed(remFs.getByRole("button", { name: "30 min before" }))) && (await pressed(remFs.getByRole("button", { name: "1 h before" }))), "New event starts with the default reminders");
  await t.check(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(await eventForm(dlg).starts.inputValue()), "New event start uses a whole hour");
  await page.keyboard.press("Escape");

  // Import a small .ics file.
  const d1 = addDays(T, 3);
  const d2 = addDays(T, 4);
  const utc = (d, hhmm) => new Date(`${d}T${hhmm}:00`).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Groupy QA//EN",
    "BEGIN:VEVENT",
    "UID:qa-flight@groupy.test",
    "DTSTAMP:20261201T000000Z",
    `DTSTART:${utc(d1, "10:00")}`,
    `DTEND:${utc(d1, "11:30")}`,
    "SUMMARY:QA Flight",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:qa-holiday@groupy.test",
    "DTSTAMP:20261201T000000Z",
    `DTSTART;VALUE=DATE:${d2.replace(/-/g, "")}`,
    `DTEND;VALUE=DATE:${addDays(d2, 1).replace(/-/g, "")}`,
    "SUMMARY:QA Holiday",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const file = join(scratch, "QA Trips.ics");
  await writeFile(file, ics);
  await t.go("/settings/");
  await page.locator('input[type="file"]').setInputFiles(file);
  await t.toast('Imported 2 events from "QA Trips"');
  const source = page.locator("li", { has: page.getByRole("switch", { name: "Show QA Trips" }) });
  await t.eventually(async () => (await source.count()) === 1 && (await source.innerText()).includes("2 events"), "Imported calendar is listed with 2 events");
  await t.go(`/calendar/?view=agenda&date=${T}`);
  await t.eq(await occ(page, "QA Flight").count(), 1, "Imported timed event shows in the calendar");
  await t.eq(await occ(page, "QA Holiday").count(), 1, "Imported all-day event shows in the calendar");
  await t.check(((await occ(page, "QA Flight").getAttribute("aria-label")) ?? "").includes("10:00 – 11:30"), "Imported event at its local time (24-hour)", await occ(page, "QA Flight").getAttribute("aria-label"));

  // Turn the calendar off.
  await t.go("/settings/");
  await page.getByRole("switch", { name: "Show QA Trips" }).uncheck();
  await t.toast("QA Trips hidden");
  await t.reload();
  await t.check(!(await page.getByRole("switch", { name: "Show QA Trips" }).isChecked()), "Calendar stays off after reload");
  await t.go(`/calendar/?view=agenda&date=${T}`);
  await t.eq(await occ(page, "QA Flight").count() + (await occ(page, "QA Holiday").count()), 0, "A calendar that's off doesn't show");

  // Reset the demo.
  await t.go("/settings/");
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await t.toast("Demo data reset");
  await t.reload();
  await t.eq(await page.getByLabel("Your name").inputValue(), "Riya", "Reset: name back to Riya");
  await t.eq(await page.getByRole("switch", { name: "Show QA Trips" }).count(), 0, "Reset: imported calendar gone");
  await t.check(await pressed(page.getByRole("group", { name: "Weeks start on" }).getByRole("button", { name: "Monday" })), "Reset: week starts Monday again");
  await t.check(await pressed(page.getByRole("group", { name: "Time format" }).getByRole("button", { name: /12-hour/ })), "Reset: 12-hour again");
});

// ---------------------------------------------------------------------------------------------------------------
// 9. Keyboard and headings

await flow("keyboard", PHONE, async (t) => {
  const { page } = t;
  const inDialog = () =>
    page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"]')].pop();
      return !!d && d.contains(document.activeElement);
    });
  const where = () => page.evaluate(() => (document.activeElement ? `${document.activeElement.tagName} "${document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent?.trim().slice(0, 40)}"` : "none"));

  const trap = async (label) => {
    await t.check(await inDialog(), `${label}: focus moves into the sheet`, await where());
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let i = 0; i < 45; i++) {
        await page.keyboard.press(key);
        if (!(await inDialog())) {
          await t.check(false, `${label}: ${key} keeps focus inside the sheet`, `left the sheet after ${i + 1} presses, focus on ${await where()}`);
          break;
        }
      }
    }
  };

  // View mode, opened from the agenda with the keyboard.
  await t.go("/calendar/?view=agenda");
  const lunch = occ(page, "Sunday lunch with Kabir's parents").first();
  await lunch.focus();
  await page.keyboard.press("Enter");
  await t.openDialog("Event");
  await trap("Event sheet (view)");
  await page.keyboard.press("Escape");
  await t.eventually(async () => (await page.getByRole("dialog").count()) === 0, "Escape closes the event sheet");
  await t.eventually(async () => ((await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "")) || "").startsWith("Sunday lunch"), "Focus goes back to the event after Escape", where);

  // Edit mode (new event) from the + button.
  const fab = page.locator("button.fixed[aria-label='New event']");
  await fab.focus();
  await page.keyboard.press("Enter");
  const dlg = await t.openDialog("New event");
  await t.check(await eventForm(dlg).title.evaluate((e) => e === document.activeElement), "New event: focus starts in Title", await where());
  await trap("Event sheet (new)");
  await page.keyboard.press("Escape");
  await t.eventually(async () => (await page.getByRole("dialog").count()) === 0, "Escape closes the new event sheet");
  await t.eventually(async () => (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "New event", "Focus goes back to + after Escape", where);

  // Exactly one h1 per page (and per state).
  await t.go("/groups/");
  const groupHref = await page.locator('a[href*="/group/?id="]').first().getAttribute("href");
  await t.go("/lists/");
  const listHref = await page.locator('a[href*="/lists/?id="]').first().getAttribute("href");
  const pages = [
    "/",
    "/calendar/?view=month",
    "/calendar/?view=week",
    "/calendar/?view=day",
    "/calendar/?view=agenda",
    "/lists/",
    listHref,
    "/together/?tab=goals",
    "/together/?tab=milestones",
    "/together/?tab=find",
    "/groups/",
    "/groups/?join=demo-book-club",
    groupHref,
    "/settings/",
    "/group/?id=no-such-group",
    "/lists/?id=no-such-list",
  ];
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    for (const path of pages) {
      await t.go(path);
      const h1s = await page.locator("h1").allInnerTexts();
      await t.check(h1s.length === 1, `Exactly one h1 on ${path} (${viewport.width}px)`, `found ${h1s.length}: ${JSON.stringify(h1s)}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------

await browser.close();
server.close();
await rm(scratch, { recursive: true, force: true });

console.log(`\n${passed.length} flow(s) passed: ${passed.join(", ") || "none"}`);
if (failures.length) {
  console.log(`\n${failures.length} FAILURE(S):`);
  for (const f of failures) console.log(`- [${f.flow}] ${f.what}${f.detail ? `\n    ${String(f.detail).replace(/\n/g, "\n    ")}` : ""}${f.shot ? `\n    screenshot: ${f.shot}` : ""}`);
  process.exitCode = 1;
} else {
  console.log("All flows passed with no console or page errors.");
}
