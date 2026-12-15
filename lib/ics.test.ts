// iCalendar reading and writing (supabase/functions/_shared/ics.ts via lib/ics.ts). Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIcs, parseIcs, type IcsItem, type IcsOccurrence } from "./ics.ts";
import { instances, type Recurring } from "./recur.ts";
import { addDays, ymd } from "./dates.ts";

const CRLF = "\r\n";
const utc = (s: string) => new Date(s);
const local = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const unfold = (s: string) => s.replace(/\r\n[ \t]/g, "");

// A Google Calendar export: VTIMEZONE, weekly BYDAY series with UNTIL across a DST change, EXDATE, a moved
// instance, a cancelled instance, VALARM, an all-day event, a cancelled event, folded and escaped lines.
const GOOGLE = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
  "VERSION:2.0",
  "CALSCALE:GREGORIAN",
  "METHOD:PUBLISH",
  "X-WR-CALNAME:Riya – work",
  "X-WR-TIMEZONE:America/Los_Angeles",
  "BEGIN:VTIMEZONE",
  "TZID:America/Los_Angeles",
  "X-LIC-LOCATION:America/Los_Angeles",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0800",
  "TZOFFSETTO:-0700",
  "TZNAME:PDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0700",
  "TZOFFSETTO:-0800",
  "TZNAME:PST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "DTSTART;TZID=America/Los_Angeles:20261201T090000",
  "DTEND;TZID=America/Los_Angeles:20261201T093000",
  "RRULE:FREQ=WEEKLY;WKST=SU;UNTIL=20270331T065959Z;BYDAY=TU,TH",
  "EXDATE;TZID=America/Los_Angeles:20261224T090000",
  "DTSTAMP:20261210T120000Z",
  "UID:7kukuqrfedlm2f9t0vnbmrlhtg@google.com",
  "CREATED:20261101T000000Z",
  "DESCRIPTION:Daily sync\\, bring updates\\; agenda:\\n1. Blockers\\n2. Plans – lon",
  " g lines are folded",
  "LOCATION:Room 4\\, HQ",
  "SEQUENCE:0",
  "STATUS:CONFIRMED",
  "SUMMARY:Team standup\\, west",
  "  coast",
  "TRANSP:OPAQUE",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "DESCRIPTION:This is an event reminder",
  "TRIGGER:-P0DT0H10M0S",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=America/Los_Angeles:20261217T110000",
  "DTEND;TZID=America/Los_Angeles:20261217T113000",
  "DTSTAMP:20261210T120000Z",
  "UID:7kukuqrfedlm2f9t0vnbmrlhtg@google.com",
  "RECURRENCE-ID;TZID=America/Los_Angeles:20261217T090000",
  "SUMMARY:Team standup (moved)",
  "SEQUENCE:1",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=America/Los_Angeles:20270107T090000",
  "DTEND;TZID=America/Los_Angeles:20270107T093000",
  "UID:7kukuqrfedlm2f9t0vnbmrlhtg@google.com",
  "RECURRENCE-ID;TZID=America/Los_Angeles:20270107T090000",
  "STATUS:CANCELLED",
  "SUMMARY:Team standup",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261225",
  "DTEND;VALUE=DATE:20261227",
  "DTSTAMP:20261210T120000Z",
  "UID:holiday-1@google.com",
  "SUMMARY:Christmas break 🎄",
  "TRANSP:TRANSPARENT",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261220T030000Z",
  "DTEND:20261220T050000Z",
  "UID:dropped@google.com",
  "STATUS:CANCELLED",
  "SUMMARY:Cancelled plan",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261218T163000Z",
  "DTEND:20261218T173000Z",
  "UID:flight@google.com",
  "SUMMARY:Flight SFO → BLR",
  "END:VEVENT",
  "END:VCALENDAR",
].join(CRLF);

