// Busy lanes, "free together" ranges and the agenda's busy summary. Pure (no React), so node can check it directly.
import { addDays, fmtTime, isYmd, parseYmd } from "../../lib/dates.ts";
import { mergeIntervals, type Interval } from "../../lib/freetime.ts";
import type { Member, Occurrence, Settings } from "../../lib/types.ts";

/** At most this many busy lanes per day column (a group has at most 5 other people). */
export const MAX_LANES = 5;
/** "Free together" stretches shorter than this are not tinted. */
export const MIN_FREE_MINUTES = 30;

/** A stretch of one day in minutes from local midnight (wall clock), end exclusive. 0..1440. */
export interface DayRange {
  start: number;
  end: number;
}

/** A busy block placed in a lane of one day column. top/bottom are minutes from local midnight. */
export interface LaneBlock {
  occ: Occurrence;
  lane: number;
  top: number;
  bottom: number;
}

const wall = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Where an item sits on `day` (minutes, clipped to the day), with whether it starts before / ends after it. */
export function clipToDay(o: Pick<Occurrence, "start" | "end" | "all_day">, day: string): (DayRange & { openStart: boolean; openEnd: boolean }) | null {
  if (!isYmd(day)) return null;
  const dayStart = parseYmd(day).getTime();
  const dayEnd = parseYmd(addDays(day, 1)).getTime();
  const s = o.start.getTime();
  const e = o.end.getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s || s >= dayEnd || e <= dayStart) return null;
  if (o.all_day) return { start: 0, end: 1440, openStart: true, openEnd: true };
  const openStart = s < dayStart;
  const openEnd = e > dayEnd;
  const start = s <= dayStart ? 0 : Math.min(1440, wall(o.start));
  const end = e >= dayEnd ? 1440 : Math.max(start, Math.min(1440, wall(o.end)));
  return { start, end, openStart, openEnd };
}

/**
 * The people who get a lane: other members (not me) of the group with at least one busy block in `occ`, in member
 * order, at most MAX_LANES.
 */
export function laneMembers(occ: Occurrence[], members: Member[], myUserId: string): Member[] {
  const withBusy = new Set<string>();
  for (const o of occ) if (o.source === "busy" && o.busy) withBusy.add(o.busy.member_id);
  return members.filter((m) => m.user_id !== myUserId && withBusy.has(m.id)).slice(0, MAX_LANES);
}

/** Busy blocks of one day placed in their owner's lane (people without a lane are left out). All-day blocks fill the day. */
export function laneBlocks(list: Occurrence[], day: string, laneOf: Map<string, number>): LaneBlock[] {
  const out: LaneBlock[] = [];
  for (const o of list) {
    if (o.source !== "busy" || !o.busy) continue;
    const lane = laneOf.get(o.busy.member_id);
    if (lane === undefined) continue;
    const r = clipToDay(o, day);
    if (!r) continue;
    out.push({ occ: o, lane, top: r.start, bottom: r.end });
  }
  // Drawing order: rightmost lane first (a lane's widened tap area reaches left, so the lane to its left must sit
  // on top of it), and inside a lane longer blocks first, so a short block is drawn and tapped on top of a long one.
  return out.sort((a, b) => b.lane - a.lane || b.bottom - b.top - (a.bottom - a.top) || a.top - b.top);
}

