// Birthdays, anniversaries and other yearly dates. Pure.
import type { Data, Milestone } from "./types.ts";

export interface NextMilestone {
  date: string;
  /** 0 = today. */
  daysAway: number;
  /** Age turned / years together on that date; null when the year is unknown. */
  years: number | null;
}

/** Next date on or after today. Feb 29 falls on Feb 28 in non-leap years. */
export function nextOccurrence(m: Pick<Milestone, "date" | "year_known">, today: string): NextMilestone {
  void m; void today;
  throw new Error("TODO milestones.nextOccurrence");
}

/** Every yearly date in [fromDay, toDay] inclusive (never before the original date when year_known). */
export function milestoneDates(m: Pick<Milestone, "date" | "year_known">, fromDay: string, toDay: string): string[] {
  void m; void fromDay; void toDay;
  throw new Error("TODO milestones.milestoneDates");
}

/**
 * Title for a calendar or list: birthday with member: "Asha's birthday" (+ " · turns 28" when years known);
 * anniversary: "<title> · 5 years"; other: title. years = null omits the suffix.
 */
export function milestoneLabel(m: Milestone, data: Pick<Data, "members">, years: number | null): string {
  void m; void data; void years;
  throw new Error("TODO milestones.milestoneLabel");
}

/** "Today", "Tomorrow", "in 12 days". */
export function countdownLabel(daysAway: number): string {
  void daysAway;
  throw new Error("TODO milestones.countdownLabel");
}
