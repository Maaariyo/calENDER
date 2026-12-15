// Builds the list of things to draw on a calendar or agenda. Pure.
import type { BusyBlock, Data, Occurrence } from "./types.ts";
import { addDays, diffDays, isYmd, parseYmd, ymd } from "./dates.ts";
import { milestoneDates, milestoneLabel } from "./milestones.ts";
import { attendeesOf, eventColor, groupById, memberById } from "./people.ts";
import { instances, type Recurring } from "./recur.ts";

export interface AgendaOptions {
  /** "all" = every group I'm in plus my own items; otherwise only these groups (my own items still show when includePersonal). */
  groups: "all" | string[];
  /** My "Just me" events. */
  includePersonal: boolean;
  /** My connected calendars (Data.external). */
  includeExternal: boolean;
  /** Group milestones (birthdays, anniversaries) as all-day items. */
  includeMilestones: boolean;
  /** Other members' busy blocks (from Repo.loadBusy). */
  includeBusy: boolean;
  /** When set, group events are shown only if at least one of these members attends (busy blocks only for these members). */
  members?: string[];
}

export const DEFAULT_AGENDA: AgendaOptions = { groups: "all", includePersonal: true, includeExternal: true, includeMilestones: true, includeBusy: true };

const FALLBACK_COLOR = "#a78bfa";

/** A single (non-repeating) item as a Recurring, so it goes through the same time rules. */
function single(x: { all_day: boolean; start_at: string; end_at: string }): Recurring {
  return { all_day: x.all_day, start_at: x.start_at, end_at: x.end_at, repeat: "none", repeat_until: null, skip_dates: [] };
}

/** Sort order for calendars: by start day, all-day first, then start time, then title. */
export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
  const ds = a.start.getTime() - b.start.getTime();
  if (ds !== 0) return ds;
  const t = a.title.localeCompare(b.title);
  if (t !== 0) return t;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * Every occurrence overlapping [from, to), sorted by start (all-day before timed on the same day, then title).
 * Group events: source "event", color from people.eventColor. "Just me": group_id null.
 * External: source "external", color of its CalendarSource (skip disabled sources).
 * Milestones: source "milestone", all-day, title from milestones.milestoneLabel, group colour.
 * Busy: source "busy", title = block.title ?? "Busy", color = that member's colour.
 * Keys are unique and stable: `${source}:${id}:${date}` (busy: `busy:${member_id}:${start_at}`).
 * An empty `members` list means no member filter. A second busy block of the same member starting at the same
 * moment gets `:2`, `:3`... appended to its key; exact duplicates are dropped.
 */
export function buildOccurrences(data: Data, busy: BusyBlock[], from: Date, to: Date, opts: AgendaOptions = DEFAULT_AGENDA): Occurrence[] {
  if (!(from instanceof Date) || !(to instanceof Date) || !(from.getTime() < to.getTime())) return [];
  const myGroups = new Set(data.groups.map((g) => g.id));
  const wanted = opts.groups === "all" ? null : new Set(opts.groups);
  const inScope = (gid: string) => myGroups.has(gid) && (!wanted || wanted.has(gid));
  const memberFilter = opts.members && opts.members.length > 0 ? new Set(opts.members) : null;
  const out: Occurrence[] = [];

  for (const e of data.events) {
    if (e.group_id) {
      if (!inScope(e.group_id)) continue;
      if (memberFilter && !attendeesOf(data, e).some((m) => memberFilter.has(m.id))) continue;
    } else if (!opts.includePersonal || e.created_by !== data.me.user_id) {
      continue;
    }
    const color = eventColor(data, e);
    for (const inst of instances(e, from, to)) {
      out.push({
        key: `event:${e.id}:${inst.date}`,
        source: "event",
        date: inst.date,
        start: inst.start,
        end: inst.end,
        all_day: e.all_day,
        title: e.title,
        group_id: e.group_id,
        color,
        event: e,
      });
    }
  }

  if (opts.includeExternal) {
    const sources = new Map(data.sources.map((s) => [s.id, s]));
    for (const x of data.external) {
      const src = sources.get(x.source_id);
      if (!src || !src.enabled) continue;
      const inst = instances(single(x), from, to, 1)[0];
      if (!inst) continue;
      out.push({
        key: `external:${x.id}:${inst.date}`,
        source: "external",
        date: inst.date,
        start: inst.start,
        end: inst.end,
        all_day: x.all_day,
        title: x.title,
        group_id: null,
        color: src.color || FALLBACK_COLOR,
        external: x,
      });
    }
  }

  if (opts.includeMilestones) {
    const fromDay = ymd(from);
    const toDay = ymd(new Date(to.getTime() - 1));
    for (const m of data.milestones) {
      if (!inScope(m.group_id)) continue;
      const color = groupById(data, m.group_id)?.color ?? FALLBACK_COLOR;
      for (const date of milestoneDates(m, fromDay, toDay)) {
        const start = parseYmd(date);
        const end = parseYmd(addDays(date, 1));
        if (!(start.getTime() < to.getTime() && end.getTime() > from.getTime())) continue;
        const years = m.year_known ? +date.slice(0, 4) - +m.date.slice(0, 4) : null;
        out.push({
          key: `milestone:${m.id}:${date}`,
          source: "milestone",
          date,
          start,
          end,
          all_day: true,
          title: milestoneLabel(m, data, years),
          group_id: m.group_id,
          color,
          milestone: m,
        });
      }
    }
  }

  if (opts.includeBusy) {
    const seen = new Set<string>();
    const keyCount = new Map<string, number>();
    for (const b of busy) {
      if (!inScope(b.group_id)) continue;
      if (memberFilter && !memberFilter.has(b.member_id)) continue;
      const inst = instances(single(b), from, to, 1)[0];
      if (!inst) continue;
      const signature = [b.group_id, b.member_id, b.all_day, b.start_at, b.end_at, b.title ?? "", b.source].join("|");
      if (seen.has(signature)) continue;
      seen.add(signature);
      const baseKey = `busy:${b.member_id}:${b.start_at}`;
      const n = (keyCount.get(baseKey) ?? 0) + 1;
      keyCount.set(baseKey, n);
      out.push({
        key: n === 1 ? baseKey : `${baseKey}:${n}`,
        source: "busy",
        date: inst.date,
        start: inst.start,
        end: inst.end,
        all_day: b.all_day,
        title: b.title ?? "Busy",
        group_id: b.group_id,
        color: memberById(data, b.member_id)?.color ?? groupById(data, b.group_id)?.color ?? FALLBACK_COLOR,
        busy: b,
      });
    }
  }

  return out.sort(compareOccurrences);
}

