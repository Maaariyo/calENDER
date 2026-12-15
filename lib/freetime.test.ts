// "Find a time". Run: npm test. Local constructors keep the expectations valid in any zone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { findTimes, mergeIntervals, toInterval, type FindTimesInput, type Interval } from "./freetime.ts";

const local = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const iv = (s: Date, e: Date): Interval => ({ start: s, end: e });
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const label = (s: { start: Date; end: Date }) => `${s.start.getDate()} ${hhmm(s.start)}-${hhmm(s.end)}`;
/** Tue 15 Dec 2026, 06:00. */
const NOW = local(2026, 12, 15, 6, 0);

const base = (o: Partial<FindTimesInput>): FindTimesInput => ({
  from: "2026-12-15",
  days: 1,
  durationMin: 60,
  dayStart: "08:00",
  dayEnd: "12:00",
  members: ["riya", "asha"],
  busyByMember: {},
  now: NOW,
  ...o,
});

test("mergeIntervals: sorts, merges overlapping and touching, drops empty and invalid", () => {
  const merged = mergeIntervals([
    iv(local(2026, 12, 15, 13), local(2026, 12, 15, 14)),
    iv(local(2026, 12, 15, 9), local(2026, 12, 15, 10)),
    iv(local(2026, 12, 15, 10), local(2026, 12, 15, 11)),
    iv(local(2026, 12, 15, 9, 30), local(2026, 12, 15, 9, 45)),
    iv(local(2026, 12, 15, 12), local(2026, 12, 15, 12)),
    iv(local(2026, 12, 15, 16), local(2026, 12, 15, 15)),
    iv(new Date(NaN), local(2026, 12, 15, 15)),
    null as never,
  ]);
  assert.deepEqual(merged.map(label), ["15 09:00-11:00", "15 13:00-14:00"]);
  assert.deepEqual(mergeIntervals([]), []);
});

test("toInterval: all-day covers whole local days; timed as given", () => {
  const a = toInterval({ all_day: true, start_at: "2026-12-20", end_at: "2026-12-21" })!;
  assert.equal(a.start.getTime(), local(2026, 12, 20).getTime());
  assert.equal(a.end.getTime(), local(2026, 12, 22).getTime());
  const t = toInterval({ all_day: false, start_at: local(2026, 12, 20, 9).toISOString(), end_at: local(2026, 12, 20, 10).toISOString() })!;
  assert.equal(t.start.getTime(), local(2026, 12, 20, 9).getTime());
  assert.equal(toInterval({ all_day: false, start_at: "x", end_at: "y" }), null);
  assert.equal(toInterval({ all_day: true, start_at: "bad", end_at: "2026-12-20" }), null);
});

test("findTimes: everyone free, earliest first, results spread without overlap", () => {
  const slots = findTimes(base({ busyByMember: { asha: [iv(local(2026, 12, 15, 9), local(2026, 12, 15, 10))] } }));
  // Asha is busy 9-10, so 8:30, 9:00 and 9:30 starts are out; 10:30 overlaps the chosen 10:00 slot with the same people.
  assert.deepEqual(slots.map(label), ["15 08:00-09:00", "15 10:00-11:00", "15 11:00-12:00"]);
  assert.ok(slots.every((s) => s.free.join() === "riya,asha" && s.busy.length === 0));
});

test("findTimes: all but one ranks everyone-free first, then names who is busy", () => {
  const slots = findTimes(base({ minFree: 1, busyByMember: { asha: [iv(local(2026, 12, 15, 9), local(2026, 12, 15, 10))] } }));
  assert.deepEqual(
    slots.map((s) => `${label(s)} free=${s.free.join("+")} busy=${s.busy.join("+")}`),
    [
      "15 08:00-09:00 free=riya+asha busy=",
      "15 10:00-11:00 free=riya+asha busy=",
      "15 11:00-12:00 free=riya+asha busy=",
      // A slot overlapping a chosen one is still offered when a different set of people is free.
      "15 08:30-09:30 free=riya busy=asha",
      "15 09:30-10:30 free=riya busy=asha",
    ],
  );
});

