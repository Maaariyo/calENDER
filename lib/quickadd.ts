// Natural-language quick add: "Dinner Fri 7pm for 2h at Toit with Asha and Ravi". Pure and deterministic.
import type { Repeat } from "./types.ts";

export interface QuickAddResult {
  title: string;
  all_day: boolean;
  start: Date;
  /** Exclusive. All-day: midnight after the last day. */
  end: Date;
  location: string;
  /** Member ids recognised after "with". */
  attendees: string[];
  repeat: Repeat;
  /** Human chips for what was understood, e.g. ["Fri 20 Dec", "7–9 pm", "at Toit", "with Asha, Ravi"]. */
  understood: string[];
}

/**
 * Understands (case-insensitive, anywhere in the text):
 * - days: today, tonight (19:00 default), tomorrow, weekday names (next one after today; "next fri" = the one after that),
 *   "20 dec", "dec 20", "20/12" (day/month), "20/12/2027"; dates already past this year roll to next year.
 * - times: "7pm", "7:30 pm", "19:00", "noon", "midnight", ranges "7-9pm", "7pm-9pm", "from 7 to 9pm".
 * - duration: "for 2h", "for 90 min", "for 1.5 hours" (default 60 min, all-day = 1 day).
 * - "all day"; repeats: "daily", "every day", "weekly", "every week", "every fri" (weekly), "every 2 weeks",
 *   "monthly", "every month", "yearly", "every year".
 * - location: "at <place>" or "@ <place>" — but "at 7pm" is a time, not a place. Location runs to the next keyword.
 * - people: "with A, B and C" matched to members by display name (case-insensitive, first-name prefix ok).
 * No day and no time: today, next whole hour. A time with no day: today, or tomorrow if that time has passed.
 * Returns null when no title remains after removing the recognised parts.
 */
export function parseQuickAdd(text: string, now: Date, members: { id: string; display_name: string }[], defaultMinutes = 60): QuickAddResult | null {
  void text; void now; void members; void defaultMinutes;
  throw new Error("TODO quickadd.parseQuickAdd");
}
