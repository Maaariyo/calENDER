// What goes into one account's calendar feed. Pure (no Deno APIs), unit tested with Node (items.test.ts).
import type { IcsItem, IcsRepeat } from "../_shared/ics.ts";

export interface FeedMember {
  id: string;
  group_id: string;
}
export interface FeedGroup {
  id: string;
  name: string;
  emoji: string;
}
export interface FeedEvent {
  id: string;
  group_id: string | null;
  created_by: string;
  title: string;
  notes: string;
  location: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
  repeat: string;
  repeat_until: string | null;
  skip_dates: string[] | null;
  attendees: string[] | null;
  reminders: number[] | null;
  updated_at: string;
}
export interface FeedMilestone {
  id: string;
  group_id: string;
  title: string;
  date: string;
  remind_days: number[] | null;
  updated_at: string;
}

const REPEATS = new Set(["none", "daily", "weekly", "biweekly", "monthly", "yearly"]);

/**
 * The feed of `userId` (whose member rows are `mine`): group events they take part in (everyone, or listed as an
 * attendee), their own "Just me" events, and their groups' milestones as yearly all-day events. Reminders become
 * alarms (milestone reminders are days before, counted back from 09:00 on the day like the app).
 */
export function feedItems(userId: string, mine: FeedMember[], groups: FeedGroup[], events: FeedEvent[], milestones: FeedMilestone[]): IcsItem[] {
  const memberIn = new Map(mine.map((m) => [m.group_id, m.id]));
  const label = new Map(groups.map((g) => [g.id, `${g.emoji ? g.emoji + " " : ""}${g.name}`]));
  const items: IcsItem[] = [];

  for (const e of events) {
    if (e.group_id === null) {
      if (e.created_by !== userId) continue;
    } else {
      const me = memberIn.get(e.group_id);
      const attendees = e.attendees ?? [];
      if (!me || (attendees.length > 0 && !attendees.includes(me))) continue;
    }
    const group = e.group_id ? label.get(e.group_id) ?? "" : "";
    items.push({
      uid: `event-${e.id}@groupy`,
      title: e.title,
      description: [e.notes?.trim(), group].filter(Boolean).join("\n\n"),
      location: e.location || undefined,
      all_day: e.all_day,
      start_at: e.start_at,
      end_at: e.end_at,
      repeat: (REPEATS.has(e.repeat) ? e.repeat : "none") as IcsRepeat,
      repeat_until: e.repeat_until,
      skip_dates: e.skip_dates ?? [],
      alarms: e.reminders ?? [],
      updated_at: e.updated_at,
    });
  }

  for (const m of milestones) {
    if (!memberIn.has(m.group_id)) continue;
    items.push({
      uid: `milestone-${m.id}@groupy`,
      title: m.title,
      description: label.get(m.group_id) ?? "",
      all_day: true,
      start_at: m.date,
      end_at: m.date,
      repeat: "yearly",
      repeat_until: null,
      skip_dates: [],
      alarms: (m.remind_days ?? []).map((d) => d * 1440),
      updated_at: m.updated_at,
    });
  }
  return items;
}
