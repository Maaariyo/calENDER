"use client";

import type { CSSProperties } from "react";
import { fmtDate, fmtRange, fmtTime, MONTHS, pad, parseYmd, ymd } from "@/lib/dates";
import { attendeesOf, groupById, memberById } from "@/lib/people";
import { DEFAULT_SETTINGS, type Data, type Occurrence, type Settings } from "@/lib/types";
import { cx } from "@/components/ui";

export type CalendarView = "month" | "week" | "day" | "agenda";

export const CALENDAR_VIEWS: { id: CalendarView; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
  { id: "agenda", label: "Agenda" },
];

export function isCalendarView(v: unknown): v is CalendarView {
  return v === "month" || v === "week" || v === "day" || v === "agenda";
}

/** How many days the agenda shows from the chosen date. */
export const AGENDA_DAYS = 60;

/** Pixels per hour in the week and day grids. */
export const HOUR_PX = 48;

/** Profile settings with defaults filled in (older rows may miss newer keys). */
export function settingsOf(data: Data): Settings {
  return { ...DEFAULT_SETTINGS, ...(data.me.profile.settings ?? {}) };
}

/** Inside one day: real events first, busy blocks last, so a month cell's 3 bars show what matters most. */
const SOURCE_ORDER: Record<Occurrence["source"], number> = { event: 0, milestone: 1, external: 2, busy: 3 };

export function bySourcePriority(list: Occurrence[]): Occurrence[] {
  return [...list].sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]);
}

/** Name of the member a busy block belongs to. */
export function busyOwner(o: Occurrence, data: Data): string {
  return (o.busy && memberById(data, o.busy.member_id)?.display_name) || "Someone";
}

/** Short text drawn on a block: the title, or "Asha · Busy" for someone's busy time. */
export function blockText(o: Occurrence, data: Data): string {
  return o.source === "busy" ? `${busyOwner(o, data)} · ${o.title}` : o.title;
}

/** Where an occurrence comes from: group name, "Just me", calendar name or member. */
export function occContext(o: Occurrence, data: Data): string {
  const group = groupById(data, o.group_id);
  const groupName = group ? `${group.emoji ? `${group.emoji} ` : ""}${group.name}` : "";
  switch (o.source) {
    case "event":
      return groupName || "Just me";
    case "external": {
      const src = o.external ? data.sources.find((s) => s.id === o.external!.source_id) : undefined;
      return src ? `Your calendar “${src.name}”` : "Your calendar";
    }
    case "milestone":
      return groupName ? `Milestone · ${groupName}` : "Milestone";
    case "busy":
      return groupName ? `${busyOwner(o, data)} · ${groupName}` : busyOwner(o, data);
  }
}

/** Time text for an occurrence on a given day (multi-day items say how they continue). */
export function occTime(o: Occurrence, day: string, f: Settings["time_format"]): string {
  if (o.all_day) return "All day";
  const startDay = ymd(o.start);
  const lastDay = ymd(new Date(Math.max(o.start.getTime(), o.end.getTime() - 1)));
  if (startDay === lastDay) return fmtTime(o.start, f);
  if (day === startDay) return `From ${fmtTime(o.start, f)}`;
  if (day === lastDay) return `Until ${fmtTime(o.end, f)}`;
  return "All day";
}

/** Full sentence for screen readers and tooltips. */
export function occLabel(o: Occurrence, data: Data, f: Settings["time_format"]): string {
  const when = `${fmtDate(ymd(o.start))}, ${fmtRange(o, f)}`;
  const parts = [o.source === "busy" ? `${busyOwner(o, data)}: ${o.title}` : o.title, when, occContext(o, data)];
  if (o.source === "event" && o.event?.group_id) {
    const people = attendeesOf(data, o.event);
    if (people.length) parts.push(`with ${people.map((m) => m.display_name).join(", ")}`);
  }
  if (o.source === "event" && o.event?.kind === "plan") parts.push("plan");
  return parts.join(", ");
}

/** Classes for a coloured block. Busy blocks are striped (globals.css .busy-stripes) in the member's colour. */
export function blockClass(o: Occurrence, className?: string): string {
  return cx("border-l-[3px] text-ink", o.source === "busy" && "busy-stripes", className);
}

/** Colours for a block: tinted fill for events, stripes for busy time, a solid edge in either case. */
export function blockStyle(o: Occurrence): CSSProperties {
  if (o.source === "busy") return { ["--busy" as string]: o.color, borderLeftColor: o.color } as CSSProperties;
  return { background: `color-mix(in srgb, ${o.color} 26%, #000)`, borderLeftColor: o.color };
}

/** "14–20 Dec 2026", "28 Nov – 4 Dec 2026", "29 Dec 2026 – 4 Jan 2027". */
export function rangeTitle(first: string, last: string): string {
  const a = parseYmd(first);
  const b = parseYmd(last);
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getMonth() !== b.getMonth()) return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
}

/** "HH:MM" for minutes from midnight. */
export function hhmm(minutes: number): string {
  const m = Math.max(0, Math.min(1439, Math.round(minutes)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Label for an hour line in the grid: "7 am" or "07:00". */
export function hourLabel(h: number, f: Settings["time_format"]): string {
  if (f === "24h") return `${pad(h)}:00`;
  const suffix = h < 12 ? "am" : "pm";
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
}

/**
 * Under "All groups", someone who shares two of my groups would show the same busy time once per group. Keep one
 * block per person and time, preferring the one that shows a title.
 */
export function dedupeBusy(occ: Occurrence[], data: Data): Occurrence[] {
  const userOf = new Map(data.members.map((m) => [m.id, m.user_id]));
  const kept = new Map<string, number>();
  const out: Occurrence[] = [];
  for (const o of occ) {
    const user = o.source === "busy" && o.busy ? userOf.get(o.busy.member_id) : null;
    if (!user || !o.busy) {
      out.push(o);
      continue;
    }
    const k = `${user}|${o.busy.all_day}|${o.busy.start_at}|${o.busy.end_at}`;
    const at = kept.get(k);
    if (at === undefined) {
      kept.set(k, out.length);
      out.push(o);
    } else if (out[at].busy?.title === null && o.busy.title !== null) {
      out[at] = o;
    }
  }
  return out;
}
