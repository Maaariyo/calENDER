// "Find a time": slots when the chosen members are all free. Pure; this is Groupy's planner (no AI needed).
import { addDays, isYmd, parseYmd } from "./dates.ts";

export interface Interval {
  start: Date;
  end: Date;
}

export interface FreeSlot {
  start: Date;
  end: Date;
  /** Member ids free for the whole slot, in the order given. */
  free: string[];
  /** Member ids busy at some point during the slot. */
  busy: string[];
}

export interface FindTimesInput {
  /** First day to search ("YYYY-MM-DD"). */
  from: string;
  /** Number of days to search, 1..60. */
  days: number;
  durationMin: number;
  /** Daily window, "HH:MM". If dayEnd <= dayStart the window runs past midnight is NOT supported: return []. */
  dayStart: string;
  dayEnd: string;
  /** Candidate start times are on multiples of this from dayStart. Default 30. */
  stepMin?: number;
  members: string[];
  busyByMember: Record<string, Interval[]>;
  /** Slots starting before now are skipped. */
  now: Date;
  /** Minimum number of members free. Default members.length (everyone). */
  minFree?: number;
  /** Default 12. */
  limit?: number;
}

const ms = (d: unknown): number => (d instanceof Date ? d.getTime() : typeof d === "string" ? new Date(d).getTime() : NaN);

/** Merges overlapping or touching intervals; drops empty ones. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const valid: { s: number; e: number }[] = [];
  for (const i of Array.isArray(list) ? list : []) {
    if (!i) continue;
    const s = ms(i.start);
    const e = ms(i.end);
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) continue;
    valid.push({ s, e });
  }
  valid.sort((a, b) => a.s - b.s || a.e - b.e);
  const out: { s: number; e: number }[] = [];
  for (const v of valid) {
    const last = out[out.length - 1];
    if (last && v.s <= last.e) {
      if (v.e > last.e) last.e = v.e;
    } else {
      out.push({ ...v });
    }
  }
  return out.map((v) => ({ start: new Date(v.s), end: new Date(v.e) }));
}

/**
 * A busy block, event or external event as an interval. All-day items cover whole local days: from midnight on
 * the first day to midnight after the last (end_at is the last day, inclusive). Null when it can't be read.
 */
export function toInterval(x: { all_day: boolean; start_at: string; end_at: string }): Interval | null {
  if (x.all_day) {
    const first = typeof x.start_at === "string" ? x.start_at.slice(0, 10) : "";
    const lastRaw = typeof x.end_at === "string" ? x.end_at.slice(0, 10) : "";
    if (!isYmd(first)) return null;
    const last = isYmd(lastRaw) && lastRaw >= first ? lastRaw : first;
    return { start: parseYmd(first), end: parseYmd(addDays(last, 1)) };
  }
  const s = ms(x.start_at);
  const e = ms(x.end_at);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
  return { start: new Date(s), end: new Date(e) };
}

function hhmmToMinutes(s: string): number | null {
  const m = typeof s === "string" ? /^(\d{1,2}):(\d{2})$/.exec(s.trim()) : null;
  if (!m) return null;
  const h = +m[1];
  const mi = +m[2];
  if (mi > 59 || h > 24 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

/** True when a sorted, merged list has any interval overlapping [s, e). */
function overlapsAny(list: { s: number; e: number }[], s: number, e: number): boolean {
  // First interval that ends after s.
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].e <= s) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length && list[lo].s < e;
}

/**
 * Candidate slots, best first: more members free first, then earlier start. Non-overlapping: once a slot is
 * chosen, later candidates overlapping it with the same free set are skipped, so results are spread out.
 * All-day busy blocks count as busy for the whole day (give them as whole-day intervals, e.g. with toInterval).
 * Candidate starts are wall-clock times dayStart + k * stepMin, so they stay aligned across DST changes.
 */
export function findTimes(input: FindTimesInput): FreeSlot[] {
  try {
    const days = Math.min(60, Math.floor(input.days));
    if (!(days >= 1) || !isYmd(input.from)) return [];
    const durMs = Math.round(input.durationMin * 60_000);
    if (!(durMs > 0)) return [];
    const startMin = hhmmToMinutes(input.dayStart);
    const endMin = hhmmToMinutes(input.dayEnd);
    if (startMin === null || endMin === null || endMin <= startMin) return [];
    const step = input.stepMin && input.stepMin > 0 ? Math.max(1, Math.round(input.stepMin)) : 30;
    const members = [...new Set(Array.isArray(input.members) ? input.members : [])];
    if (members.length === 0) return [];
    const minFree = Math.min(members.length, Math.max(1, Math.floor(input.minFree ?? members.length)));
    const limit = input.limit ?? 12;
    if (!(limit > 0)) return [];
    const now = ms(input.now);
    const nowMs = Number.isNaN(now) ? -Infinity : now;

    const busy = new Map<string, { s: number; e: number }[]>();
    for (const id of members) {
      busy.set(
        id,
        mergeIntervals(input.busyByMember?.[id] ?? []).map((i) => ({ s: i.start.getTime(), e: i.end.getTime() })),
      );
    }

    const candidates: { s: number; e: number; free: string[]; busy: string[] }[] = [];
    const seenStarts = new Set<number>();
    for (let di = 0; di < days; di++) {
      const day = parseYmd(addDays(input.from, di));
      const y = day.getFullYear();
      const mo = day.getMonth();
      const d = day.getDate();
      const windowEnd = new Date(y, mo, d, 0, endMin).getTime();
      for (let min = startMin; min < endMin; min += step) {
        const s = new Date(y, mo, d, 0, min).getTime();
        const e = s + durMs;
        if (e > windowEnd) break;
        // On the spring-forward day two wall times can map to the same instant.
        if (s < nowMs || seenStarts.has(s)) continue;
        seenStarts.add(s);
        const free: string[] = [];
        const taken: string[] = [];
        for (const id of members) (overlapsAny(busy.get(id)!, s, e) ? taken : free).push(id);
        if (free.length >= minFree) candidates.push({ s, e, free, busy: taken });
      }
    }

    candidates.sort((a, b) => b.free.length - a.free.length || a.s - b.s);
    const chosen: typeof candidates = [];
    for (const c of candidates) {
      const key = c.free.join("\u0000");
      const clash = chosen.some((x) => x.s < c.e && c.s < x.e && x.free.join("\u0000") === key);
      if (clash) continue;
      chosen.push(c);
      if (chosen.length >= limit) break;
    }
    return chosen.map((c) => ({ start: new Date(c.s), end: new Date(c.e), free: c.free, busy: c.busy }));
  } catch {
    return [];
  }
}
