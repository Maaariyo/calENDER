// Groupy data model. Mirrors supabase/schema.sql column for column (snake_case on purpose).
//
// Time conventions (used everywhere, tested in lib/*.test.ts):
// - A "date" is a local calendar day as "YYYY-MM-DD".
// - A timed instant is an ISO string in UTC, e.g. "2026-12-20T13:30:00.000Z".
// - Events, external events and busy blocks use start_at/end_at. When all_day is true both are dates
//   and end_at is the LAST day (inclusive). When all_day is false both are instants and end_at is
//   exclusive (end_at > start_at).
// - Reminders are minutes before the start. For all-day items they count back from 09:00 local time on
//   the first day.

export const MAX_MEMBERS = 6;
export const MIN_MEMBERS = 2; // a group is meant for 2 to 6 people; it can exist with 1 while invites are pending
export const MAX_GROUPS_PER_USER = 20;

/** Member colours, tuned for contrast on pure black. A member is never identified by colour alone. */
export const MEMBER_COLORS = ["#60a5fa", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#fb923c", "#22d3ee", "#a3e635"] as const;
export const GROUP_COLORS = MEMBER_COLORS;

export type Repeat = "none" | "daily" | "weekly" | "biweekly" | "monthly" | "yearly";
export type EventKind = "event" | "plan"; // "plan" = a hangout / date night that can count toward a goal
export type ShareMode = "details" | "busy" | "none"; // how MY connected calendars and "Just me" events show to a group
export type Role = "owner" | "member";
export type ListKind = "todo" | "grocery" | "other";
export type GoalPeriod = "week" | "month";
export type MilestoneKind = "birthday" | "anniversary" | "other";

interface Row {
  id: string;
  created_at: string;
  updated_at: string;
}

export interface Settings {
  week_starts: 0 | 1; // 0 = Sunday, 1 = Monday
  time_format: "12h" | "24h";
  /** Minutes before, added to new events by default. */
  default_reminders: number[];
  /** Window that "Find a time" searches within each day, "HH:MM". */
  day_start: string;
  day_end: string;
  /** Sunday-evening summary of the coming week. */
  weekly_digest: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  week_starts: 1,
  time_format: "12h",
  default_reminders: [30],
  day_start: "08:00",
  day_end: "22:00",
  weekly_digest: true,
};

export interface Profile {
  user_id: string;
  display_name: string; // <= 40
  emoji: string; // <= 8, may be ""
  settings: Settings;
  updated_at: string;
}

export interface Group extends Row {
  name: string; // 1..40
  emoji: string; // <= 8
  color: string; // one of GROUP_COLORS
  created_by: string; // user id
  /** Anyone with /groups/?join=<token> can join while invite_enabled and the group has < MAX_MEMBERS. */
  invite_token: string;
  invite_enabled: boolean;
}

export interface Member extends Row {
  group_id: string;
  /** null for a managed member: someone without an account (a child, a grandparent) whose plans the group keeps. */
  user_id: string | null;
  display_name: string; // 1..40, unique within the group (case-insensitive)
  color: string; // one of MEMBER_COLORS, unique within the group
  role: Role;
  share_mode: ShareMode;
  joined_at: string;
}

export interface GEvent extends Row {
  /** null = "Just me": visible only to the creator; shows to groups as busy/details per share_mode. */
  group_id: string | null;
  created_by: string; // user id
  title: string; // 1..120
  notes: string; // <= 2000
  location: string; // <= 200
  all_day: boolean;
  start_at: string;
  end_at: string;
  repeat: Repeat;
  repeat_until: string | null; // date, inclusive
  skip_dates: string[]; // occurrence dates (local start day) removed from a repeating event
  /** Member ids of this group taking part. Empty = everyone in the group. Always empty for "Just me". */
  attendees: string[];
  kind: EventKind;
  goal_id: string | null;
  reminders: number[]; // minutes before, at most 5, each 0..40320 (4 weeks)
}

export interface List extends Row {
  group_id: string;
  name: string; // 1..60
  emoji: string;
  kind: ListKind;
  sort: number;
}

export interface ListItem extends Row {
  list_id: string;
  group_id: string;
  text: string; // 1..200
  qty: string; // <= 40, grocery lists only ("2 kg")
  done: boolean;
  done_by: string | null; // member id
  done_at: string | null;
  assignee: string | null; // member id
  due_date: string | null; // date
  sort: number;
  created_by: string; // user id
}

export interface Goal extends Row {
  group_id: string;
  title: string; // 1..60, e.g. "Date night", "Game night"
  emoji: string;
  /** How many "plan" events linked to this goal per period. 1..31 */
  target: number;
  period: GoalPeriod;
  active: boolean;
}

export interface Milestone extends Row {
  group_id: string;
  member_id: string | null; // whose birthday, if any
  title: string; // 1..80
  kind: MilestoneKind;
  date: string; // "YYYY-MM-DD"; when year_known is false the year part is ignored (stored as 2000)
  year_known: boolean;
  remind_days: number[]; // days before, each 0..60, at most 4
}

export interface CalendarSource extends Row {
  user_id: string;
  name: string; // 1..60
  /** "url": a secret iCal address (Google, Outlook, iCloud), refreshed by the server. "file": a one-off .ics import. */
  kind: "url" | "file";
  url: string | null;
  color: string;
  enabled: boolean;
  last_synced_at: string | null;
  last_error: string | null;
}

/** One occurrence from a connected calendar, already expanded (repeats unrolled) for -30..+180 days. */
export interface ExternalEvent extends Row {
  user_id: string;
  source_id: string;
  uid: string;
  title: string; // <= 200
  all_day: boolean;
  start_at: string;
  end_at: string;
}

/**
 * Another member's time, as the group is allowed to see it. Comes from their connected calendars and their
 * "Just me" events. title is null when they share busy/free only.
 */
export interface BusyBlock {
  group_id: string;
  member_id: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
  title: string | null;
  source: "calendar" | "personal";
}

export interface Data {
  me: { user_id: string; email: string | null; profile: Profile };
  groups: Group[];
  members: Member[];
  events: GEvent[]; // group events of my groups + my own "Just me" events
  lists: List[];
  items: ListItem[];
  goals: Goal[];
  milestones: Milestone[];
  sources: CalendarSource[]; // mine only
  external: ExternalEvent[]; // mine only
  /** Set when this is the copy saved at the last successful load (no connection). */
  offlineSince?: string;
}

/** Tables the generic insert/update/remove in Repo may touch. Groups and members change only through Repo methods. */
export interface Tables {
  events: GEvent;
  lists: List;
  list_items: ListItem;
  goals: Goal;
  milestones: Milestone;
  calendar_sources: CalendarSource;
  external_events: ExternalEvent;
}
export type TableName = keyof Tables;

/** An event (or milestone, or external event) placed on a specific day/time, after repeats are unrolled. */
export interface Occurrence {
  /** Stable per occurrence: `${source}:${id}:${date}`. */
  key: string;
  source: "event" | "external" | "milestone" | "busy";
  /** Local start day. */
  date: string;
  start: Date;
  /** Exclusive. For all-day: midnight after the last day. */
  end: Date;
  all_day: boolean;
  title: string;
  /** Group the occurrence belongs to, null for "Just me" and connected calendars. */
  group_id: string | null;
  /** Colour to draw with: attendee/member colour, source colour, or group colour. */
  color: string;
  event?: GEvent;
  external?: ExternalEvent;
  milestone?: Milestone;
  busy?: BusyBlock;
}

export interface PlannedNotification {
  /** Unique per user; re-planning with the same key replaces the old one. */
  key: string;
  fire_at: string; // ISO instant
  title: string; // <= 120
  body: string; // <= 300
  url: string; // path inside the app, e.g. "/calendar/?date=2026-12-20"
}
