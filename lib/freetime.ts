// "Find a time": slots when the chosen members are all free. Pure; this is Groupy's planner (no AI needed).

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

/** Merges overlapping or touching intervals; drops empty ones. */
export function mergeIntervals(list: Interval[]): Interval[] {
  void list;
  throw new Error("TODO freetime.mergeIntervals");
}

/**
 * Candidate slots, best first: more members free first, then earlier start. Non-overlapping: once a slot is
 * chosen, later candidates overlapping it with the same free set are skipped, so results are spread out.
 * All-day busy blocks count as busy for the whole day.
 */
export function findTimes(input: FindTimesInput): FreeSlot[] {
  void input;
  throw new Error("TODO freetime.findTimes");
}
