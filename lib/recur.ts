// Unrolls repeating events into concrete instances. Pure. See lib/types.ts for time conventions.
import type { GEvent } from "./types.ts";
import { diffDays, isYmd, MONTHS, WEEKDAYS, ymd } from "./dates.ts";

export type Recurring = Pick<GEvent, "all_day" | "start_at" | "end_at" | "repeat" | "repeat_until" | "skip_dates">;

export interface Instance {
  /** Local start day of this instance (also the key used in skip_dates). */
  date: string;
  start: Date;
  /** Exclusive. All-day: local midnight after the last day. */
  end: Date;
}

const DAY_MS = 86_400_000;
/** Hard stop for one call, whatever the inputs. */
const MAX_STEPS = 200_000;

/** The event as entered, in local wall-clock parts. */
interface Base {
  allDay: boolean;
  /** Local wall-clock parts of the first start. */
  y: number;
  mo: number; // 0-based
  d: number;
  h: number;
  mi: number;
  s: number;
  ms: number;
  /** All-day: number of days covered (>= 1). */
  days: number;
  /** Timed: length in ms (>= 0). */
  dur: number;
  /** End before start: only the first instance, zero length (timed) or one day (all-day). */
  bad: boolean;
}

function dayPart(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const head = s.slice(0, 10);
  if (head.length === s.length) return isYmd(s) ? s : null;
  return isYmd(head) ? head : null;
}

function parseBase(e: Recurring): Base | null {
  if (!e || typeof e !== "object") return null;
  if (e.all_day) {
    const sd = dayPart(e.start_at);
    if (!sd) return null;
    const ed = dayPart(e.end_at);
    const bad = !ed || ed < sd;
    const [y, mo, d] = sd.split("-").map(Number);
    return { allDay: true, y, mo: mo - 1, d, h: 0, mi: 0, s: 0, ms: 0, days: bad ? 1 : diffDays(sd, ed!) + 1, dur: 0, bad };
  }
  const start = new Date(e.start_at);
  if (typeof e.start_at !== "string" || Number.isNaN(start.getTime())) return null;
  const end = new Date(e.end_at);
  const endMs = typeof e.end_at === "string" ? end.getTime() : NaN;
  const bad = Number.isNaN(endMs) || endMs < start.getTime();
  return {
    allDay: false,
    y: start.getFullYear(),
    mo: start.getMonth(),
    d: start.getDate(),
    h: start.getHours(),
    mi: start.getMinutes(),
    s: start.getSeconds(),
    ms: start.getMilliseconds(),
    days: 1,
    dur: bad ? 0 : endMs - start.getTime(),
    bad,
  };
}

/** The instance that starts on local day (y, mo, d), keeping the first start's wall-clock time. */
function instanceOn(b: Base, y: number, mo: number, d: number): Instance {
  if (b.allDay) {
    const start = new Date(y, mo, d);
    return { date: ymd(start), start, end: new Date(y, mo, d + b.days) };
  }
  // The Date constructor keeps local wall-clock time across DST and normalises day/month overflow.
  const start = new Date(y, mo, d, b.h, b.mi, b.s, b.ms);
  const day = new Date(y, mo, d);
  return { date: ymd(day), start, end: new Date(start.getTime() + b.dur) };
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y: number, mo: number) => new Date(y, mo + 1, 0).getDate();

function overlaps(i: Instance, from: number, to: number): boolean {
  const s = i.start.getTime();
  const e = i.end.getTime();
  if (s >= to) return false;
  return e > from || (e === s && s >= from);
}

/**
 * Every instance that overlaps [from, to). Repeats keep the local wall-clock time across DST.
 * - daily / weekly / biweekly step by 1 / 7 / 14 days from the first start day.
 * - monthly keeps the day of month and SKIPS months without that day (31st -> no instance in 30-day months).
 * - yearly keeps month+day; Feb 29 occurs only in leap years.
 * - repeat_until (inclusive, a date) stops instances starting after that day. skip_dates removes instances.
 * - Never returns more than `limit` instances. Ill-formed events (end before start) yield a single instance of zero length... never throws.
 */
