// Builds the list of things to draw on a calendar or agenda. Pure.
import type { BusyBlock, Data, Occurrence } from "./types.ts";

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

/**
 * Every occurrence overlapping [from, to), sorted by start (all-day before timed on the same day, then title).
 * Group events: source "event", color from people.eventColor. "Just me": group_id null.
 * External: source "external", color of its CalendarSource (skip disabled sources).
 * Milestones: source "milestone", all-day, title from milestones.milestoneLabel, group colour.
 * Busy: source "busy", title = block.title ?? "Busy", color = that member's colour.
 * Keys are unique and stable: `${source}:${id}:${date}` (busy: `busy:${member_id}:${start_at}`).
 */
export function buildOccurrences(data: Data, busy: BusyBlock[], from: Date, to: Date, opts: AgendaOptions = DEFAULT_AGENDA): Occurrence[] {
  void data; void busy; void from; void to; void opts;
  throw new Error("TODO agenda.buildOccurrences");
}

/**
 * Groups occurrences by local day for days in [fromDay, toDay] (inclusive). A multi-day item appears on every
 * day it covers. Days with nothing map to []. Order inside a day is preserved.
 */
export function byDay(occ: Occurrence[], fromDay: string, toDay: string): Map<string, Occurrence[]> {
  void occ; void fromDay; void toDay;
  throw new Error("TODO agenda.byDay");
}

/**
 * Lays out timed occurrences of ONE day into side-by-side columns for a day/week grid.
 * Returns for each occurrence its column index and the number of columns in its overlap cluster.
 */
export function layoutDay(occ: Occurrence[], day: string): { occ: Occurrence; col: number; cols: number; top: number; height: number }[] {
  // top/height are minutes from local midnight of `day`, clipped to [0, 1440].
  void occ; void day;
  throw new Error("TODO agenda.layoutDay");
}
