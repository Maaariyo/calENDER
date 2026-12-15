// Turns the raw rows a group may see about other members (connected-calendar occurrences and "Just me"
// event definitions, already filtered by share_mode) into BusyBlocks for a time range. Used by both repos.
import { instances } from "../recur.ts";
import type { BusyBlock, Repeat } from "../types.ts";

export interface BusyRow {
  group_id: string;
  member_id: string;
  source: "calendar" | "personal";
  all_day: boolean;
  start_at: string;
  end_at: string;
  /** Personal events can repeat; calendar rows are already single occurrences ("none"). */
  repeat: Repeat;
  repeat_until: string | null;
  skip_dates: string[];
  /** null when the member shares busy/free only. */
  title: string | null;
}

/** Every block overlapping [from, to), sorted by start. Repeating rows are unrolled (at most 500 per row). */
export function expandBusy(rows: BusyRow[], from: Date, to: Date): BusyBlock[] {
  const out: (BusyBlock & { t: number })[] = [];
  for (const r of rows) {
    for (const inst of instances(r, from, to, 500)) {
      out.push({
        group_id: r.group_id,
        member_id: r.member_id,
        all_day: r.all_day,
        start_at: r.all_day ? inst.date : inst.start.toISOString(),
        // All-day end_at is the last day (inclusive): the day before the exclusive end.
        end_at: r.all_day ? lastDay(inst.end) : inst.end.toISOString(),
        title: r.title,
        source: r.source,
        t: inst.start.getTime(),
      });
    }
  }
  return out.sort((a, b) => a.t - b.t).map(({ t: _t, ...b }) => b);
}

function lastDay(endExclusive: Date): string {
  const d = new Date(endExclusive);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
