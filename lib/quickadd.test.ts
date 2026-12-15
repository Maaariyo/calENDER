// Quick add. Run: npm test. "Now" is Tue 15 Dec 2026, 10:00 local; expectations use local wall-clock times.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuickAdd } from "./quickadd.ts";
import type { Repeat } from "./types.ts";

const NOW = new Date(2026, 11, 15, 10, 0);
const MEMBERS = [
  { id: "m-asha", display_name: "Asha" },
  { id: "m-dev", display_name: "Dev" },
  { id: "m-ravi", display_name: "Ravi Kumar" },
  { id: "m-kabir", display_name: "Kabir" },
  { id: "m-meera", display_name: "Meera" },
  { id: "m-allison", display_name: "Allison" },
];

const fmt = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

interface Expect {
  title: string;
  /** "YYYY-MM-DD HH:MM" local; for all-day, midnight of the first day. */
  start: string;
  /** Exclusive end, same format. */
  end: string;
  allDay?: boolean;
  repeat?: Repeat;
  location?: string;
  attendees?: string[];
  understood?: string[];
}

const CASES: [string, Expect][] = [
  // The phrases from the brief.
  ["Lunch at 1pm", { title: "Lunch", start: "2026-12-15 13:00", end: "2026-12-15 14:00" }],
  ["Call mom at 7", { title: "Call mom", start: "2026-12-15 19:00", end: "2026-12-15 20:00" }],
  [
    "Movie night next Fri 9pm-11:30pm @ PVR with Asha and Dev",
    { title: "Movie night", start: "2026-12-25 21:00", end: "2026-12-25 23:30", location: "PVR", attendees: ["m-asha", "m-dev"], understood: ["Fri 25 Dec", "9–11:30 pm", "at PVR", "with Asha, Dev"] },
  ],
  ["Rent due 1/1 all day monthly", { title: "Rent due", start: "2027-01-01 00:00", end: "2027-01-02 00:00", allDay: true, repeat: "monthly", understood: ["Fri 1 Jan", "All day", "Every month"] }],
  ["Gym every mon 7am for 90 min", { title: "Gym", start: "2026-12-21 07:00", end: "2026-12-21 08:30", repeat: "weekly" }],
  ["Trip 20 dec", { title: "Trip", start: "2026-12-20 00:00", end: "2026-12-21 00:00", allDay: true }],
  ["Dinner tonight", { title: "Dinner", start: "2026-12-15 19:00", end: "2026-12-15 20:00" }],
  // Days
  ["Dinner Fri 7pm for 2h at Toit with Asha and Ravi", { title: "Dinner", start: "2026-12-18 19:00", end: "2026-12-18 21:00", location: "Toit", attendees: ["m-asha", "m-ravi"], understood: ["Fri 18 Dec", "7–9 pm", "at Toit", "with Asha, Ravi Kumar"] }],
  ["Picnic this sat", { title: "Picnic", start: "2026-12-19 00:00", end: "2026-12-20 00:00", allDay: true }],
  ["Standup tue 9am", { title: "Standup", start: "2026-12-22 09:00", end: "2026-12-22 10:00" }], // today is Tuesday: the next one
  ["BBQ next sat 1pm @ Cubbon Park", { title: "BBQ", start: "2026-12-26 13:00", end: "2026-12-26 14:00", location: "Cubbon Park" }],
  ["Brunch tomorrow 11am-1pm", { title: "Brunch", start: "2026-12-16 11:00", end: "2026-12-16 13:00" }],
  ["Haircut in 3 days 5pm", { title: "Haircut", start: "2026-12-18 17:00", end: "2026-12-18 18:00" }],
  ["Visit grandma day after tomorrow", { title: "Visit grandma", start: "2026-12-17 00:00", end: "2026-12-18 00:00", allDay: true }],
  ["Book club on the 20th at 6pm", { title: "Book club", start: "2026-12-20 18:00", end: "2026-12-20 19:00" }],
  ["Dentist 20/12 at 4:15pm", { title: "Dentist", start: "2026-12-20 16:15", end: "2026-12-20 17:15" }],
  ["Game night 1/12 8pm", { title: "Game night", start: "2027-12-01 20:00", end: "2027-12-01 21:00" }], // past this year: next year
  ["Flight 2027-01-05 06:00", { title: "Flight", start: "2027-01-05 06:00", end: "2027-01-05 07:00" }],
  ["Sprint review 22/12/2026 2:30 pm for 1.5 hours", { title: "Sprint review", start: "2026-12-22 14:30", end: "2026-12-22 16:00" }],
  ["Interview 3:45pm on dec 18", { title: "Interview", start: "2026-12-18 15:45", end: "2026-12-18 16:45" }],
  ["Weekend trip 26-28 dec", { title: "Weekend trip", start: "2026-12-26 00:00", end: "2026-12-29 00:00", allDay: true, understood: ["Sat 26 Dec", "26–28 Dec"] }],
  ["Holiday 24 dec - 2 jan", { title: "Holiday", start: "2026-12-24 00:00", end: "2027-01-03 00:00", allDay: true }],
  ["Trip for 3 days from 20 dec", { title: "Trip", start: "2026-12-20 00:00", end: "2026-12-23 00:00", allDay: true }],
  ["Retro tomorrow morning", { title: "Retro", start: "2026-12-16 09:00", end: "2026-12-16 10:00" }],
  ["Camping this weekend", { title: "Camping", start: "2026-12-19 00:00", end: "2026-12-21 00:00", allDay: true, understood: ["Sat 19 Dec", "19–20 Dec"] }],
  ["Camping next weekend", { title: "Camping", start: "2026-12-26 00:00", end: "2026-12-28 00:00", allDay: true }],
  // Times
  ["Lunch at 9am", { title: "Lunch", start: "2026-12-16 09:00", end: "2026-12-16 10:00" }], // passed today: tomorrow
  ["Lunch at 12:30", { title: "Lunch", start: "2026-12-15 12:30", end: "2026-12-15 13:30" }],
  ["Call Dev at noon", { title: "Call Dev", start: "2026-12-15 12:00", end: "2026-12-15 13:00" }],
  ["Dinner at 8", { title: "Dinner", start: "2026-12-15 20:00", end: "2026-12-15 21:00" }],
  ["Breakfast at 8 with Kabir", { title: "Breakfast", start: "2026-12-16 08:00", end: "2026-12-16 09:00", attendees: ["m-kabir"] }],
  ["Dinner at 8 tonight", { title: "Dinner", start: "2026-12-15 20:00", end: "2026-12-15 21:00" }],
  ["Swim 7.30pm", { title: "Swim", start: "2026-12-15 19:30", end: "2026-12-15 20:30" }],
  ["Meeting from 3 to 4:30pm", { title: "Meeting", start: "2026-12-15 15:00", end: "2026-12-15 16:30" }],
  ["Meeting 10am-12", { title: "Meeting", start: "2026-12-16 10:00", end: "2026-12-16 12:00" }],
  ["Call 11-1pm", { title: "Call", start: "2026-12-15 11:00", end: "2026-12-15 13:00" }],
  ["Meet between 7 and 9", { title: "Meet", start: "2026-12-15 19:00", end: "2026-12-15 21:00" }],
  ["Concert dec 31 10pm-1am", { title: "Concert", start: "2026-12-31 22:00", end: "2027-01-01 01:00" }],
  ["Party 10pm-midnight sat", { title: "Party", start: "2026-12-19 22:00", end: "2026-12-20 00:00" }],
  ["Late show midnight", { title: "Late show", start: "2026-12-16 00:00", end: "2026-12-16 01:00" }],
  ["Run 5k 6am", { title: "Run 5k", start: "2026-12-16 06:00", end: "2026-12-16 07:00" }],
  ["Call at 7am tomorrow for an hour and a half", { title: "Call", start: "2026-12-16 07:00", end: "2026-12-16 08:30" }],
  ["Catch-up for half an hour at 4pm", { title: "Catch-up", start: "2026-12-15 16:00", end: "2026-12-15 16:30" }],
  ["Deep work 2pm 1h30", { title: "Deep work", start: "2026-12-15 14:00", end: "2026-12-15 15:30" }],
  // Repeats
  ["Standup 9:30 every day", { title: "Standup", start: "2026-12-16 09:30", end: "2026-12-16 10:30", repeat: "daily" }],
  ["Yoga daily 6:30am for 45 min", { title: "Yoga", start: "2026-12-16 06:30", end: "2026-12-16 07:15", repeat: "daily" }],
  ["Team sync every 2 weeks thu 3pm", { title: "Team sync", start: "2026-12-17 15:00", end: "2026-12-17 16:00", repeat: "biweekly" }],
  ["Gym mondays 7am", { title: "Gym", start: "2026-12-21 07:00", end: "2026-12-21 08:00", repeat: "weekly" }],
  ["Choir every tue 7pm", { title: "Choir", start: "2026-12-15 19:00", end: "2026-12-15 20:00", repeat: "weekly" }], // today counts for a series
  ["Choir every tue 8am", { title: "Choir", start: "2026-12-22 08:00", end: "2026-12-22 09:00", repeat: "weekly" }], // ...unless already past
  ["Anniversary 14 feb yearly", { title: "Anniversary", start: "2027-02-14 00:00", end: "2027-02-15 00:00", allDay: true, repeat: "yearly" }],
  ["Mom's birthday dec 28 every year", { title: "Mom's birthday", start: "2026-12-28 00:00", end: "2026-12-29 00:00", allDay: true, repeat: "yearly" }],
  ["Pay bills monthly", { title: "Pay bills", start: "2026-12-15 11:00", end: "2026-12-15 12:00", repeat: "monthly" }],
  ["Review weekly fri 4pm", { title: "Review", start: "2026-12-18 16:00", end: "2026-12-18 17:00", repeat: "weekly" }],
  // Places and people
  ["Lunch with asha at Toit tomorrow 1pm", { title: "Lunch", start: "2026-12-16 13:00", end: "2026-12-16 14:00", location: "Toit", attendees: ["m-asha"] }],
  ["Coffee with Meera at Blue Tokai, Indiranagar at 5pm", { title: "Coffee", start: "2026-12-15 17:00", end: "2026-12-15 18:00", location: "Blue Tokai, Indiranagar", attendees: ["m-meera"] }],
  ["Drinks @Toit fri", { title: "Drinks", start: "2026-12-18 00:00", end: "2026-12-19 00:00", allDay: true, location: "Toit" }],
  ["Party sat 8pm with everyone", { title: "Party", start: "2026-12-19 20:00", end: "2026-12-19 21:00", attendees: [], understood: ["Sat 19 Dec", "8–9 pm", "with everyone"] }],
  ["Coffee with Bob", { title: "Coffee with Bob", start: "2026-12-15 11:00", end: "2026-12-15 12:00", attendees: [] }],
  ["Dinner with Bob and Asha", { title: "Dinner with Bob", start: "2026-12-15 11:00", end: "2026-12-15 12:00", attendees: ["m-asha"] }],
  ["Movie with Ash, Kab & Dev", { title: "Movie", start: "2026-12-15 11:00", end: "2026-12-15 12:00", attendees: ["m-asha", "m-kabir", "m-dev"] }],
  ["Dinner for Asha's birthday at 8pm", { title: "Dinner for Asha's birthday", start: "2026-12-15 20:00", end: "2026-12-15 21:00" }],
  ["dinner at 221B Baker Street", { title: "Dinner", start: "2026-12-15 11:00", end: "2026-12-15 12:00", location: "221B Baker Street" }],
];