test("parseIcs: Google export with TZID series, EXDATE, moved and cancelled instances, all-day", () => {
  const occ = parseIcs(GOOGLE, utc("2026-12-01T00:00:00Z"), utc("2027-04-15T00:00:00Z"));
  const standup = occ.filter((o) => o.uid === "7kukuqrfedlm2f9t0vnbmrlhtg@google.com");
  // Tue/Thu from 1 Dec to 30 Mar = 35 dates, minus the EXDATE (24 Dec) and the cancelled 7 Jan.
  assert.equal(standup.length, 33);
  assert.deepEqual(standup[0], { uid: "7kukuqrfedlm2f9t0vnbmrlhtg@google.com", title: "Team standup, west coast", all_day: false, start_at: "2026-12-01T17:00:00.000Z", end_at: "2026-12-01T17:30:00.000Z" });
  assert.ok(!standup.some((o) => o.start_at.startsWith("2026-12-24")), "EXDATE removed");
  assert.ok(!standup.some((o) => o.start_at.startsWith("2027-01-07")), "cancelled instance removed");
  const moved = standup.find((o) => o.start_at.startsWith("2026-12-17"))!;
  assert.deepEqual([moved.title, moved.start_at, moved.end_at], ["Team standup (moved)", "2026-12-17T19:00:00.000Z", "2026-12-17T19:30:00.000Z"]);
  // 09:00 Pacific is 17:00 UTC in winter and 16:00 UTC after clocks go forward on 14 Mar 2027.
  assert.equal(standup.find((o) => o.start_at.startsWith("2027-03-11"))!.start_at, "2027-03-11T17:00:00.000Z");
  assert.equal(standup.find((o) => o.start_at.startsWith("2027-03-16"))!.start_at, "2027-03-16T16:00:00.000Z");
  assert.equal(standup[standup.length - 1].start_at, "2027-03-30T16:00:00.000Z", "UNTIL is inclusive");
  assert.deepEqual(
    occ.find((o) => o.uid === "holiday-1@google.com"),
    { uid: "holiday-1@google.com", title: "Christmas break 🎄", all_day: true, start_at: "2026-12-25", end_at: "2026-12-26" },
    "VALUE=DATE with exclusive DTEND becomes an inclusive last day",
  );
  assert.ok(!occ.some((o) => o.uid === "dropped@google.com"), "STATUS:CANCELLED skipped");
  assert.equal(occ.find((o) => o.uid === "flight@google.com")!.title, "Flight SFO → BLR");
  assert.equal(occ.length, 35);
  const starts = occ.map((o) => (o.all_day ? local(+o.start_at.slice(0, 4), +o.start_at.slice(5, 7), +o.start_at.slice(8, 10)).getTime() : Date.parse(o.start_at)));
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b), "sorted by start");
});

test("parseIcs: window and limit keep the nearest occurrences", () => {
  const dec = parseIcs(GOOGLE, utc("2026-12-14T00:00:00Z"), utc("2026-12-21T00:00:00Z"));
  assert.deepEqual(dec.map((o) => o.start_at), ["2026-12-15T17:00:00.000Z", "2026-12-17T19:00:00.000Z", "2026-12-18T16:30:00.000Z"]);
  const limited = parseIcs(GOOGLE, utc("2026-12-01T00:00:00Z"), utc("2027-04-15T00:00:00Z"), 3);
  assert.deepEqual(limited.map((o) => o.start_at), ["2026-12-01T17:00:00.000Z", "2026-12-03T17:00:00.000Z", "2026-12-08T17:00:00.000Z"]);
  const moved = parseIcs(GOOGLE, utc("2026-12-17T18:30:00Z"), utc("2026-12-17T19:10:00Z"));
  assert.deepEqual(moved.map((o) => o.title), ["Team standup (moved)"], "a moved instance shows at its new time only");
});

