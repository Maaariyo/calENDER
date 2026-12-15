// Unrolls repeating events into concrete instances. Pure. See lib/types.ts for time conventions.
import type { GEvent } from "./types.ts";

export type Recurring = Pick<GEvent, "all_day" | "start_at" | "end_at" | "repeat" | "repeat_until" | "skip_dates">;

export interface Instance {
  /** Local start day of this instance (also the key used in skip_dates). */
  date: string;
  start: Date;
  /** Exclusive. All-day: local midnight after the last day. */
  end: Date;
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
  void e; void from; void to; void limit;
  throw new Error("TODO recur.instances");
}

/** First instance (the event as entered). */
export function firstInstance(e: Recurring): Instance {
  void e;
  throw new Error("TODO recur.firstInstance");
}

/** Duration in ms of one instance (all-day: whole days). */
export function durationMs(e: Recurring): number {
  void e;
  throw new Error("TODO recur.durationMs");
}

/** "Every week on Fri until 31 Dec", "Every month on the 15th", "Every 2 weeks", "" for none. */
export function repeatLabel(e: Recurring): string {
  void e;
  throw new Error("TODO recur.repeatLabel");
}
