// Plans the reminders this device/account should get. Pure; the store sends the list to the server (web push)
// or schedules it on the phone (native apps).
import type { Data, PlannedNotification } from "./types.ts";

/**
 * Notifications for the next `days` days after `now` (fire_at > now), soonest first, at most `max`:
 * - each reminder of each event instance I take part in (people.isMine); key `ev:${id}:${date}:${minutes}`,
 *   title = event title, body = "<time range> · <group name or 'Just me'>", url = "/calendar/?date=<date>".
 *   All-day events count back from 09:00 on the first day.
 * - each remind_days of each milestone in my groups at 09:00 local; key `ms:${id}:${date}:${days}`.
 * - list items assigned to me with a due date, at 09:00 on that day, not done; key `li:${id}:${due_date}`.
 * - weekly digest (if settings.weekly_digest) next Sunday 19:00: "Your week ahead" with counts; key `digest:${date}`.
 */
export function planNotifications(data: Data, now: Date, days = 30, max = 2000): PlannedNotification[] {
  void data; void now; void days; void max;
  throw new Error("TODO reminders.planNotifications");
}