/** Longest range byDay will fill (about 10 years), so bad input can't hang the screen. */
const MAX_DAYS = 3700;

/**
 * Groups occurrences by local day for days in [fromDay, toDay] (inclusive). A multi-day item appears on every
 * day it covers. Days with nothing map to []. Order inside a day is preserved.
 */
export function byDay(occ: Occurrence[], fromDay: string, toDay: string): Map<string, Occurrence[]> {
  const map = new Map<string, Occurrence[]>();
  if (!isYmd(fromDay) || !isYmd(toDay) || toDay < fromDay) return map;
  const last = diffDays(fromDay, toDay) > MAX_DAYS ? addDays(fromDay, MAX_DAYS) : toDay;
  for (let d = fromDay; d <= last; d = addDays(d, 1)) map.set(d, []);
  for (const o of occ) {
    const s = o.start.getTime();
    const e = o.end.getTime();
    if (Number.isNaN(s) || Number.isNaN(e)) continue;
    const firstDay = ymd(o.start);
    // The end is exclusive: an item ending at midnight does not spill into the next day.
    const lastDay = e > s ? ymd(new Date(e - 1)) : firstDay;
    const endDay = lastDay > last ? last : lastDay;
    for (let d = firstDay < fromDay ? fromDay : firstDay; d <= endDay; d = addDays(d, 1)) map.get(d)?.push(o);
  }
  return map;
}

/** Smallest block height (minutes) the grid draws; layoutDay uses it to decide what visually collides. */
export const MIN_BLOCK_MINUTES = 15;

/**
 * Lays out timed occurrences of ONE day into side-by-side columns for a day/week grid.
 * Returns for each occurrence its column index and the number of columns in its overlap cluster.
 * Sorted by top, longer items first on ties. Short items count as MIN_BLOCK_MINUTES tall when deciding overlap.
 */
export function layoutDay(occ: Occurrence[], day: string): { occ: Occurrence; col: number; cols: number; top: number; height: number }[] {
  // top/height are minutes from local midnight of `day`, clipped to [0, 1440].
  if (!isYmd(day)) return [];
  const dayStart = parseYmd(day).getTime();
  const dayEnd = parseYmd(addDays(day, 1)).getTime();
  const wallMinutes = (d: Date) => d.getHours() * 60 + d.getMinutes();

  const items = occ
    .filter((o) => {
      if (o.all_day) return false;
      const s = o.start.getTime();
      const e = o.end.getTime();
      if (Number.isNaN(s) || Number.isNaN(e) || s >= dayEnd) return false;
      return e > dayStart || (e === s && s >= dayStart);
    })
    .map((o) => {
      const top = o.start.getTime() <= dayStart ? 0 : Math.min(1440, wallMinutes(o.start));
      const bottom = o.end.getTime() >= dayEnd ? 1440 : Math.max(top, Math.min(1440, wallMinutes(o.end)));
      return { occ: o, top, bottom, col: 0, cols: 1, visEnd: Math.min(1440, Math.max(bottom, top + MIN_BLOCK_MINUTES)) };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom || (a.occ.key < b.occ.key ? -1 : a.occ.key > b.occ.key ? 1 : 0));

  let cluster: typeof items = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const it of cluster) it.cols = colEnds.length;
    cluster = [];
    colEnds = [];
    clusterEnd = -1;
  };
  for (const it of items) {
    if (cluster.length > 0 && it.top >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= it.top);
    if (col < 0) {
      col = colEnds.length;
      colEnds.push(it.visEnd);
    } else {
      colEnds[col] = it.visEnd;
    }
    it.col = col;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.visEnd);
  }
  flush();

  return items.map(({ occ: o, col, cols, top, bottom }) => ({ occ: o, col, cols, top, height: bottom - top }));
}
