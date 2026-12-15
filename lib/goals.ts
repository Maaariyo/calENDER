// Hangout goals ("Date night 2x a month"). Pure.
import type { Data, Goal, GoalPeriod } from "./types.ts";

export interface PeriodRange {
  start: Date;
  /** Exclusive. */
  end: Date;
  /** "This week" / "December". */
  label: string;
}

export function periodRange(period: GoalPeriod, now: Date, weekStarts: 0 | 1): PeriodRange {
  void period; void now; void weekStarts;
  throw new Error("TODO goals.periodRange");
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

export function goalProgress(goal: Goal, data: Data, now: Date): GoalProgress {
  void goal; void data; void now;
  throw new Error("TODO goals.goalProgress");
}
