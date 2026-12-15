// iCalendar (RFC 5545) reading and writing. Pure TypeScript with no imports, shared by the app (lib/ics.ts)
// and the Supabase Edge Functions (Deno). Keep it dependency-free.

export type IcsRepeat = "none" | "daily" | "weekly" | "biweekly" | "monthly" | "yearly";

/** One occurrence read from a calendar file. Same conventions as lib/types.ts (all-day end_at is the LAST day, inclusive). */
export interface IcsOccurrence {
  uid: string;
  title: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
}

/**
 * Parses VEVENTs and unrolls repeats into occurrences overlapping [windowFrom, windowTo).
 * Supports: line unfolding, escaped text, DTSTART/DTEND/DURATION, VALUE=DATE, UTC "Z" times, TZID=<IANA zone>
 * (converted with Intl), floating times (treated as local), RRULE FREQ=DAILY|WEEKLY|MONTHLY|YEARLY with INTERVAL,
 * COUNT, UNTIL and BYDAY (weekly), EXDATE, RECURRENCE-ID overrides (replace that occurrence), STATUS:CANCELLED (skipped).
 * Unknown/unsupported rules: keep the first occurrence only. Never throws on bad input: skips the bad event.
 * At most `limit` occurrences, nearest to windowFrom first.
 */
export function parseIcs(text: string, windowFrom: Date, windowTo: Date, limit = 5000): IcsOccurrence[] {
  void text; void windowFrom; void windowTo; void limit;
  throw new Error("TODO ics.parseIcs");
}

export interface IcsItem {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
  repeat?: IcsRepeat;
  repeat_until?: string | null;
  skip_dates?: string[];
  /** Minutes before start. */
  alarms?: number[];
  updated_at?: string;
}

/**
 * A complete VCALENDAR (CRLF line endings, lines folded at 75 octets, text escaped). Timed events in UTC;
 * all-day as VALUE=DATE with exclusive DTEND. Monthly repeats on the 29th-31st use BYMONTHDAY so months without
 * that day are skipped (matching the app). skip_dates become EXDATE in the event's own form.
 */
export function buildIcs(calendarName: string, items: IcsItem[]): string {
  void calendarName; void items;
  throw new Error("TODO ics.buildIcs");
}