// An Outlook export: Windows zone names (quoted and bare), its own VTIMEZONE blocks, a monthly "2nd Tuesday" rule
// with COUNT, and a zone id the runtime doesn't know that only its VTIMEZONE explains.
const OUTLOOK = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Microsoft Corporation//Outlook 16.0 MIMEDIR//EN",
  "VERSION:2.0",
  "METHOD:PUBLISH",
  "X-MS-OLK-FORCEINSPECTOROPEN:TRUE",
  "BEGIN:VTIMEZONE",
  "TZID:India Standard Time",
  "BEGIN:STANDARD",
  "DTSTART:16010101T000000",
  "TZOFFSETFROM:+0530",
  "TZOFFSETTO:+0530",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VTIMEZONE",
  "TZID:Eastern Standard Time",
  "BEGIN:STANDARD",
  "DTSTART:16011104T020000",
  "RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:16010311T020000",
  "RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
  "BEGIN:VTIMEZONE",
  "TZID:Groupy Test Europe",
  "BEGIN:STANDARD",
  "DTSTART:16011028T030000",
  "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:16010325T020000",
  "RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "CLASS:PUBLIC",
  "CREATED:20261120T101500Z",
  'DTSTART;TZID="India Standard Time":20261208T150000',
  'DTEND;TZID="India Standard Time":20261208T160000',
  "RRULE:FREQ=MONTHLY;COUNT=6;BYDAY=2TU",
  "DTSTAMP:20261120T101500Z",
  "PRIORITY:5",
  "SEQUENCE:0",
  "SUMMARY;LANGUAGE=en-us:Monthly review",
  "TRANSP:OPAQUE",
  "UID:040000008200E00074C5B7101A82E00800000000A0B1C2D3E4F5A6B7C8D9E0F1A2B3C4D5",
  "X-MICROSOFT-CDO-BUSYSTATUS:BUSY",
  "X-MICROSOFT-CDO-IMPORTANCE:1",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Eastern Standard Time:20261216T090000",
  "DTEND;TZID=Eastern Standard Time:20261216T100000",
  "SUMMARY:Call with NY",
  "UID:ny-call-1",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Groupy Test Europe:20270325T100000",
  "DTEND;TZID=Groupy Test Europe:20270325T110000",
  "RRULE:FREQ=WEEKLY;COUNT=2",
  "SUMMARY:Supplier sync",
  "UID:eu-sync-1",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=W. Europe Standard Time:20270115T090000",
  "DURATION:PT45M",
  "SUMMARY:Berlin office",
  "UID:berlin-1",
  "END:VEVENT",
  "END:VCALENDAR",
].join(CRLF);

test("parseIcs: Outlook export with Windows zone names and its own VTIMEZONE", () => {
  const occ = parseIcs(OUTLOOK, utc("2026-12-01T00:00:00Z"), utc("2027-07-01T00:00:00Z"));
  const review = occ.filter((o) => o.title === "Monthly review");
  // 2nd Tuesday at 15:00 India time (09:30 UTC), 6 times.
  assert.deepEqual(review.map((o) => o.start_at), ["2026-12-08", "2027-01-12", "2027-02-09", "2027-03-09", "2027-04-13", "2027-05-11"].map((d) => `${d}T09:30:00.000Z`));
  assert.equal(review[0].end_at, "2026-12-08T10:30:00.000Z");
  assert.equal(occ.find((o) => o.uid === "ny-call-1")!.start_at, "2026-12-16T14:00:00.000Z", "Eastern Standard Time is New York (EST, UTC-5)");
  // Unknown zone id: its VTIMEZONE says CET (+1) until the last Sunday of March, then CEST (+2).
  assert.deepEqual(occ.filter((o) => o.uid === "eu-sync-1").map((o) => o.start_at), ["2027-03-25T09:00:00.000Z", "2027-04-01T08:00:00.000Z"]);
  assert.deepEqual(
    occ.find((o) => o.uid === "berlin-1"),
    { uid: "berlin-1", title: "Berlin office", all_day: false, start_at: "2027-01-15T08:00:00.000Z", end_at: "2027-01-15T08:45:00.000Z" },
    "W. Europe Standard Time is Berlin; DURATION gives the end",
  );
});