for (const [text, exp] of CASES) {
  test(`quick add: ${JSON.stringify(text)}`, () => {
    const r = parseQuickAdd(text, NOW, MEMBERS);
    assert.ok(r, "parsed");
    assert.equal(r.title, exp.title);
    assert.equal(fmt(r.start), exp.start, "start");
    assert.equal(fmt(r.end), exp.end, "end");
    assert.equal(r.all_day, exp.allDay ?? false, "all day");
    assert.equal(r.repeat, exp.repeat ?? "none", "repeat");
    assert.equal(r.location, exp.location ?? "", "location");
    if (exp.attendees) assert.deepEqual(r.attendees, exp.attendees, "attendees");
    if (exp.understood) assert.deepEqual(r.understood, exp.understood, "chips");
    assert.ok(r.end.getTime() > r.start.getTime(), "end after start");
  });
}

test("quick add: nothing left for a title gives null; junk never throws", () => {
  assert.equal(parseQuickAdd("", NOW, MEMBERS), null);
  assert.equal(parseQuickAdd("   ", NOW, MEMBERS), null);
  assert.equal(parseQuickAdd("at 7pm", NOW, MEMBERS), null);
  assert.equal(parseQuickAdd("tomorrow", NOW, MEMBERS), null);
  assert.equal(parseQuickAdd("every day at 9", NOW, MEMBERS), null);
  assert.equal(parseQuickAdd(null as never, NOW, MEMBERS), null);
  assert.equal(parseQuickAdd("Lunch", new Date(NaN), MEMBERS), null);
  for (const junk of ["@@@ at at with with", "31/2 at 99:99", "\u0000\u0001 dinner", "x".repeat(2000), "with , and &", "1-2-3-4", "from to"]) {
    assert.doesNotThrow(() => parseQuickAdd(junk, NOW, MEMBERS));
  }
});

test("quick add: no day and no time is the next whole hour; default length is configurable", () => {
  const r = parseQuickAdd("water plants", new Date(2026, 11, 15, 10, 25), [], 30)!;
  assert.equal(r.title, "Water plants");
  assert.equal(fmt(r.start), "2026-12-15 11:00");
  assert.equal(fmt(r.end), "2026-12-15 11:30");
  assert.deepEqual(r.understood, ["Tue 15 Dec", "11–11:30 am"]);
});

test("quick add: tonight after 7 pm uses the next hour", () => {
  const r = parseQuickAdd("Drinks tonight", new Date(2026, 11, 15, 21, 10), [])!;
  assert.equal(fmt(r.start), "2026-12-15 22:00");
});

test("quick add: an ambiguous name prefix is not guessed", () => {
  const r = parseQuickAdd("Lunch with A", NOW, MEMBERS)!;
  assert.deepEqual(r.attendees, []);
  assert.equal(r.title, "Lunch with A");
});
