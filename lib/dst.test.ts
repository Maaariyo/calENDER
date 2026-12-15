// Clock changes. These only mean something in a zone with DST, so they run when TZ=America/New_York
// (npm test runs this file a second time with that zone) and are skipped otherwise.
// New York: clocks go back on Sun 1 Nov 2026 (02:00 EDT → 01:00 EST) and forward on Sun 14 Mar 2027 (02:00 EST → 03:00 EDT).
import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutDay } from "./agenda.ts";
import { findTimes } from "./freetime.ts";
import { periodRange } from "./goals.ts";
import { buildIcs, parseIcs } from "./ics.ts";
import { parseQuickAdd } from "./quickadd.ts";
import { instances, type Recurring } from "./recur.ts";
import { planNotifications } from "./reminders.ts";
import { DEFAULT_SETTINGS, type Data, type Occurrence } from "./types.ts";

const NY = process.env.TZ === "America/New_York";
const dstTest = NY ? test : test.skip;
const local = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

const weekly7pm: Recurring = {
  all_day: false,
  start_at: "2026-10-22T23:00:00.000Z", // Thu 22 Oct 2026, 19:00 EDT
  end_at: "2026-10-23T01:00:00.000Z",
  repeat: "weekly",
  repeat_until: null,
  skip_dates: [],
};

dstTest("recur: a weekly 7 pm event stays at 19:00 local across both clock changes", () => {
  const fall = instances(weekly7pm, local(2026, 10, 20), local(2026, 11, 14));
  assert.deepEqual(fall.map((i) => i.date), ["2026-10-22", "2026-10-29", "2026-11-05", "2026-11-12"]);
  assert.ok(fall.every((i) => hhmm(i.start) === "19:00" && hhmm(i.end) === "21:00"));
  assert.deepEqual(fall.map((i) => i.start.toISOString()), ["2026-10-22T23:00:00.000Z", "2026-10-29T23:00:00.000Z", "2026-11-06T00:00:00.000Z", "2026-11-13T00:00:00.000Z"]);
  const spring = instances(weekly7pm, local(2027, 3, 1), local(2027, 3, 26));
  assert.deepEqual(spring.map((i) => i.date), ["2027-03-04", "2027-03-11", "2027-03-18", "2027-03-25"]);
  assert.ok(spring.every((i) => hhmm(i.start) === "19:00"));
  assert.deepEqual(spring.map((i) => i.start.toISOString().slice(11, 16)), ["00:00", "00:00", "23:00", "23:00"]);
});

dstTest("recur: far-range jumps land on the right local time and day on change days", () => {
  const daily: Recurring = { ...weekly7pm, start_at: "2020-01-01T00:00:00.000Z", end_at: "2020-01-01T01:00:00.000Z", repeat: "daily" }; // 19:00 EST
  const got = instances(daily, local(2027, 3, 13), local(2027, 3, 16));
  assert.deepEqual(got.map((i) => `${i.date} ${hhmm(i.start)}`), ["2027-03-13 19:00", "2027-03-14 19:00", "2027-03-15 19:00"]);
  const allDay: Recurring = { all_day: true, start_at: "2027-03-14", end_at: "2027-03-14", repeat: "none", repeat_until: null, skip_dates: [] };
  const [d] = instances(allDay, local(2027, 3, 14), local(2027, 3, 15));
  assert.equal(d.end.getTime() - d.start.getTime(), 23 * 3_600_000, "the spring-forward day is 23 hours long");
  const monthly: Recurring = { ...weekly7pm, start_at: "2026-10-01T06:30:00.000Z", end_at: "2026-10-01T07:30:00.000Z", repeat: "monthly" }; // 02:30 EDT
  const nov = instances(monthly, local(2026, 11, 1), local(2026, 11, 2));
  assert.equal(hhmm(nov[0].start), "02:30");
  const mar = instances(monthly, local(2027, 3, 14), local(2027, 3, 15));
  assert.equal(mar.length, 0, "the 1st only");
  const marchFirst = instances({ ...monthly, start_at: "2026-10-14T06:30:00.000Z", end_at: "2026-10-14T07:30:00.000Z" }, local(2027, 3, 14), local(2027, 3, 15));
  assert.equal(hhmm(marchFirst[0].start), "03:30", "02:30 doesn't exist on 14 Mar; the clock reads 03:30");
});

dstTest("agenda: day grid uses wall-clock minutes on change days", () => {
  const occ = (key: string, s: Date, e: Date): Occurrence => ({ key, source: "event", date: "2027-03-14", start: s, end: e, all_day: false, title: key, group_id: null, color: "#fff" });
  const l = layoutDay([occ("brunch", local(2027, 3, 14, 11), local(2027, 3, 14, 13)), occ("late", local(2027, 3, 14, 22), local(2027, 3, 15, 1))], "2027-03-14");
  assert.deepEqual(l.map((x) => [x.occ.key, x.top, x.height]), [["brunch", 660, 120], ["late", 1320, 120]]);
});