test("parseIcs: more Windows zones map to the right places", () => {
  const zones: [string, string][] = [
    ["India Standard Time", "2027-01-15T03:30:00.000Z"],
    ["Pacific Standard Time", "2027-01-15T17:00:00.000Z"],
    ["Mountain Standard Time", "2027-01-15T16:00:00.000Z"],
    ["Central Standard Time", "2027-01-15T15:00:00.000Z"],
    ["Eastern Standard Time", "2027-01-15T14:00:00.000Z"],
    ["GMT Standard Time", "2027-01-15T09:00:00.000Z"],
    ["W. Europe Standard Time", "2027-01-15T08:00:00.000Z"],
    ["Singapore Standard Time", "2027-01-15T01:00:00.000Z"],
    ["AUS Eastern Standard Time", "2027-01-14T22:00:00.000Z"],
    ["Tokyo Standard Time", "2027-01-15T00:00:00.000Z"],
    ["/mozilla.org/20050126_1/Asia/Kolkata", "2027-01-15T03:30:00.000Z"],
    ["(UTC+05:30) Chennai, Kolkata, Mumbai, New Delhi", "2027-01-15T03:30:00.000Z"],
  ];
  for (const [tz, expected] of zones) {
    const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:z", `DTSTART;TZID="${tz}":20270115T090000`, "DTEND;TZID=\"" + tz + "\":20270115T100000", "SUMMARY:x", "END:VEVENT", "END:VCALENDAR"].join(CRLF);
    assert.equal(parseIcs(ics, utc("2027-01-01T00:00:00Z"), utc("2027-02-01T00:00:00Z"))[0]?.start_at, expected, tz);
  }
});

test("parseIcs: floating times, daily/yearly rules, INTERVAL, COUNT, UNTIL dates, RDATE, LF-only files", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:floating",
    "DTSTART:20261220T190000",
    "DTEND:20261220T210000",
    "SUMMARY:Floating dinner",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:every-other-day",
    "DTSTART:20261201T060000Z",
    "DTEND:20261201T070000Z",
    "RRULE:FREQ=DAILY;INTERVAL=2;COUNT=4",
    "SUMMARY:Run",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:weekdays",
    "DTSTART:20261214T040000Z",
    "DURATION:PT30M",
    "RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20261222",
    "SUMMARY:Commute",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:bday",
    "DTSTART;VALUE=DATE:19960229",
    "RRULE:FREQ=YEARLY",
    "SUMMARY:Leap birthday",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:last-friday",
    "DTSTART;VALUE=DATE:20261225",
    "DTEND;VALUE=DATE:20261226",
    "RRULE:FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;COUNT=3",
    "SUMMARY:Payday",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:extra",
    "DTSTART:20261201T100000Z",
    "DTEND:20261201T110000Z",
    "RDATE:20261203T100000Z,20261205T100000Z",
    "SUMMARY:Extra dates",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:hourly",
    "DTSTART:20261201T100000Z",
    "DTEND:20261201T101000Z",
    "RRULE:FREQ=HOURLY;COUNT=5",
    "SUMMARY:Unsupported rule",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:moment",
    "DTSTART:20261202T100000Z",
    "SUMMARY:No end",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\n");
  const occ = parseIcs(ics, local(2026, 12, 1), local(2032, 12, 31));
  const of = (uid: string) => occ.filter((o) => o.uid === uid);
  assert.deepEqual(of("floating").map((o) => o.start_at), [local(2026, 12, 20, 19).toISOString()], "floating = device time");
  assert.deepEqual(of("every-other-day").map((o) => o.start_at.slice(0, 10)), ["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07"]);
  assert.deepEqual(of("weekdays").map((o) => o.start_at.slice(0, 10)), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"]);
  assert.equal(of("weekdays")[0].end_at, "2026-12-14T04:30:00.000Z");
  assert.deepEqual(of("bday").map((o) => o.start_at), ["2028-02-29", "2032-02-29"], "Feb 29 only in leap years");
  assert.deepEqual(of("last-friday").map((o) => o.start_at), ["2026-12-25", "2027-01-29", "2027-02-26"]);
  assert.deepEqual(of("extra").map((o) => o.start_at.slice(0, 10)), ["2026-12-01", "2026-12-03", "2026-12-05"]);
  assert.deepEqual(of("hourly").map((o) => o.start_at), ["2026-12-01T10:00:00.000Z"], "unsupported rules keep the first occurrence");
  assert.deepEqual(of("moment").map((o) => [o.start_at, o.end_at]), [["2026-12-02T10:00:00.000Z", "2026-12-02T10:01:00.000Z"]]);
});

