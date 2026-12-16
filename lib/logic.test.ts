// Pure logic: recur, agenda, goals, milestones, reminders, people, dates. Run: npm test (TZ=Asia/Kolkata).
// Times are built with local constructors so the expectations hold in any zone; DST cases live in dst.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOccurrences, byDay, DEFAULT_AGENDA, layoutDay } from "./agenda.ts";
import { addDays, addMonths, at, diffDays, dow, fmtDate, fmtDay, fmtRange, fmtTime, isYmd, minutesLabel, monthGrid, relative, startOfWeek, weekdayHeaders, ymd } from "./dates.ts";
import { goalProgress, periodRange } from "./goals.ts";
import { countdownLabel, milestoneDates, milestoneLabel, nextOccurrence } from "./milestones.ts";
import { attendeesOf, eventColor, initials, isMine, membersOf, myMember, pickColor, uniqueName } from "./people.ts";
import { durationMs, firstInstance, instances, repeatLabel, type Recurring } from "./recur.ts";
import { planNotifications } from "./reminders.ts";
import { DEFAULT_SETTINGS, type BusyBlock, type CalendarSource, type Data, type ExternalEvent, type GEvent, type Goal, type Group, type ListItem, type Member, type Milestone, type Occurrence } from "./types.ts";

// ---------------------------------------------------------------------------------------------------------------
// Fixtures

