// Birthdays, anniversaries and other yearly dates. Pure.
import type { Data, Milestone } from "./types.ts";
import { diffDays, isYmd, pad } from "./dates.ts";
import { memberById } from "./people.ts";

export interface NextMilestone {
  date: string;
  /** 0 = today. */
  daysAway: number;
  /** Age turned / years together on that date; null when the year is unknown. */
  years: number | null;
}

const MD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Year, month (1-12) and day of a milestone date, or null when it can't be read. Year is null when unknown. */
function parts(m: Pick<Milestone, "date" | "year_known">): { year: number | null; month: number; day: number } | null {
  const r = typeof m?.date === "string" ? MD_RE.exec(m.date) : null;
  if (!r) return null;
  const month = +r[2];
  const day = +r[3];
  if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) return null;
  // A known year must make a real date (no Feb 29 in a non-leap year).
  if (m.year_known && month === 2 && day === 29 && !isLeap(+r[1])) return null;
  return { year: m.year_known ? +r[1] : null, month, day };
}

/** The milestone's date in a given year; Feb 29 falls on Feb 28 in non-leap years. */
function inYear(month: number, day: number, year: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day;
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(d)}`;
}

/** Next date on or after today. Feb 29 falls on Feb 28 in non-leap years. */
export function nextOccurrence(m: Pick<Milestone, "date" | "year_known">, today: string): NextMilestone {
  const p = parts(m);
  if (!p || !isYmd(today)) return { date: isYmd(today) ? today : "", daysAway: 0, years: null };
  const ty = +today.slice(0, 4);
  let date = inYear(p.month, p.day, ty);
  if (date < today) date = inYear(p.month, p.day, ty + 1);
  // A date set in the future (a wedding next spring) first happens on that date itself.
  if (p.year !== null && date < m.date) date = m.date;
  const years = p.year === null ? null : +date.slice(0, 4) - p.year;
  return { date, daysAway: diffDays(today, date), years };
}

/** Every yearly date in [fromDay, toDay] inclusive (never before the original date when year_known). */
export function milestoneDates(m: Pick<Milestone, "date" | "year_known">, fromDay: string, toDay: string): string[] {
  const p = parts(m);
  if (!p || !isYmd(fromDay) || !isYmd(toDay) || toDay < fromDay) return [];
  const out: string[] = [];
  const y0 = +fromDay.slice(0, 4);
  const y1 = +toDay.slice(0, 4);
  for (let y = y0; y <= y1; y++) {
    const d = inYear(p.month, p.day, y);
    if (d < fromDay || d > toDay) continue;
    if (p.year !== null && d < m.date) continue;
    out.push(d);
  }
  return out;
}

/**
 * Title for a calendar or list: birthday with member: "Asha's birthday" (+ " · turns 28" when years known);
 * anniversary: "<title> · 5 years"; other: title. years = null omits the suffix.
 */
export function milestoneLabel(m: Milestone, data: Pick<Data, "members">, years: number | null): string {
  const n = typeof years === "number" && Number.isFinite(years) && years > 0 ? years : null;
  if (m.kind === "birthday") {
    const member = memberById(data, m.member_id);
    const base = member ? `${member.display_name}'s birthday` : m.title;
    return n === null ? base : `${base} · turns ${n}`;
  }
  if (m.kind === "anniversary") return n === null ? m.title : `${m.title} · ${n} year${n === 1 ? "" : "s"}`;
  return m.title;
}

/** "Today", "Tomorrow", "in 12 days". */
export function countdownLabel(daysAway: number): string {
  if (daysAway === 0) return "Today";
  if (daysAway === 1) return "Tomorrow";
  if (daysAway === -1) return "Yesterday";
  if (daysAway < 0) return `${-daysAway} days ago`;
  return `in ${daysAway} days`;
}