test("parseIcs: far-past series are expanded quickly", () => {
  const ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:old", "DTSTART;TZID=Asia/Kolkata:19950102T083000", "DTEND;TZID=Asia/Kolkata:19950102T090000", "RRULE:FREQ=DAILY", "SUMMARY:Since 1995", "END:VEVENT", "END:VCALENDAR"].join(CRLF);
  const t0 = performance.now();
  const occ = parseIcs(ics, utc("2026-12-14T00:00:00Z"), utc("2026-12-16T00:00:00Z"));
  assert.ok(performance.now() - t0 < 300);
  assert.deepEqual(occ.map((o) => o.start_at), ["2026-12-14T03:00:00.000Z", "2026-12-15T03:00:00.000Z"]);
});

test("parseIcs: never throws on broken input, skips only the bad event", () => {
  const broken = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:bad-date",
    "DTSTART:2026-99-99",
    "SUMMARY:Bad",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:no-start",
    "SUMMARY:No start",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20261216T100000Z",
    "DTEND:20261216T110000Z",
    "RRULE:FREQ=WEEKLY;INTERVAL=abc;BYDAY=XX",
    "END:VEVENT",
    "garbage line without colon",
    "BEGIN:VEVENT",
    "UID:ok",
    "DTSTART;VALUE=DATE:20261216",
    "SUMMARY:Fine",
    "END:VCALENDAR",
  ].join(CRLF);
  const occ = parseIcs(broken, utc("2026-12-01T00:00:00Z"), utc("2027-01-01T00:00:00Z"));
  // The all-day item starts at local midnight, before 10:00 UTC; the event with no UID or title still counts.
  assert.deepEqual(occ.map((o) => [o.uid, o.title]), [["ok", "Fine"], ["groupy-noid-2", "Busy"]]);
  for (const junk of ["", "not a calendar", "BEGIN:VEVENT", "\u0000\u0001", null as never, "BEGIN:VCALENDAR\r\nEND:VCALENDAR"]) {
    assert.doesNotThrow(() => parseIcs(junk, utc("2026-12-01T00:00:00Z"), utc("2027-01-01T00:00:00Z")));
  }
  assert.deepEqual(parseIcs(GOOGLE, utc("2027-01-01T00:00:00Z"), utc("2026-01-01T00:00:00Z")), []);
});

// ---------------------------------------------------------------------------------------------------------------
// Writing