test("findTimes: all-day busy blocks the whole day; days and window respected", () => {
  const busy = { asha: [toInterval({ all_day: true, start_at: "2026-12-15", end_at: "2026-12-15" })!] };
  const slots = findTimes(base({ days: 2, busyByMember: busy, dayEnd: "10:00" }));
  assert.deepEqual(slots.map(label), ["16 08:00-09:00", "16 09:00-10:00"]);
  assert.ok(slots.every((s) => s.end.getHours() <= 10));
});

test("findTimes: now, step alignment, limit, duration that doesn't fit", () => {
  const later = findTimes(base({ now: local(2026, 12, 15, 9, 10) }));
  assert.deepEqual(later.map(label), ["15 09:30-10:30", "15 10:30-11:30"], "starts before now are skipped; 11:00 overlaps 10:30-11:30");
  const quarter = findTimes(base({ dayStart: "08:15", dayEnd: "10:15", stepMin: 30, durationMin: 30, limit: 3 }));
  assert.deepEqual(quarter.map(label), ["15 08:15-08:45", "15 08:45-09:15", "15 09:15-09:45"], "steps are aligned to dayStart; limit 3");
  assert.deepEqual(findTimes(base({ durationMin: 300 })), [], "5 h doesn't fit a 4 h window");
  assert.deepEqual(findTimes(base({ durationMin: 240 })).map(label), ["15 08:00-12:00"]);
});

test("findTimes: rejects bad input instead of guessing", () => {
  assert.deepEqual(findTimes(base({ dayStart: "22:00", dayEnd: "08:00" })), [], "window past midnight is not supported");
  assert.deepEqual(findTimes(base({ dayStart: "10:00", dayEnd: "10:00" })), []);
  assert.deepEqual(findTimes(base({ members: [] })), []);
  assert.deepEqual(findTimes(base({ days: 0 })), []);
  assert.deepEqual(findTimes(base({ from: "2026-13-01" })), []);
  assert.deepEqual(findTimes(base({ durationMin: 0 })), []);
  assert.deepEqual(findTimes(base({ dayStart: "8am" })), []);
  assert.deepEqual(findTimes(base({ limit: 0 })), []);
});

test("findTimes: six people over a fortnight, ranking more-free first then earlier", () => {
  const members = ["riya", "asha", "meera", "dev", "zoya", "neel"];
  const busyByMember: Record<string, Interval[]> = {};
  // Everyone works 9-18 on weekdays except riya; dev also has evening classes Mon-Thu 18-21.
  for (let d = 15; d <= 28; d++) {
    const date = local(2026, 12, d);
    const wd = date.getDay();
    if (wd === 0 || wd === 6) continue;
    for (const m of members.slice(1)) (busyByMember[m] ??= []).push(iv(local(2026, 12, d, 9), local(2026, 12, d, 18)));
    if (wd >= 1 && wd <= 4) busyByMember.dev.push(iv(local(2026, 12, d, 18), local(2026, 12, d, 21)));
  }
  const t0 = performance.now();
  const slots = findTimes({ from: "2026-12-15", days: 14, durationMin: 120, dayStart: "18:00", dayEnd: "22:00", members, busyByMember, now: NOW, minFree: 5, limit: 6 });
  assert.ok(performance.now() - t0 < 200);
  // Fri 18th is the first weekday evening dev is free; weekends are free all window long.
  assert.deepEqual(
    slots.map((s) => `${label(s)} ${s.free.length}`),
    ["18 18:00-20:00 6", "18 20:00-22:00 6", "19 18:00-20:00 6", "19 20:00-22:00 6", "20 18:00-20:00 6", "20 20:00-22:00 6"],
  );
  const allButOne = findTimes({ from: "2026-12-15", days: 1, durationMin: 120, dayStart: "18:00", dayEnd: "22:00", members, busyByMember, now: NOW, minFree: 5 });
  assert.deepEqual(allButOne.map((s) => `${label(s)} busy=${s.busy.join()}`), ["15 18:00-20:00 busy=dev", "15 20:00-22:00 busy=dev"]);
});
