// Hangout goals ("Date night 2x a month"). Pure.
import type { Data, Goal, GoalPeriod } from "./types.ts";
import { addDays, MONTHS_LONG, parseYmd, startOfWeek, ymd } from "./dates.ts";
import { instances } from "./recur.ts";

export interface PeriodRange {
  start: Date;
  /** Exclusive. */
  end: Date;
  /** "This week" / "December". */
  label: string;
}

export function periodRange(period: GoalPeriod, now: Date, weekStarts: 0 | 1): PeriodRange {
  if (period === "week") {
    const first = startOfWeek(ymd(now), weekStarts === 0 ? 0 : 1);
    return { start: parseYmd(first), end: parseYmd(addDays(first, 7)), label: "This week" };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start, end, label: MONTHS_LONG[now.getMonth()] };
}

export interface GoalProgress {
  goal: Goal;
  range: PeriodRange;
  /** Instances of events linked to this goal (goal_id) that start in the period. */
  planned: number;
  /** Of those, the ones that have ended by now. */
  done: number;
  target: number;
  /** 0..1, planned / target capped at 1. */
  ratio: number;
  /** "2 of 4 planned · 1 done", or "Goal met" when planned >= target. */
  label: string;
}

/** Counts "plan" events linked to the goal (as the spec says: Plan events count toward goals). */
export function goalProgress(goal: Goal, data: Data, now: Date): GoalProgress {
  const range = periodRange(goal.period, now, data.me.profile.settings?.week_starts ?? 1);
  const from = range.start.getTime();
  const to = range.end.getTime();
  let planned = 0;
  let done = 0;
  for (const e of data.events) {
    if (e.goal_id !== goal.id || e.kind !== "plan") continue;
    for (const inst of instances(e, range.start, range.end)) {
      const s = inst.start.getTime();
      if (s < from || s >= to) continue;
      planned++;
      if (inst.end.getTime() <= now.getTime()) done++;
    }
  }
  const target = Math.max(1, Math.floor(goal.target) || 1);
  return {
    goal,
    range,
    planned,
    done,
    target,
    ratio: Math.min(1, planned / target),
    label: planned >= target ? "Goal met" : `${planned} of ${target} planned · ${done} done`,
  };
}