const ITEMS: (IcsItem & { rec: Recurring })[] = (() => {
  const mk = (it: IcsItem): IcsItem & { rec: Recurring } => ({
    ...it,
    rec: { all_day: it.all_day, start_at: it.start_at, end_at: it.end_at, repeat: it.repeat ?? "none", repeat_until: it.repeat_until ?? null, skip_dates: it.skip_dates ?? [] },
  });
  return [
    mk({ uid: "weekly@groupy", title: "Date night; dinner, then a movie", description: "Line one\nLine two \\ backslash", location: "Toit, Indiranagar", all_day: false, start_at: local(2026, 10, 2, 19).toISOString(), end_at: local(2026, 10, 2, 22).toISOString(), repeat: "weekly", repeat_until: "2027-06-30", skip_dates: ["2026-12-25", "2027-01-01"], alarms: [30, 1440, 30], updated_at: "2026-12-01T10:00:00.000Z" }),
    mk({ uid: "rent@groupy", title: "Rent due", all_day: true, start_at: "2026-01-31", end_at: "2026-01-31", repeat: "monthly", alarms: [0, 1440], updated_at: "2026-12-01T10:00:00.000Z" }),
    mk({ uid: "leap@groupy", title: "Leap day lunch", all_day: false, start_at: local(2024, 2, 29, 13).toISOString(), end_at: local(2024, 2, 29, 14).toISOString(), repeat: "yearly" }),
    mk({ uid: "late@groupy", title: "Night shift", all_day: false, start_at: local(2026, 12, 1, 22).toISOString(), end_at: local(2026, 12, 2, 6).toISOString(), repeat: "daily", repeat_until: "2026-12-20" }),
    mk({ uid: "trek@groupy", title: "Trek 🏔️ with the crew — a very long title that will certainly need folding across lines", all_day: true, start_at: "2026-12-26", end_at: "2026-12-28", repeat: "biweekly", repeat_until: "2027-03-31", skip_dates: ["2027-01-09"] }),
    mk({ uid: "once@groupy", title: "Dentist", all_day: false, start_at: "2026-12-18T05:30:00.000Z", end_at: "2026-12-18T06:15:00.000Z", alarms: [60] }),
  ];
})();

test("buildIcs: well-formed calendar (CRLF, folding, escaping, dates, rules, alarms)", () => {
  const ics = buildIcs("Riya's Groupy", ITEMS, { now: utc("2026-12-15T00:00:00Z") });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Groupy//EN\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "every line ends in CRLF");
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "lines folded at 75 octets");
  const text = unfold(ics);
  assert.match(text, /X-WR-CALNAME:Riya's Groupy\r\n/);
  assert.match(text, /SUMMARY:Date night\\; dinner\\, then a movie\r\n/);
  assert.match(text, /DESCRIPTION:Line one\\nLine two \\\\ backslash\r\n/);
  assert.match(text, /LOCATION:Toit\\, Indiranagar\r\n/);
  assert.match(text, /UID:rent@groupy\r\nDTSTAMP:20261201T100000Z\r\nLAST-MODIFIED:20261201T100000Z\r\n/);
  assert.match(text, /UID:leap@groupy\r\nDTSTAMP:20261215T000000Z\r\n/, "DTSTAMP falls back to now");
  // All-day: VALUE=DATE with an exclusive end; monthly on the 31st uses BYMONTHDAY.
  assert.match(text, /DTSTART;VALUE=DATE:20260131\r\nDTEND;VALUE=DATE:20260201\r\nRRULE:FREQ=MONTHLY;BYMONTHDAY=31\r\n/);
  assert.match(text, /DTSTART;VALUE=DATE:20261226\r\nDTEND;VALUE=DATE:20261229\r\nRRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270331\r\nEXDATE;VALUE=DATE:20270109\r\n/);
  assert.match(text, /RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29\r\n/);
  // Single timed events are in UTC.
  assert.match(text, /UID:once@groupy[\s\S]*?DTSTART:20261218T053000Z\r\nDTEND:20261218T061500Z\r\n/);
  // One VALARM per distinct reminder; all-day ones count from 09:00.
  assert.equal((text.match(/BEGIN:VALARM/g) ?? []).length, 5);
  assert.match(text, /UID:weekly@groupy[\s\S]*?TRIGGER:-PT30M[\s\S]*?TRIGGER:-PT1440M[\s\S]*?END:VEVENT/);
  assert.match(text, /UID:rent@groupy[\s\S]*?TRIGGER:PT540M[\s\S]*?TRIGGER:-PT900M[\s\S]*?END:VEVENT/);
  assert.match(text, /UID:once@groupy[\s\S]*?TRIGGER:-PT60M/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, ITEMS.length);
});

