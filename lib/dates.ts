// Local-time date helpers. Pure: no React, no network. Dates are "YYYY-MM-DD" local days.

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export const pad = (n: number) => String(n).padStart(2, "0");

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isYmd(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}

/** Local calendar day of an instant. */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight at the start of a day. */
export function parseYmd(s: string): Date {
  const m = DATE_RE.exec(s);
  if (!m) throw new Error(`Bad date: ${s}`);
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

export function today(now: Date = new Date()): string {
  return ymd(now);
}

/** Calendar arithmetic on days (DST-safe). */
export function addDays(s: string, n: number): string {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function addMonths(s: string, n: number): string {
  const d = parseYmd(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return ymd(d);
}

/** Whole days from a to b (b - a). */
export function diffDays(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** 0 = Sunday. */
export function dow(s: string): number {
  return parseYmd(s).getDay();
}

/** Local instant for a day and "HH:MM". */
export function at(date: string, hhmm: string): Date {
  const d = parseYmd(date);
  const [h, m] = hhmm.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

/** "HH:MM" local. */
export function hm(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function startOfWeek(date: string, weekStarts: 0 | 1): string {
  const back = (dow(date) - weekStarts + 7) % 7;
  return addDays(date, -back);
}

/** 42 days (6 weeks) covering the month, starting on the week-start day. */
export function monthGrid(year: number, month0: number, weekStarts: 0 | 1): string[] {
  const first = ymd(new Date(year, month0, 1));
  const start = startOfWeek(first, weekStarts);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function weekdayHeaders(weekStarts: 0 | 1): string[] {
  return Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStarts) % 7]);
}

/** "7 pm", "7:30 pm" or "19:30". */
export function fmtTime(d: Date, f: "12h" | "24h" = "12h"): string {
  const h = d.getHours();
  const m = d.getMinutes();
  if (f === "24h") return `${pad(h)}:${pad(m)}`;
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${pad(m)} ${suffix}`;
}

/** "Fri 20 Dec", optionally with the year. */
export function fmtDate(s: string, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const d = parseYmd(s);
  const parts = [] as string[];
  if (opts.weekday !== false) parts.push(WEEKDAYS[d.getDay()]);
  parts.push(`${d.getDate()} ${MONTHS[d.getMonth()]}`);
  if (opts.year) parts.push(String(d.getFullYear()));
  return parts.join(" ");
}

/** "Today", "Tomorrow", "Yesterday", or "Fri 20 Dec" (with year when not this year). */
export function fmtDay(s: string, todayStr: string): string {
  const n = diffDays(todayStr, s);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  return fmtDate(s, { year: s.slice(0, 4) !== todayStr.slice(0, 4) });
}

export function fmtMonth(year: number, month0: number): string {
  return `${MONTHS_LONG[month0]} ${year}`;
}

/**
 * Human time range. All-day: "All day" or "20–22 Dec". Timed same day: "7–9 pm", "11 am – 1 pm".
 * Timed across days: "Fri 7 pm – Sat 1 am".
 */
export function fmtRange(o: { all_day: boolean; start: Date; end: Date }, f: "12h" | "24h" = "12h"): string {
  if (o.all_day) {
    const first = ymd(o.start);
    const last = addDays(ymd(o.end), -1);
    if (last <= first) return "All day";
    const a = parseYmd(first);
    const b = parseYmd(last);
    return a.getMonth() === b.getMonth()
      ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`
      : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
  }
  const sameDay = ymd(o.start) === ymd(new Date(o.end.getTime() - 1));
  if (!sameDay) return `${WEEKDAYS[o.start.getDay()]} ${fmtTime(o.start, f)} – ${WEEKDAYS[o.end.getDay()]} ${fmtTime(o.end, f)}`;
  if (f === "12h") {
    const sa = o.start.getHours() < 12 ? "am" : "pm";
    const ea = o.end.getHours() < 12 ? "am" : "pm";
    if (sa === ea) return `${fmtTime(o.start, f).replace(` ${sa}`, "")}–${fmtTime(o.end, f)}`;
  }
  return `${fmtTime(o.start, f)} – ${fmtTime(o.end, f)}`;
}

/** "now", "in 20 min", "in 3 h", "in 2 days", "20 min ago". */
export function relative(from: Date, to: Date): string {
  const min = Math.round((to.getTime() - from.getTime()) / 60_000);
  const abs = Math.abs(min);
  let s: string;
  if (abs < 1) return "now";
  if (abs < 60) s = `${abs} min`;
  else if (abs < 60 * 24) s = `${Math.round(abs / 60)} h`;
  else {
    const days = Math.round(abs / 1440);
    s = `${days} day${days === 1 ? "" : "s"}`;
  }
  return min > 0 ? `in ${s}` : `${s} ago`;
}

/** Value for <input type="datetime-local"> from an ISO instant. */
export function isoToLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${ymd(d)}T${hm(d)}`;
}

/** ISO instant from an <input type="datetime-local"> value ("YYYY-MM-DDTHH:MM"). */
export function localInputToIso(v: string): string {
  const [date, time] = v.split("T");
  return at(date, time).toISOString();
}

/** Reminder label: "At start", "30 min before", "2 h before", "1 day before", "1 week before". */
export function minutesLabel(min: number): string {
  if (min === 0) return "At start";
  if (min % 10080 === 0) return `${min / 10080} week${min === 10080 ? "" : "s"} before`;
  if (min % 1440 === 0) return `${min / 1440} day${min === 1440 ? "" : "s"} before`;
  if (min % 60 === 0) return `${min / 60} h before`;
  return `${min} min before`;
}

export const REMINDER_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080] as const;
