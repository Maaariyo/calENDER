// Plans the reminders this device/account should get. Pure; the store sends the list to the server (web push)
// or schedules it on the phone (native apps).
import type { Data, PlannedNotification } from "./types.ts";
import { addDays, at, dow, fmtDate, fmtRange, isYmd, ymd, hm } from "./dates.ts";
import { milestoneDates, milestoneLabel } from "./milestones.ts";
import { groupById, isMine, myMember } from "./people.ts";
import { instances } from "./recur.ts";

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
const MAX_EVENT_REMINDER = 40_320; // 4 weeks, as the database allows
const MAX_MILESTONE_DAYS = 60;

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function validMinutes(list: unknown, max: number): number[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((m): m is number => Number.isInteger(m) && m >= 0 && m <= max))];
}

/**
 * Notifications for the next `days` days after `now` (fire_at > now), soonest first, at most `max`:
 * - each reminder of each event instance I take part in (people.isMine); key `ev:${id}:${date}:${minutes}@${HH:MM start}`
 *   (the start is in the key so an event moved later the same day gets a new reminder even after the old one was sent),
 *   title = event title, body = "<time range> · <group name or 'Just me'>", url = "/calendar/?date=<date>".
 *   All-day events count back from 09:00 on the first day.
 * - each remind_days of each milestone in my groups at 09:00 local; key `ms:${id}:${date}:${days}`.
 * - list items assigned to me with a due date, at 09:00 on that day, not done; key `li:${id}:${due_date}`.
 * - weekly digest (if settings.weekly_digest) next Sunday 19:00: "Your week ahead" with counts; key `digest:${date}`.
 * When the reminder fires on an earlier day than the event, the time range starts with the event's day
 * ("Fri 18 Dec, 7–9 pm · Flat 4B").
 */
export function planNotifications(data: Data, now: Date, days = 30, max = 2000): PlannedNotification[] {
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs) || !(days > 0) || !(max > 0)) return [];
  const horizon = nowMs + days * DAY_MS;
  const settings = data.me.profile.settings;
  const tf = settings?.time_format === "24h" ? "24h" : "12h";
  const out: (PlannedNotification & { t: number })[] = [];
  const add = (key: string, t: number, title: string, body: string, url: string) => {
    if (t > nowMs && t <= horizon) out.push({ key, fire_at: new Date(t).toISOString(), title: clip(title, 120), body: clip(body, 300), url, t });
  };
  const groupName = (gid: string | null) => (gid ? (groupById(data, gid)?.name ?? "Group") : "Just me");
  const myGroupIds = new Set(data.groups.map((g) => g.id));

  // Events I take part in.
  for (const e of data.events) {
    if (!isMine(data, e)) continue;
    const mins = validMinutes(e.reminders, MAX_EVENT_REMINDER);
    if (mins.length === 0) continue;
    const lead = Math.max(...mins) * MIN_MS;
    // Instances whose earliest reminder can still fall inside (now, horizon]. All-day reminders count from 09:00.
    for (const inst of instances(e, new Date(nowMs - DAY_MS), new Date(horizon + lead + DAY_MS), 5000)) {
      const base = e.all_day ? at(inst.date, "09:00").getTime() : inst.start.getTime();
      const range = fmtRange({ all_day: e.all_day, start: inst.start, end: inst.end }, tf);
      for (const m of mins) {
        const t = base - m * MIN_MS;
        const sameDay = ymd(new Date(t)) === inst.date;
        const when = sameDay ? range : `${fmtDate(inst.date)}, ${range}`;
        add(`ev:${e.id}:${inst.date}:${m}@${hm(new Date(base))}`, t, e.title, `${when} · ${groupName(e.group_id)}`, `/calendar/?date=${inst.date}`);
      }
    }
  }

  // Milestones in my groups, at 09:00 on each "days before".
  const today = ymd(now);
  const lastDay = ymd(new Date(horizon + MAX_MILESTONE_DAYS * DAY_MS));
  for (const ms of data.milestones) {
    if (!myGroupIds.has(ms.group_id)) continue;
    const before = validMinutes(ms.remind_days, MAX_MILESTONE_DAYS);
    if (before.length === 0) continue;
    for (const date of milestoneDates(ms, today, lastDay)) {
      const years = ms.year_known ? +date.slice(0, 4) - +ms.date.slice(0, 4) : null;
      const title = milestoneLabel(ms, data, years);
      for (const d of before) {
        const t = at(addDays(date, -d), "09:00").getTime();
        const when = d === 0 ? "Today" : d === 1 ? `Tomorrow, ${fmtDate(date)}` : `In ${d} days, ${fmtDate(date)}`;
        add(`ms:${ms.id}:${date}:${d}`, t, title, `${when} · ${groupName(ms.group_id)}`, `/calendar/?date=${date}`);
      }
    }
  }

  // List items assigned to me, due on a day.
  const lists = new Map(data.lists.map((l) => [l.id, l]));
  for (const it of data.items) {
    if (it.done || !it.assignee || !isYmd(it.due_date)) continue;
    if (!myGroupIds.has(it.group_id) || myMember(data, it.group_id)?.id !== it.assignee) continue;
    const list = lists.get(it.list_id);
    const where = [list?.name, groupName(it.group_id)].filter(Boolean).join(" · ");
    add(`li:${it.id}:${it.due_date}`, at(it.due_date, "09:00").getTime(), it.text, `Due today · ${where}`, list ? `/lists/?id=${list.id}` : "/lists/");
  }

  // Weekly digest: the coming Sunday at 19:00 (today if it's Sunday before 19:00).
  if (settings?.weekly_digest) {
    let sunday = addDays(today, (7 - dow(today)) % 7);
    if (at(sunday, "19:00").getTime() <= nowMs) sunday = addDays(sunday, 7);
    const fire = at(sunday, "19:00").getTime();
    if (fire <= horizon) {
      const weekFrom = at(addDays(sunday, 1), "00:00");
      const weekTo = at(addDays(sunday, 8), "00:00");
      const firstDay = addDays(sunday, 1);
      const lastWeekDay = addDays(sunday, 7);
      let events = 0;
      for (const e of data.events) {
        if (!isMine(data, e)) continue;
        events += instances(e, weekFrom, weekTo, 500).filter((i) => i.start.getTime() >= weekFrom.getTime()).length;
      }
      let milestones = 0;
      for (const ms of data.milestones) if (myGroupIds.has(ms.group_id)) milestones += milestoneDates(ms, firstDay, lastWeekDay).length;
      let todos = 0;
      for (const it of data.items) {
        if (it.done || !it.assignee || !isYmd(it.due_date) || it.due_date < firstDay || it.due_date > lastWeekDay) continue;
        if (myMember(data, it.group_id)?.id === it.assignee) todos++;
      }
      const parts = [
        events ? plural(events, "event", "events") : "",
        milestones ? plural(milestones, "milestone", "milestones") : "",
        todos ? plural(todos, "item due", "items due") : "",
      ].filter(Boolean);
      const body = parts.length
        ? `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]} this week.`
        : "Nothing planned yet. Open Groupy and plan something together.";
      add(`digest:${sunday}`, fire, "Your week ahead", body, "/");
    }
  }

  out.sort((a, b) => a.t - b.t || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out.slice(0, max).map(({ t: _t, ...n }) => n);
}