test("buildIcs: repeating timed events keep local time with a VTIMEZONE; UTC mode writes UTC", () => {
  const kolkata = unfold(buildIcs("x", [ITEMS[0]], { timeZone: "Asia/Kolkata" }));
  assert.match(kolkata, /BEGIN:VTIMEZONE\r\nTZID:Asia\/Kolkata\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:\+0530\r\nTZOFFSETTO:\+0530\r\n/);
  const ny = unfold(buildIcs("x", [{ ...ITEMS[0], start_at: "2026-10-02T23:00:00.000Z", end_at: "2026-10-03T02:00:00.000Z" }], { timeZone: "America/New_York" }));
  assert.match(ny, /TZID:America\/New_York\r\nBEGIN:DAYLIGHT\r\nDTSTART:20260308T020000\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nDTSTART:20261101T020000\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\r\n/);
  assert.match(ny, /DTSTART;TZID=America\/New_York:20261002T190000\r\nDTEND;TZID=America\/New_York:20261002T220000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270701T035959Z\r\nEXDATE;TZID=America\/New_York:20261225T190000,20270101T190000\r\n/);
  const inUtc = unfold(buildIcs("x", [ITEMS[0]], { timeZone: "UTC" }));
  assert.doesNotMatch(inUtc, /VTIMEZONE|TZID/);
  assert.match(inUtc, new RegExp(`DTSTART:${ITEMS[0].start_at.replace(/[-:]/g, "").slice(0, 15)}Z`));
});

test("buildIcs: hostile text cannot break the file", () => {
  const ics = buildIcs("Evil\r\nX-INJECT:1", [{ uid: "a\r\nX-BAD:1", title: "Hi\r\nBEGIN:VEVENT\u0000", all_day: false, start_at: "2026-12-16T10:00:00.000Z", end_at: "2026-12-16T11:00:00.000Z", alarms: [-5, 1.5, 99999, 15] }, { uid: "bad", title: "skip me", all_day: false, start_at: "nope", end_at: "nope" }]);
  const lines = unfold(ics).split("\r\n");
  assert.ok(!lines.some((l) => /^(X-INJECT|X-BAD)/.test(l)));
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 1);
  assert.ok(lines.includes("SUMMARY:Hi\\nBEGIN:VEVENT"));
  assert.deepEqual(lines.filter((l) => l.startsWith("TRIGGER")), ["TRIGGER:-PT15M"]);
});

/** recur instances in the same shape parseIcs returns. */
function expected(rec: Recurring, uid: string, title: string, from: Date, to: Date): IcsOccurrence[] {
  return instances(rec, from, to, 5000).map((i) =>
    rec.all_day
      ? { uid, title, all_day: true, start_at: i.date, end_at: addDays(ymd(i.end), -1) }
      : { uid, title, all_day: false, start_at: i.start.toISOString(), end_at: i.end.toISOString() },
  );
}

test("buildIcs → parseIcs round trip gives the same occurrences as the app", () => {
  const from = local(2024, 1, 1);
  const to = local(2028, 12, 31);
  // UTC mode repeats in UTC, so it only matches the app where the device zone has no DST (Asia/Kolkata in npm test).
  const noDst = new Date(2027, 0, 1).getTimezoneOffset() === new Date(2027, 6, 1).getTimezoneOffset();
  for (const timeZone of noDst ? [undefined, "UTC"] : [undefined]) {
    const ics = buildIcs("Round trip", ITEMS, timeZone ? { timeZone } : {});
    const parsed = parseIcs(ics, from, to);
    for (const it of ITEMS) {
      const got = parsed.filter((o) => o.uid === it.uid);
      const want = expected(it.rec, it.uid, it.title, from, to);
      assert.deepEqual(got, want, `${it.uid} (${timeZone ?? "runtime zone"})`);
      assert.ok(want.length > 0);
    }
  }
});