export function instances(e: Recurring, from: Date, to: Date, limit = 1000): Instance[] {
  try {
    const b = parseBase(e);
    const f = from instanceof Date ? from.getTime() : NaN;
    const t = to instanceof Date ? to.getTime() : NaN;
    if (!b || Number.isNaN(f) || Number.isNaN(t) || f >= t || !(limit > 0)) return [];

    const repeat = b.bad ? "none" : e.repeat;
    const out: Instance[] = [];
    const first = instanceOn(b, b.y, b.mo, b.d);
    if (repeat !== "daily" && repeat !== "weekly" && repeat !== "biweekly" && repeat !== "monthly" && repeat !== "yearly") {
      return overlaps(first, f, t) ? [first] : [];
    }

    const until = isYmd(e.repeat_until) ? e.repeat_until : null;
    const skip = new Set(Array.isArray(e.skip_dates) ? e.skip_dates.filter((x) => typeof x === "string") : []);
    const span = b.allDay ? b.days * DAY_MS : b.dur;
    // Start a little before the first instance that can reach `from`: DST moves instances by an hour at most,
    // and one step back more than covers it.
    const reach = new Date(f - span);

    let k = 0;
    let next: (k: number) => Instance | null;
    if (repeat === "monthly") {
      k = Math.max(0, (reach.getFullYear() - b.y) * 12 + (reach.getMonth() - b.mo) - 1);
      next = (k) => {
        const m = b.mo + k;
        const y = b.y + Math.floor(m / 12);
        const mo = ((m % 12) + 12) % 12;
        return b.d > daysInMonth(y, mo) ? null : instanceOn(b, y, mo, b.d);
      };
    } else if (repeat === "yearly") {
      k = Math.max(0, reach.getFullYear() - b.y - 1);
      next = (k) => {
        const y = b.y + k;
        if (b.mo === 1 && b.d === 29 && !isLeap(y)) return null;
        return instanceOn(b, y, b.mo, b.d);
      };
    } else {
      const step = repeat === "daily" ? 1 : repeat === "weekly" ? 7 : 14;
      k = Math.max(0, Math.floor((f - span - first.start.getTime()) / (step * DAY_MS)) - 1);
      next = (k) => instanceOn(b, b.y, b.mo, b.d + k * step);
    }

    for (let steps = 0; steps < MAX_STEPS; steps++, k++) {
      const inst = next(k);
      if (!inst) continue;
      if (inst.start.getTime() >= t) break;
      // The event as entered always counts, even if "until" was set before it.
      if (k > 0 && until && inst.date > until) break;
      if (skip.has(inst.date)) continue;
      if (overlaps(inst, f, t)) {
        out.push(inst);
        if (out.length >= limit) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * First instance (the event as entered). An event whose start can't be read gives an instance with an empty
 * date and invalid Dates (never throws).
 */
export function firstInstance(e: Recurring): Instance {
  const b = parseBase(e);
  if (!b) return { date: "", start: new Date(NaN), end: new Date(NaN) };
  return instanceOn(b, b.y, b.mo, b.d);
}

/** Duration in ms of one instance (all-day: whole days). */
export function durationMs(e: Recurring): number {
  const b = parseBase(e);
  if (!b) return 0;
  return b.allDay ? b.days * DAY_MS : b.dur;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** "Every week on Fri until 31 Dec", "Every month on the 15th", "Every 2 weeks", "" for none. */
export function repeatLabel(e: Recurring): string {
  const b = parseBase(e);
  const first = b ? instanceOn(b, b.y, b.mo, b.d) : null;
  const wd = first ? WEEKDAYS[first.start.getDay()] : "";
  let label: string;
  switch (e?.repeat) {
    case "daily":
      label = "Every day";
      break;
    case "weekly":
      label = wd ? `Every week on ${wd}` : "Every week";
      break;
    case "biweekly":
      label = wd ? `Every 2 weeks on ${wd}` : "Every 2 weeks";
      break;
    case "monthly":
      label = b ? `Every month on the ${ordinal(b.d)}` : "Every month";
      break;
    case "yearly":
      label = b ? `Every year on ${b.d} ${MONTHS[b.mo]}` : "Every year";
      break;
    default:
      return "";
  }
  if (isYmd(e.repeat_until)) {
    const [uy, um, ud] = e.repeat_until.split("-").map(Number);
    label += ` until ${ud} ${MONTHS[um - 1]}${b && uy !== b.y ? ` ${uy}` : ""}`;
  }
  return label;
}