const iso = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).toISOString();
const local = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const STAMP = { created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" };
/** Tue 15 Dec 2026, 10:00 local. */
const NOW = local(2026, 12, 15, 10, 0);

const group = (id: string, name: string, color: string): Group => ({ id, name, emoji: "", color, created_by: "u-me", invite_token: `t-${id}`, invite_enabled: true, ...STAMP });
const member = (id: string, group_id: string, user_id: string | null, display_name: string, color: string, joined: number): Member => ({
  id,
  group_id,
  user_id,
  display_name,
  color,
  role: user_id === "u-me" ? "owner" : "member",
  share_mode: "details",
  joined_at: `2026-01-0${joined}T00:00:00.000Z`,
  ...STAMP,
});
function ev(p: Partial<GEvent> & { id: string }): GEvent {
  return {
    group_id: "g1",
    created_by: "u-me",
    title: p.id,
    notes: "",
    location: "",
    all_day: false,
    start_at: iso(2026, 12, 16, 19),
    end_at: iso(2026, 12, 16, 20),
    repeat: "none",
    repeat_until: null,
    skip_dates: [],
    attendees: [],
    kind: "event",
    goal_id: null,
    reminders: [],
    ...STAMP,
    ...p,
  };
}
const goal = (p: Partial<Goal> & { id: string }): Goal => ({ group_id: "g2", title: "Date night", emoji: "", target: 4, period: "month", active: true, ...STAMP, ...p });
const milestone = (p: Partial<Milestone> & { id: string }): Milestone => ({ group_id: "g1", member_id: null, title: p.id, kind: "other", date: "2000-12-20", year_known: false, remind_days: [], ...STAMP, ...p });
const item = (p: Partial<ListItem> & { id: string }): ListItem => ({ list_id: "l1", group_id: "g1", text: p.id, qty: "", done: false, done_by: null, done_at: null, assignee: null, due_date: null, sort: 0, created_by: "u-me", ...STAMP, ...p });

function data(over: Partial<Data> = {}): Data {
  return {
    me: { user_id: "u-me", email: "riya@example.com", profile: { user_id: "u-me", display_name: "Riya", emoji: "", settings: { ...DEFAULT_SETTINGS }, updated_at: STAMP.updated_at } },
    groups: [group("g1", "Flat 4B", "#34d399"), group("g2", "Us", "#f472b6")],
    members: [
      member("m-dev", "g1", "u-dev", "Dev", "#fbbf24", 3),
      member("m-riya", "g1", "u-me", "Riya", "#60a5fa", 1),
      member("m-asha", "g1", "u-asha", "Asha", "#f472b6", 2),
      member("m-kid", "g1", null, "Tara", "#a3e635", 4),
      member("m-riya2", "g2", "u-me", "Riya", "#60a5fa", 1),
      member("m-kabir", "g2", "u-kabir", "Kabir", "#fb923c", 2),
    ],
    events: [],
    lists: [{ id: "l1", group_id: "g1", name: "Chores", emoji: "", kind: "todo", sort: 0, ...STAMP }],
    items: [],
    goals: [],
    milestones: [],
    sources: [],
    external: [],
    ...over,
  };
}

const R = (p: Partial<Recurring>): Recurring => ({ all_day: false, start_at: iso(2026, 12, 16, 19), end_at: iso(2026, 12, 16, 20), repeat: "none", repeat_until: null, skip_dates: [], ...p });
const dates = (list: { date: string }[]) => list.map((i) => i.date);

// ---------------------------------------------------------------------------------------------------------------
// recur

test("recur: a single event appears only when it overlaps the range", () => {
  const e = R({});
  assert.deepEqual(dates(instances(e, local(2026, 12, 16), local(2026, 12, 17))), ["2026-12-16"]);
  assert.deepEqual(instances(e, local(2026, 12, 16, 20), local(2026, 12, 17)), [], "end is exclusive");
  assert.deepEqual(instances(e, local(2026, 12, 15), local(2026, 12, 16, 19)), [], "range end is exclusive");
  const one = instances(e, local(2026, 12, 1), local(2027, 1, 1))[0];
  assert.equal(one.start.getTime(), local(2026, 12, 16, 19).getTime());
  assert.equal(one.end.getTime(), local(2026, 12, 16, 20).getTime());
});

test("recur: daily, weekly and every 2 weeks step from the first day; until is inclusive", () => {
  const daily = R({ repeat: "daily", repeat_until: "2026-12-19" });
  assert.deepEqual(dates(instances(daily, local(2026, 12, 1), local(2027, 1, 1))), ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"]);
  const weekly = R({ repeat: "weekly" });
  assert.deepEqual(dates(instances(weekly, local(2026, 12, 10), local(2027, 1, 7))), ["2026-12-16", "2026-12-23", "2026-12-30", "2027-01-06"]);
  const biweekly = R({ repeat: "biweekly" });
  assert.deepEqual(dates(instances(biweekly, local(2026, 12, 10), local(2027, 1, 31))), ["2026-12-16", "2026-12-30", "2027-01-13", "2027-01-27"]);
  for (const i of instances(weekly, local(2026, 12, 10), local(2027, 3, 1))) {
    assert.equal(i.start.getHours(), 19);
    assert.equal(i.end.getTime() - i.start.getTime(), 3_600_000);
  }
});

test("recur: monthly skips months without the day; yearly Feb 29 only in leap years", () => {
  const monthly = R({ all_day: true, start_at: "2026-01-31", end_at: "2026-01-31", repeat: "monthly" });
  assert.deepEqual(dates(instances(monthly, local(2026, 1, 1), local(2027, 1, 1))), ["2026-01-31", "2026-03-31", "2026-05-31", "2026-07-31", "2026-08-31", "2026-10-31", "2026-12-31"]);
  const the15th = R({ start_at: iso(2026, 11, 15, 9), end_at: iso(2026, 11, 15, 10), repeat: "monthly" });
  assert.deepEqual(dates(instances(the15th, local(2027, 1, 1), local(2027, 4, 1))), ["2027-01-15", "2027-02-15", "2027-03-15"]);
  const leap = R({ start_at: iso(2024, 2, 29, 8), end_at: iso(2024, 2, 29, 9), repeat: "yearly" });
  assert.deepEqual(dates(instances(leap, local(2024, 1, 1), local(2033, 1, 1))), ["2024-02-29", "2028-02-29", "2032-02-29"]);
  const bday = R({ all_day: true, start_at: "2020-12-20", end_at: "2020-12-20", repeat: "yearly" });
  assert.deepEqual(dates(instances(bday, local(2026, 1, 1), local(2028, 12, 31))), ["2026-12-20", "2027-12-20", "2028-12-20"]);
});

test("recur: skip_dates remove instances by local start day", () => {
  const e = R({ repeat: "weekly", skip_dates: ["2026-12-23", "not-a-date"] });
  assert.deepEqual(dates(instances(e, local(2026, 12, 1), local(2027, 1, 1))), ["2026-12-16", "2026-12-30"]);
});

test("recur: items that started before the range are included (multi-day timed and all-day)", () => {
  const late = R({ start_at: iso(2026, 12, 18, 22), end_at: iso(2026, 12, 19, 2), repeat: "weekly" });
  const got = instances(late, local(2026, 12, 19), local(2026, 12, 20));
  assert.deepEqual(dates(got), ["2026-12-18"], "Friday night spilling into Saturday shows on Saturday");
  const trip = R({ all_day: true, start_at: "2026-12-13", end_at: "2026-12-16", repeat: "none" });
  const t = instances(trip, local(2026, 12, 15), local(2026, 12, 16));
  assert.equal(t.length, 1);
  assert.equal(t[0].end.getTime(), local(2026, 12, 17).getTime(), "all-day end is midnight after the last day");
  const weekend = R({ all_day: true, start_at: "2026-12-05", end_at: "2026-12-06", repeat: "weekly" });
  assert.deepEqual(dates(instances(weekend, local(2026, 12, 13), local(2026, 12, 14))), ["2026-12-12"]);
});

test("recur: far ranges are fast and exact", () => {
  const daily = R({ start_at: iso(2000, 1, 3, 7, 30), end_at: iso(2000, 1, 3, 8), repeat: "daily" });
  const weekly = R({ start_at: iso(1990, 1, 5, 19), end_at: iso(1990, 1, 5, 21), repeat: "weekly" });
  const t0 = performance.now();
  let got: ReturnType<typeof instances> = [];
  for (let i = 0; i < 200; i++) got = instances(daily, local(2026, 12, 14), local(2026, 12, 21));
  const w = instances(weekly, local(2026, 12, 1), local(2027, 1, 1));
  const ms = performance.now() - t0;
  assert.deepEqual(dates(got), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
  assert.ok(got.every((i) => i.start.getHours() === 7 && i.start.getMinutes() === 30));
  assert.deepEqual(dates(w), ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"]);
  assert.ok(ms < 500, `took ${ms} ms`);
  const monthly = R({ start_at: iso(1970, 1, 31, 9), end_at: iso(1970, 1, 31, 10), repeat: "monthly" });
  assert.deepEqual(dates(instances(monthly, local(2027, 1, 1), local(2027, 6, 1))), ["2027-01-31", "2027-03-31", "2027-05-31"]);
});

test("recur: limit and bad input never throw", () => {
  const daily = R({ repeat: "daily" });
  assert.equal(instances(daily, local(2026, 1, 1), local(2036, 1, 1), 25).length, 25);
  assert.equal(instances(daily, local(2026, 1, 1), local(2126, 1, 1)).length, 1000, "default limit");
  const backwards = R({ start_at: iso(2026, 12, 16, 19), end_at: iso(2026, 12, 16, 18), repeat: "daily" });
  const b = instances(backwards, local(2026, 12, 1), local(2027, 1, 1));
  assert.equal(b.length, 1, "ill-formed: a single instance");
  assert.equal(b[0].end.getTime(), b[0].start.getTime(), "of zero length");
  assert.deepEqual(instances(R({ start_at: "garbage" }), local(2026, 1, 1), local(2027, 1, 1)), []);
  assert.deepEqual(instances(R({}), local(2027, 1, 1), local(2026, 1, 1)), [], "from after to");
  assert.deepEqual(instances(R({}), new Date(NaN), local(2026, 1, 1)), []);
  assert.deepEqual(instances(R({ repeat: "hourly" as never }), local(2026, 12, 1), local(2027, 1, 1)).length, 1, "unknown repeat = once");
  assert.deepEqual(instances(null as never, local(2026, 12, 1), local(2027, 1, 1)), []);
  const allDayBad = R({ all_day: true, start_at: "2026-12-16", end_at: "2026-12-10", repeat: "weekly" });
  assert.equal(instances(allDayBad, local(2026, 12, 1), local(2027, 1, 1)).length, 1);
});

test("recur: first instance, duration and repeat labels", () => {
  const e = R({ repeat: "weekly", start_at: iso(2026, 12, 18, 19), end_at: iso(2026, 12, 18, 21, 30), repeat_until: "2026-12-31" });
  const f = firstInstance(e);
  assert.equal(f.date, "2026-12-18");
  assert.equal(durationMs(e), 2.5 * 3_600_000);
  assert.equal(durationMs(R({ all_day: true, start_at: "2026-12-20", end_at: "2026-12-22" })), 3 * 86_400_000);
  assert.equal(repeatLabel(e), "Every week on Fri until 31 Dec");
  assert.equal(repeatLabel(R({ repeat: "monthly", start_at: iso(2026, 12, 15, 9), end_at: iso(2026, 12, 15, 10) })), "Every month on the 15th");
  assert.equal(repeatLabel(R({ repeat: "monthly", all_day: true, start_at: "2026-12-01", end_at: "2026-12-01" })), "Every month on the 1st");
  assert.equal(repeatLabel(R({ repeat: "monthly", all_day: true, start_at: "2026-12-22", end_at: "2026-12-22" })), "Every month on the 22nd");
  assert.equal(repeatLabel(R({ repeat: "biweekly", start_at: iso(2026, 12, 16, 19) })), "Every 2 weeks on Wed");
  assert.equal(repeatLabel(R({ repeat: "daily", repeat_until: "2027-01-10" })), "Every day until 10 Jan 2027");
  assert.equal(repeatLabel(R({ repeat: "yearly", all_day: true, start_at: "2026-02-14", end_at: "2026-02-14" })), "Every year on 14 Feb");
  assert.equal(repeatLabel(R({})), "");
  assert.equal(firstInstance(R({ start_at: "nope" })).date, "");
});

// ---------------------------------------------------------------------------------------------------------------
// agenda

const busyBlock = (p: Partial<BusyBlock>): BusyBlock => ({ group_id: "g1", member_id: "m-asha", all_day: false, start_at: iso(2026, 12, 16, 9), end_at: iso(2026, 12, 16, 17), title: null, source: "calendar", ...p });
const source = (p: Partial<CalendarSource> & { id: string }): CalendarSource => ({ user_id: "u-me", name: "Work", kind: "file", url: null, color: "#22d3ee", enabled: true, last_synced_at: null, last_error: null, ...STAMP, ...p });
const external = (p: Partial<ExternalEvent> & { id: string }): ExternalEvent => ({ user_id: "u-me", source_id: "s1", uid: p.id, title: "Standup", all_day: false, start_at: iso(2026, 12, 16, 10), end_at: iso(2026, 12, 16, 10, 30), ...STAMP, ...p });

function agendaData(): Data {
  return data({
    events: [
      ev({ id: "dinner", title: "House dinner", start_at: iso(2026, 12, 16, 20), end_at: iso(2026, 12, 16, 22) }),
      ev({ id: "chores", title: "Cleaning", group_id: "g1", attendees: ["m-dev"], start_at: iso(2026, 12, 16, 8), end_at: iso(2026, 12, 16, 9) }),
      ev({ id: "date", title: "Date night", group_id: "g2", start_at: iso(2026, 12, 18, 19), end_at: iso(2026, 12, 18, 22), repeat: "weekly", kind: "plan" }),
      ev({ id: "gym", title: "Gym", group_id: null, start_at: iso(2026, 12, 16, 7), end_at: iso(2026, 12, 16, 8) }),
      ev({ id: "other-gym", title: "Not mine", group_id: null, created_by: "u-asha" }),
      ev({ id: "stale", title: "Old group", group_id: "g-gone" }),
      ev({ id: "rent", title: "Rent due", all_day: true, start_at: "2026-12-16", end_at: "2026-12-16" }),
    ],
    sources: [source({ id: "s1" }), source({ id: "s2", enabled: false, color: "#a3e635" })],
    external: [external({ id: "x1" }), external({ id: "x2", source_id: "s2" }), external({ id: "x3", source_id: "gone" })],
    milestones: [milestone({ id: "asha-bday", kind: "birthday", member_id: "m-asha", date: "1998-12-16", year_known: true }), milestone({ id: "anniv", group_id: "g2", kind: "anniversary", title: "Us", date: "2021-12-17", year_known: true })],
  });
}

test("agenda: every source, coloured and sorted (all-day first, then time, then title)", () => {
  const d = agendaData();
  const busy = [busyBlock({}), busyBlock({ member_id: "m-dev", title: "Class", start_at: iso(2026, 12, 16, 9), end_at: iso(2026, 12, 16, 11) })];
  const occ = buildOccurrences(d, busy, local(2026, 12, 16), local(2026, 12, 17));
  assert.deepEqual(
    occ.map((o) => `${o.source}:${o.title}`),
    ["milestone:Asha's birthday · turns 28", "event:Rent due", "event:Gym", "event:Cleaning", "busy:Busy", "busy:Class", "external:Standup", "event:House dinner"],
  );
  const by = (title: string) => occ.find((o) => o.title === title)!;
  assert.equal(by("Gym").group_id, null);
  assert.equal(by("Gym").color, "#a78bfa", "Just me uses the accent violet");
  assert.equal(by("Cleaning").color, "#fbbf24", "single attendee's colour");
  assert.equal(by("House dinner").color, "#34d399", "group colour");
  assert.equal(by("Standup").color, "#22d3ee", "source colour");
  assert.equal(by("Busy").color, "#f472b6", "member colour");
  assert.equal(by("Asha's birthday · turns 28").color, "#34d399");
  assert.equal(by("Asha's birthday · turns 28").all_day, true);
  assert.equal(by("House dinner").key, "event:dinner:2026-12-16");
  assert.equal(by("Standup").key, "external:x1:2026-12-16");
  assert.equal(by("Busy").key, `busy:m-asha:${iso(2026, 12, 16, 9)}`);
  assert.equal(by("Asha's birthday · turns 28").key, "milestone:asha-bday:2026-12-16");
  assert.ok(!occ.some((o) => ["Not mine", "Old group"].includes(o.title)), "others' personal events and old groups are hidden");
  assert.ok(!occ.some((o) => o.external?.id === "x2" || o.external?.id === "x3"), "disabled or removed sources are hidden");
  assert.equal(new Set(occ.map((o) => o.key)).size, occ.length);
});

test("agenda: scope, layers and member filter", () => {
  const d = agendaData();
  const busy = [busyBlock({}), busyBlock({ member_id: "m-dev", title: "Class" }), busyBlock({ group_id: "g2", member_id: "m-kabir" })];
  const week = (o: Partial<typeof DEFAULT_AGENDA>) => buildOccurrences(d, busy, local(2026, 12, 14), local(2026, 12, 21), { ...DEFAULT_AGENDA, ...o });
  const us = week({ groups: ["g2"] });
  assert.deepEqual([...new Set(us.map((o) => o.title))].sort(), ["Busy", "Date night", "Gym", "Standup", "Us · 5 years"]);
  assert.ok(us.filter((o) => o.source === "busy").every((o) => o.busy?.member_id === "m-kabir"));
  const bare = week({ groups: ["g2"], includePersonal: false, includeExternal: false, includeMilestones: false, includeBusy: false });
  assert.deepEqual(bare.map((o) => o.title), ["Date night"]);
  const devOnly = week({ groups: ["g1"], members: ["m-dev"] });
  assert.deepEqual(
    devOnly.filter((o) => o.source === "event" && o.group_id).map((o) => o.title),
    ["Rent due", "Cleaning", "House dinner"],
    "Dev attends everyone-events and his own",
  );
  assert.deepEqual(devOnly.filter((o) => o.source === "busy").map((o) => o.title), ["Class"]);
  const ashaOnly = week({ groups: ["g1"], members: ["m-asha"] });
  assert.ok(!ashaOnly.some((o) => o.title === "Cleaning"), "Cleaning is Dev's only");
  assert.equal(week({ groups: ["g1"], members: [] }).filter((o) => o.title === "Cleaning").length, 1, "an empty member list means no filter");
});

test("agenda: busy keys stay unique, duplicates dropped, repeats expanded per day", () => {
  const d = agendaData();
  const twin = busyBlock({ title: "Lunch", end_at: iso(2026, 12, 16, 10) });
  const occ = buildOccurrences(d, [busyBlock({}), busyBlock({}), twin], local(2026, 12, 16), local(2026, 12, 17), { ...DEFAULT_AGENDA, includeExternal: false, includeMilestones: false });
  const keys = occ.filter((o) => o.source === "busy").map((o) => o.key);
  assert.deepEqual(keys, [`busy:m-asha:${iso(2026, 12, 16, 9)}`, `busy:m-asha:${iso(2026, 12, 16, 9)}:2`]);
  const month = buildOccurrences(d, [], local(2026, 12, 1), local(2027, 1, 1), { ...DEFAULT_AGENDA, groups: ["g2"] });
  assert.deepEqual(month.filter((o) => o.title === "Date night").map((o) => o.key), ["event:date:2026-12-18", "event:date:2026-12-25"]);
  assert.deepEqual(buildOccurrences(d, [], local(2026, 12, 2), local(2026, 12, 1)), []);
});

const occ = (key: string, start: Date, end: Date, all_day = false): Occurrence => ({ key, source: "event", date: ymd(start), start, end, all_day, title: key, group_id: "g1", color: "#fff" });

test("agenda: byDay spreads multi-day items and keeps empty days", () => {
  const list = [
    occ("trip", local(2026, 12, 14), local(2026, 12, 17), true),
    occ("late", local(2026, 12, 15, 22), local(2026, 12, 16, 2)),
    occ("ends-midnight", local(2026, 12, 15, 20), local(2026, 12, 16, 0)),
    occ("zero", local(2026, 12, 17, 9), local(2026, 12, 17, 9)),
  ];
  const m = byDay(list, "2026-12-15", "2026-12-18");
  assert.deepEqual([...m.keys()], ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
  assert.deepEqual(m.get("2026-12-15")!.map((o) => o.key), ["trip", "late", "ends-midnight"]);
  assert.deepEqual(m.get("2026-12-16")!.map((o) => o.key), ["trip", "late"]);
  assert.deepEqual(m.get("2026-12-17")!.map((o) => o.key), ["zero"]);
  assert.deepEqual(m.get("2026-12-18"), []);
  assert.equal(byDay(list, "2026-12-18", "2026-12-15").size, 0);
});

test("agenda: layoutDay puts overlaps side by side and clips to the day", () => {
  const list = [
    occ("a", local(2026, 12, 16, 9), local(2026, 12, 16, 11)),
    occ("b", local(2026, 12, 16, 10), local(2026, 12, 16, 12)),
    occ("c", local(2026, 12, 16, 11), local(2026, 12, 16, 12, 30)),
    occ("d", local(2026, 12, 16, 14), local(2026, 12, 16, 15)),
    occ("night", local(2026, 12, 15, 22), local(2026, 12, 16, 1)),
    occ("allday", local(2026, 12, 16), local(2026, 12, 17), true),
    occ("tomorrow", local(2026, 12, 17, 9), local(2026, 12, 17, 10)),
  ];
  const l = layoutDay(list, "2026-12-16");
  const get = (k: string) => l.find((x) => x.occ.key === k)!;
  assert.deepEqual(l.map((x) => x.occ.key), ["night", "a", "b", "c", "d"]);
  assert.deepEqual([get("a").col, get("b").col, get("c").col], [0, 1, 0]);
  assert.deepEqual([get("a").cols, get("b").cols, get("c").cols], [2, 2, 2]);
  assert.deepEqual([get("d").col, get("d").cols], [0, 1]);
  assert.deepEqual([get("night").top, get("night").height], [0, 60]);
  assert.deepEqual([get("a").top, get("a").height], [540, 120]);
  const prev = layoutDay(list, "2026-12-15");
  assert.deepEqual(prev.map((x) => [x.occ.key, x.top, x.height]), [["night", 1320, 120]]);
  const three = layoutDay([occ("x", local(2026, 12, 16, 9), local(2026, 12, 16, 10)), occ("y", local(2026, 12, 16, 9), local(2026, 12, 16, 10)), occ("z", local(2026, 12, 16, 9, 30), local(2026, 12, 16, 9, 40))], "2026-12-16");
  assert.deepEqual(three.map((x) => [x.occ.key, x.col, x.cols]), [["x", 0, 3], ["y", 1, 3], ["z", 2, 3]]);
});

// ---------------------------------------------------------------------------------------------------------------
// goals

test("goals: period ranges follow the week start and the calendar month", () => {
  const mon = periodRange("week", NOW, 1);
  assert.equal(mon.start.getTime(), local(2026, 12, 14).getTime());
  assert.equal(mon.end.getTime(), local(2026, 12, 21).getTime());
  assert.equal(mon.label, "This week");
  const sun = periodRange("week", NOW, 0);
  assert.equal(sun.start.getTime(), local(2026, 12, 13).getTime());
  const month = periodRange("month", NOW, 1);
  assert.equal(month.start.getTime(), local(2026, 12, 1).getTime());
  assert.equal(month.end.getTime(), local(2027, 1, 1).getTime());
  assert.equal(month.label, "December");
});

test("goals: plan events linked to the goal count; done = ended", () => {
  const d = data({
    goals: [goal({ id: "date", target: 5 }), goal({ id: "game", target: 1, period: "week" })],
    events: [
      ev({ id: "fri", group_id: "g2", kind: "plan", goal_id: "date", start_at: iso(2026, 11, 27, 19), end_at: iso(2026, 11, 27, 22), repeat: "weekly" }),
      ev({ id: "not-a-plan", group_id: "g2", kind: "event", goal_id: "date", start_at: iso(2026, 12, 2, 19), end_at: iso(2026, 12, 2, 20) }),
      ev({ id: "unlinked", group_id: "g2", kind: "plan", goal_id: null }),
      ev({ id: "game1", group_id: "g2", kind: "plan", goal_id: "game", start_at: iso(2026, 12, 19, 18), end_at: iso(2026, 12, 19, 21) }),
    ],
  });
  const p = goalProgress(d.goals[0], d, NOW);
  assert.equal(p.planned, 4, "Fridays 4, 11, 18, 25 Dec");
  assert.equal(p.done, 2);
  assert.equal(p.ratio, 0.8);
  assert.equal(p.label, "4 of 5 planned · 2 done");
  const g = goalProgress(d.goals[1], d, NOW);
  assert.equal(g.planned, 1);
  assert.equal(g.label, "Goal met");
  assert.equal(g.ratio, 1);
});

// ---------------------------------------------------------------------------------------------------------------
// milestones

test("milestones: next occurrence, years, Feb 29, future dates", () => {
  assert.deepEqual(nextOccurrence({ date: "1998-12-20", year_known: true }, "2026-12-15"), { date: "2026-12-20", daysAway: 5, years: 28 });
  assert.deepEqual(nextOccurrence({ date: "1998-12-15", year_known: true }, "2026-12-15"), { date: "2026-12-15", daysAway: 0, years: 28 });
  assert.deepEqual(nextOccurrence({ date: "2000-03-01", year_known: false }, "2026-12-15"), { date: "2027-03-01", daysAway: 76, years: null });
  assert.deepEqual(nextOccurrence({ date: "2000-02-29", year_known: true }, "2026-12-15"), { date: "2027-02-28", daysAway: 75, years: 27 });
  assert.deepEqual(nextOccurrence({ date: "2000-02-29", year_known: true }, "2027-03-01"), { date: "2028-02-29", daysAway: 365, years: 28 });
  assert.deepEqual(nextOccurrence({ date: "2028-06-01", year_known: true }, "2026-12-15"), { date: "2028-06-01", daysAway: diffDays("2026-12-15", "2028-06-01"), years: 0 });
});

test("milestones: dates in a range, labels and countdowns", () => {
  assert.deepEqual(milestoneDates({ date: "2000-02-29", year_known: false }, "2026-01-01", "2028-12-31"), ["2026-02-28", "2027-02-28", "2028-02-29"]);
  assert.deepEqual(milestoneDates({ date: "2027-06-01", year_known: true }, "2026-01-01", "2028-12-31"), ["2027-06-01", "2028-06-01"]);
  assert.deepEqual(milestoneDates({ date: "2000-12-31", year_known: false }, "2026-12-15", "2027-01-15"), ["2026-12-31"]);
  assert.deepEqual(milestoneDates({ date: "bad", year_known: false }, "2026-01-01", "2027-01-01"), []);
  const d = data();
  assert.equal(milestoneLabel(milestone({ id: "b", kind: "birthday", member_id: "m-asha" }), d, 28), "Asha's birthday · turns 28");
  assert.equal(milestoneLabel(milestone({ id: "b", kind: "birthday", member_id: "m-asha" }), d, null), "Asha's birthday");
  assert.equal(milestoneLabel(milestone({ id: "Grandma's birthday", kind: "birthday" }), d, 80), "Grandma's birthday · turns 80");
  assert.equal(milestoneLabel(milestone({ id: "Wedding", kind: "anniversary" }), d, 5), "Wedding · 5 years");
  assert.equal(milestoneLabel(milestone({ id: "Wedding", kind: "anniversary" }), d, 1), "Wedding · 1 year");
  assert.equal(milestoneLabel(milestone({ id: "Moved in", kind: "other" }), d, 3), "Moved in");
  assert.equal(countdownLabel(0), "Today");
  assert.equal(countdownLabel(1), "Tomorrow");
  assert.equal(countdownLabel(12), "in 12 days");
});

// ---------------------------------------------------------------------------------------------------------------
// reminders

test("reminders: events I take part in, at the right times, with the right text", () => {
  const d = data({
    events: [
      ev({ id: "dinner", title: "House dinner", start_at: iso(2026, 12, 16, 19), end_at: iso(2026, 12, 16, 21), reminders: [30, 1440, 30] }),
      ev({ id: "not-me", title: "Asha's thing", attendees: ["m-asha"], reminders: [30] }),
      ev({ id: "gym", title: "Gym", group_id: null, start_at: iso(2026, 12, 16, 7), end_at: iso(2026, 12, 16, 8), repeat: "daily", repeat_until: "2026-12-17", reminders: [10] }),
      ev({ id: "rent", title: "Rent", all_day: true, start_at: "2026-12-17", end_at: "2026-12-17", reminders: [0, 1440] }),
      ev({ id: "past", title: "Already started", start_at: iso(2026, 12, 15, 9), end_at: iso(2026, 12, 15, 11), reminders: [15] }),
      ev({ id: "kabir", title: "Us thing", group_id: "g2", attendees: ["m-kabir"], reminders: [30] }),
    ],
    me: { ...data().me, profile: { ...data().me.profile, settings: { ...DEFAULT_SETTINGS, weekly_digest: false } } },
  });
  const list = planNotifications(d, NOW);
  assert.deepEqual(
    list.map((n) => [n.key, n.fire_at]),
    [
      ["ev:dinner:2026-12-16:1440@19:00", iso(2026, 12, 15, 19)],
      ["ev:gym:2026-12-16:10@07:00", iso(2026, 12, 16, 6, 50)],
      ["ev:rent:2026-12-17:1440@09:00", iso(2026, 12, 16, 9)],
      ["ev:dinner:2026-12-16:30@19:00", iso(2026, 12, 16, 18, 30)],
      ["ev:gym:2026-12-17:10@07:00", iso(2026, 12, 17, 6, 50)],
      ["ev:rent:2026-12-17:0@09:00", iso(2026, 12, 17, 9)],
    ],
    "not: others' events, reminders already past, duplicates",
  );
  const dinner = list.find((n) => n.key === "ev:dinner:2026-12-16:30@19:00")!;
  assert.equal(dinner.title, "House dinner");
  assert.equal(dinner.body, "7–9 pm · Flat 4B");
  assert.equal(dinner.url, "/calendar/?date=2026-12-16");
  assert.equal(list.find((n) => n.key === "ev:dinner:2026-12-16:1440@19:00")!.body, "Wed 16 Dec, 7–9 pm · Flat 4B", "a reminder on an earlier day names the day");
  assert.equal(list.find((n) => n.key === "ev:gym:2026-12-16:10@07:00")!.body, "7–8 am · Just me");
  assert.equal(list.find((n) => n.key === "ev:rent:2026-12-17:1440@09:00")!.body, "Thu 17 Dec, All day · Flat 4B");
  assert.equal(list.find((n) => n.key === "ev:rent:2026-12-17:0@09:00")!.body, "All day · Flat 4B");
  assert.ok(list.every((n) => new Date(n.fire_at).getTime() > NOW.getTime()));
  const twentyFour = planNotifications({ ...d, me: { ...d.me, profile: { ...d.me.profile, settings: { ...d.me.profile.settings, time_format: "24h" } } } }, NOW);
  assert.equal(twentyFour.find((n) => n.key === "ev:dinner:2026-12-16:30@19:00")!.body, "19:00 – 21:00 · Flat 4B");
});

test("reminders: milestones, items due, weekly digest, sorting and the cap", () => {
  const d = data({
    milestones: [milestone({ id: "asha", kind: "birthday", member_id: "m-asha", date: "1998-12-20", year_known: true, remind_days: [0, 3, 7] })],
    items: [
      item({ id: "bins", text: "Take out bins", assignee: "m-riya", due_date: "2026-12-18" }),
      item({ id: "done", assignee: "m-riya", due_date: "2026-12-18", done: true }),
      item({ id: "dev", assignee: "m-dev", due_date: "2026-12-18" }),
      item({ id: "nodate", assignee: "m-riya" }),
    ],
    events: [ev({ id: "dinner", start_at: iso(2026, 12, 22, 19), end_at: iso(2026, 12, 22, 21) }), ev({ id: "gym", group_id: null, repeat: "daily", start_at: iso(2026, 12, 21, 7), end_at: iso(2026, 12, 21, 8), repeat_until: "2026-12-23" })],
  });
  const list = planNotifications(d, NOW);
  assert.deepEqual(list.map((n) => n.key), ["ms:asha:2026-12-20:3", "li:bins:2026-12-18", "ms:asha:2026-12-20:0", "digest:2026-12-20"], "7 days before is already past");
  const ms = list.find((n) => n.key === "ms:asha:2026-12-20:3")!;
  assert.equal(ms.fire_at, iso(2026, 12, 17, 9));
  assert.equal(ms.title, "Asha's birthday · turns 28");
  assert.equal(ms.body, "In 3 days, Sun 20 Dec · Flat 4B");
  const li = list.find((n) => n.key === "li:bins:2026-12-18")!;
  assert.equal(li.fire_at, iso(2026, 12, 18, 9));
  assert.equal(li.body, "Due today · Chores · Flat 4B");
  assert.equal(li.url, "/lists/?id=l1");
  const digest = list.find((n) => n.key.startsWith("digest:"))!;
  assert.equal(digest.fire_at, iso(2026, 12, 20, 19));
  assert.equal(digest.title, "Your week ahead");
  assert.equal(digest.body, "4 events this week.");
  assert.deepEqual(planNotifications(d, NOW, 30, 2).map((n) => n.key), ["ms:asha:2026-12-20:3", "li:bins:2026-12-18"], "capped, soonest kept");
  assert.deepEqual(planNotifications(d, NOW, 2).map((n) => n.key), ["ms:asha:2026-12-20:3"], "only the next 2 days");
});

test("reminders: digest on a Sunday evening rolls to next week; nothing planned says so", () => {
  const sunday = local(2026, 12, 20, 20, 0);
  const list = planNotifications(data(), sunday);
  assert.deepEqual(list.map((n) => [n.key, n.fire_at, n.body]), [["digest:2026-12-27", iso(2026, 12, 27, 19), "Nothing planned yet. Open Groupy and plan something together."]]);
  const before = planNotifications(data(), local(2026, 12, 20, 18, 0));
  assert.equal(before[0].key, "digest:2026-12-20");
});

// ---------------------------------------------------------------------------------------------------------------
// people and dates (lead-owned helpers the screens rely on)

test("people helpers", () => {
  const d = data();
  assert.equal(initials("asha rao"), "AR");
  assert.equal(initials("Dev"), "DE");
  assert.equal(initials("  "), "?");
  assert.equal(pickColor(["#60a5fa", "#F472B6"]), "#34d399");
  assert.deepEqual(membersOf(d, "g1").map((m) => m.display_name), ["Riya", "Asha", "Dev", "Tara"]);
  assert.equal(myMember(d, "g2")?.id, "m-riya2");
  assert.equal(isMine(d, { group_id: "g1", attendees: [], created_by: "u-asha" }), true);
  assert.equal(isMine(d, { group_id: "g1", attendees: ["m-asha"], created_by: "u-me" }), false);
  assert.equal(isMine(d, { group_id: null, attendees: [], created_by: "u-me" }), true);
  assert.equal(isMine(d, { group_id: "g-gone", attendees: [], created_by: "u-me" }), false);
  assert.deepEqual(attendeesOf(d, { group_id: "g1", attendees: ["m-dev", "m-asha"] }).map((m) => m.id), ["m-asha", "m-dev"]);
  assert.deepEqual(attendeesOf(d, { group_id: null, attendees: [] }), []);
  assert.equal(eventColor(d, { group_id: "g2", attendees: ["m-kabir"] }), "#fb923c");
  assert.equal(eventColor(d, { group_id: "g2", attendees: [] }), "#f472b6");
  assert.equal(uniqueName("asha", ["Asha", "Asha 2"]), "asha 3");
  assert.equal(uniqueName("  ", []), "Friend");
});

test("date helpers", () => {
  assert.equal(isYmd("2026-02-29"), false);
  assert.equal(isYmd("2028-02-29"), true);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(diffDays("2026-12-15", "2027-01-15"), 31);
  assert.equal(dow("2026-12-15"), 2);
  assert.equal(startOfWeek("2026-12-15", 1), "2026-12-14");
  assert.equal(startOfWeek("2026-12-13", 1), "2026-12-07");
  assert.equal(startOfWeek("2026-12-15", 0), "2026-12-13");
  const grid = monthGrid(2026, 11, 1);
  assert.equal(grid.length, 42);
  assert.equal(grid[0], "2026-11-30");
  assert.deepEqual(weekdayHeaders(0).slice(0, 2), ["Sun", "Mon"]);
  assert.equal(at("2026-12-15", "19:30").getTime(), local(2026, 12, 15, 19, 30).getTime());
  assert.equal(fmtTime(local(2026, 12, 15, 19, 0)), "7 pm");
  assert.equal(fmtTime(local(2026, 12, 15, 0, 5)), "12:05 am");
  assert.equal(fmtTime(local(2026, 12, 15, 19, 30), "24h"), "19:30");
  assert.equal(fmtDate("2026-12-18"), "Fri 18 Dec");
  assert.equal(fmtDay("2026-12-16", "2026-12-15"), "Tomorrow");
  assert.equal(fmtDay("2027-01-02", "2026-12-15"), "Sat 2 Jan 2027");
  assert.equal(fmtRange({ all_day: false, start: local(2026, 12, 15, 19), end: local(2026, 12, 15, 21) }), "7–9 pm");
  assert.equal(fmtRange({ all_day: false, start: local(2026, 12, 15, 11), end: local(2026, 12, 15, 13) }), "11 am – 1 pm");
  assert.equal(fmtRange({ all_day: true, start: local(2026, 12, 20), end: local(2026, 12, 23) }), "20–22 Dec");
  assert.equal(fmtRange({ all_day: true, start: local(2026, 12, 20), end: local(2026, 12, 21) }), "All day");
  assert.equal(relative(NOW, local(2026, 12, 15, 10, 20)), "in 20 min");
  assert.equal(relative(NOW, local(2026, 12, 17, 10)), "in 2 days");
  assert.equal(minutesLabel(0), "At start");
  assert.equal(minutesLabel(1440), "1 day before");
  assert.equal(minutesLabel(20160), "2 weeks before");
});