dstTest("freetime: steps stay on the wall clock across the change", () => {
  const slots = findTimes({ from: "2027-03-13", days: 3, durationMin: 60, dayStart: "08:00", dayEnd: "10:00", members: ["a", "b"], busyByMember: {}, now: local(2027, 3, 1), limit: 20 });
  assert.deepEqual(slots.map((s) => `${s.start.getDate()} ${hhmm(s.start)}-${hhmm(s.end)}`), ["13 08:00-09:00", "13 09:00-10:00", "14 08:00-09:00", "14 09:00-10:00", "15 08:00-09:00", "15 09:00-10:00"]);
  // A night window across the skipped hour: 01:00-04:00 on 14 Mar has only two real hours.
  const night = findTimes({ from: "2027-03-14", days: 1, durationMin: 60, dayStart: "01:00", dayEnd: "04:00", stepMin: 60, members: ["a"], busyByMember: {}, now: local(2027, 3, 1) });
  // 01:00 EST + 1 h reads 03:00 EDT; the 02:00 start doesn't exist (it is 03:00) and 03:00 is the same instant.
  assert.deepEqual(night.map((s) => `${hhmm(s.start)}-${hhmm(s.end)}`), ["01:00-03:00", "03:00-04:00"]);
});

dstTest("ics: TZID times in the skipped and repeated hours, floating times, LA series seen from New York", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:gap",
    "DTSTART;TZID=America/New_York:20270314T023000",
    "DTEND;TZID=America/New_York:20270314T040000",
    "SUMMARY:In the gap",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:overlap",
    "DTSTART;TZID=America/New_York:20261101T013000",
    "DTEND;TZID=America/New_York:20261101T030000",
    "SUMMARY:Twice",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:floating",
    "DTSTART:20270314T190000",
    "DTEND:20270314T200000",
    "SUMMARY:Floating",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:la",
    "DTSTART;TZID=America/Los_Angeles:20270304T160000",
    "DTEND;TZID=America/Los_Angeles:20270304T170000",
    "RRULE:FREQ=WEEKLY;COUNT=3",
    "SUMMARY:LA call",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const occ = parseIcs(ics, new Date("2026-10-01T00:00:00Z"), new Date("2027-04-01T00:00:00Z"));
  const of = (uid: string) => occ.filter((o) => o.uid === uid).map((o) => [o.start_at, o.end_at]);
  assert.deepEqual(of("gap"), [["2027-03-14T07:30:00.000Z", "2027-03-14T08:00:00.000Z"]], "02:30 is read as 03:30 EDT");
  assert.deepEqual(of("overlap"), [["2026-11-01T05:30:00.000Z", "2026-11-01T08:00:00.000Z"]], "01:30 is the first (EDT) one");
  assert.deepEqual(of("floating"), [["2027-03-14T23:00:00.000Z", "2027-03-15T00:00:00.000Z"]]);
  // LA changes on the same day as New York: 16:00 Pacific is 00:00Z before and 23:00Z after.
  assert.deepEqual(of("la").map(([s]) => s), ["2027-03-05T00:00:00.000Z", "2027-03-12T00:00:00.000Z", "2027-03-18T23:00:00.000Z"]);
});

dstTest("ics: buildIcs → parseIcs round trip matches the app across both changes", () => {
  const items = [
    { uid: "w", title: "Weekly", all_day: false, start_at: weekly7pm.start_at, end_at: weekly7pm.end_at, repeat: "weekly" as const, repeat_until: "2027-04-30", skip_dates: ["2026-11-05", "2027-03-18"] },
    { uid: "d", title: "Daily early", all_day: false, start_at: "2026-10-30T10:30:00.000Z", end_at: "2026-10-30T11:00:00.000Z", repeat: "daily" as const, repeat_until: "2026-11-04", skip_dates: [] },
    { uid: "m", title: "Monthly 31st", all_day: false, start_at: "2026-10-31T13:00:00.000Z", end_at: "2026-10-31T14:00:00.000Z", repeat: "monthly" as const, repeat_until: null, skip_dates: [] },
  ];
  const ics = buildIcs("NY", items);
  assert.match(ics, /TZID:America\/New_York/);
  const from = local(2026, 10, 1);
  const to = local(2027, 6, 1);
  const parsed = parseIcs(ics, from, to);
  for (const it of items) {
    const want = instances(it, from, to).map((i) => [i.start.toISOString(), i.end.toISOString()]);
    const got = parsed.filter((o) => o.uid === it.uid).map((o) => [o.start_at, o.end_at]);
    assert.deepEqual(got, want, it.uid);
    assert.ok(want.length >= 3);
  }
});

dstTest("reminders and goals: digest at 19:00 local on the change day, week boundaries at local midnight", () => {
  const data: Data = {
    me: { user_id: "u", email: null, profile: { user_id: "u", display_name: "Riya", emoji: "", settings: { ...DEFAULT_SETTINGS }, updated_at: "" } },
    groups: [],
    members: [],
    events: [],
    lists: [],
    items: [],
    goals: [],
    milestones: [],
    sources: [],
    external: [],
  };
  const list = planNotifications(data, local(2027, 3, 13, 12));
  assert.deepEqual(list.map((n) => [n.key, n.fire_at]), [["digest:2027-03-14", "2027-03-14T23:00:00.000Z"]]);
  const week = periodRange("week", local(2027, 3, 15, 12), 1);
  assert.equal(week.start.getTime(), local(2027, 3, 15).getTime());
  const sunWeek = periodRange("week", local(2027, 3, 14, 12), 0);
  assert.equal(sunWeek.end.getTime() - sunWeek.start.getTime(), 7 * 86_400_000 - 3_600_000, "a 167-hour week");
});

dstTest("quick add: times on the change day are wall-clock times", () => {
  const r = parseQuickAdd("Brunch sun 11am", local(2027, 3, 12, 9), [])!;
  assert.equal(r.start.toISOString(), "2027-03-14T15:00:00.000Z");
  assert.equal(hhmm(r.end), "12:00");
});