function hhmmToMinutes(s: string): number | null {
  const m = typeof s === "string" ? /^(\d{1,2}):(\d{2})$/.exec(s.trim()) : null;
  if (!m) return null;
  const h = +m[1];
  const mi = +m[2];
  if (mi > 59 || h > 24 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

/**
 * For each day, the stretches inside the daily window [dayStart, dayEnd) when nobody in `busy` is busy (every
 * member free). Stretches shorter than MIN_FREE_MINUTES are dropped. Window times are wall-clock "HH:MM", so they
 * stay put across DST changes. An unreadable or empty window gives no ranges.
 */
export function freeTogether(busy: Record<string, Interval[]>, days: string[], dayStart: string, dayEnd: string): Map<string, DayRange[]> {
  const out = new Map<string, DayRange[]>();
  const startMin = hhmmToMinutes(dayStart);
  const endMin = hhmmToMinutes(dayEnd);
  if (startMin === null || endMin === null || endMin <= startMin) {
    for (const d of days) out.set(d, []);
    return out;
  }
  const all = mergeIntervals(Object.values(busy).flat()).map((i) => ({ s: i.start.getTime(), e: i.end.getTime() }));
  let k = 0;
  for (const day of [...days].sort()) {
    const ranges: DayRange[] = [];
    if (isYmd(day)) {
      const d = parseYmd(day);
      const ws = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, startMin).getTime();
      const we = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, endMin).getTime();
      const nextMidnight = parseYmd(addDays(day, 1)).getTime();
      const toMin = (t: number) => (t === ws ? startMin : t === we ? endMin : t >= nextMidnight ? 1440 : wall(new Date(t)));
      const push = (s: number, e: number) => {
        if (e - s < MIN_FREE_MINUTES * 60_000) return;
        const a = toMin(s);
        const b = toMin(e);
        if (b > a) ranges.push({ start: a, end: b });
      };
      while (k < all.length && all[k].e <= ws) k++;
      let cursor = ws;
      for (let j = k; j < all.length && all[j].s < we; j++) {
        if (all[j].s > cursor) push(cursor, all[j].s);
        cursor = Math.max(cursor, all[j].e);
        if (cursor >= we) break;
      }
      if (cursor < we) push(cursor, we);
    }
    out.set(day, ranges);
  }
  return out;
}

/** The part of `ranges` from `fromMinute` on (used to leave past time untinted). Same array when nothing is cut. */
export function rangesFrom(ranges: DayRange[], fromMinute: number): DayRange[] {
  if (!ranges.some((r) => r.start < fromMinute)) return ranges;
  const out: DayRange[] = [];
  for (const r of ranges) {
    if (r.end <= fromMinute) continue;
    out.push(r.start < fromMinute ? { start: fromMinute, end: r.end } : r);
  }
  return out;
}

function minuteTime(min: number, f: Settings["time_format"]): string {
  return fmtTime(new Date(2000, 0, 1, 0, min), f);
}

/** "10 am–6 pm", "2–4 pm", "14:00–16:00" for minutes from midnight. */
export function compactRange(start: number, end: number, f: Settings["time_format"]): string {
  const a = minuteTime(start, f);
  const b = minuteTime(end, f);
  if (f === "12h") {
    const sa = start % 1440 < 720 ? "am" : "pm";
    const ea = end % 1440 < 720 ? "am" : "pm";
    if (sa === ea) return `${a.replace(` ${sa}`, "")}–${b}`;
  }
  return `${a}–${b}`;
}

export interface BusySummaryEntry {
  member: Member;
  /** Each merged stretch: "10 am–6 pm", "7–8:30 pm", "all day", "from 10 pm", "until 6 am". */
  ranges: string[];
}

/**
 * One line per day for the agenda: each person's busy time that day, in member order, overlapping blocks merged.
 * `members` gives the order (and names); blocks of people not in it are left out.
 */
export function busySummary(list: Occurrence[], day: string, members: Member[], f: Settings["time_format"]): BusySummaryEntry[] {
  const pieces = new Map<string, (DayRange & { openStart: boolean; openEnd: boolean })[]>();
  for (const o of list) {
    if (o.source !== "busy" || !o.busy) continue;
    const r = clipToDay(o, day);
    if (!r) continue;
    const arr = pieces.get(o.busy.member_id);
    if (arr) arr.push(r);
    else pieces.set(o.busy.member_id, [r]);
  }
  const out: BusySummaryEntry[] = [];
  for (const m of members) {
    const arr = pieces.get(m.id);
    if (!arr) continue;
    arr.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged: typeof arr = [];
    for (const r of arr) {
      const last = merged[merged.length - 1];
      if (last && r.start <= last.end) {
        if (r.end > last.end || (r.end === last.end && r.openEnd)) {
          last.end = r.end;
          last.openEnd = r.openEnd;
        }
      } else merged.push({ ...r });
    }
    const ranges = merged.map((r) => {
      if (r.start === 0 && r.end === 1440) return "all day";
      if (r.openStart) return `until ${minuteTime(r.end, f)}`;
      if (r.openEnd) return `from ${minuteTime(r.start, f)}`;
      return compactRange(r.start, r.end, f);
    });
    out.push({ member: m, ranges });
  }
  return out;
}

/** "Asha" from "Asha Rao". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
