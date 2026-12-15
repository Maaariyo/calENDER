import type { BusyBlock, Data, Member, PlannedNotification, Profile, ShareMode, TableName, Tables } from "../types.ts";

export type AuthState =
  | { kind: "signed-out"; notice?: string }
  | { kind: "signed-in"; email: string | null; notice?: string }
  /** Arrived from a password-reset email: must choose a new password before using the app. */
  | { kind: "recovery"; email: string | null };

/** The device has no connection (or the server can't be reached). */
export class OfflineError extends Error {
  constructor() {
    super("You're offline. This change wasn't saved; try again when you're connected.");
  }
}

/** The row changed or was deleted on another device since this one loaded it. */
export class ConflictError extends Error {
  constructor() {
    super("Someone changed this a moment ago. The latest version is loaded; please try again.");
  }
}

/** A rule was broken (group full, name taken, not allowed). The message is safe to show as is. */
export class RuleError extends Error {}

export type NewRow<T extends TableName> = Omit<Tables[T], "created_at" | "updated_at">;

export interface InviteInfo {
  group_name: string;
  emoji: string;
  member_count: number;
  /** False when the group already has MAX_MEMBERS or the link was turned off. */
  can_join: boolean;
  /** True when the signed-in user is already in this group. */
  already_member: boolean;
}

export interface NewGroup {
  name: string;
  emoji: string;
  color: string;
  /** My display name in this group. */
  my_name: string;
  /** Names of managed members (people without an account) to add straight away. Counts toward MAX_MEMBERS. */
  managed: string[];
}

/** Everything the UI does to data goes through this. LocalRepo = demo (this device), SupabaseRepo = hosted. */
export interface Repo {
  readonly mode: "demo" | "supabase";

  // ---- Accounts (demo mode is always signed in as the sample user) ----
  getAuth(): Promise<AuthState>;
  signIn(email: string, password: string): Promise<void>;
  /** "check-email" when the Supabase project requires email confirmation. */
  signUp(email: string, password: string, displayName: string): Promise<"signed-in" | "check-email">;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  onAuthChange(cb: () => void): () => void;

  // ---- Reading ----
  /** Everything this account can see. Throws OfflineError (after saving nothing) when there is no connection. */
  load(): Promise<Data>;
  /**
   * Other members' busy/details blocks in my groups between two instants, as each member's share_mode allows.
   * Never includes my own blocks (the UI draws mine from Data.events / Data.external).
   */
  loadBusy(groupIds: string[], fromIso: string, toIso: string): Promise<BusyBlock[]>;
  /** Calls cb (debounced by the caller) when someone else changes something in my groups. Returns unsubscribe. */
  subscribe(cb: () => void): () => void;

  // ---- Generic rows (events, lists, list_items, goals, milestones, calendar_sources, external_events) ----
  insert<T extends TableName>(table: T, row: NewRow<T>): Promise<void>;
  /** Saves only if `seen` is still the latest version; otherwise throws ConflictError. */
  update<T extends TableName>(table: T, seen: Tables[T], patch: Partial<Tables[T]>): Promise<void>;
  /** Deletes always win: a delete never needs a version check. */
  remove(table: TableName, id: string): Promise<void>;

  // ---- Profile ----
  saveProfile(p: Pick<Profile, "display_name" | "emoji" | "settings">): Promise<void>;

  // ---- Groups (checked on the server: membership, MAX_MEMBERS, unique names/colours) ----
  /** Creates the group with me as owner; returns the group id. */
  createGroup(g: NewGroup): Promise<string>;
  /** Owner only. */
  updateGroup(id: string, patch: { name?: string; emoji?: string; color?: string }): Promise<void>;
  /** Owner only. Replaces the invite token so old links stop working. */
  resetInvite(groupId: string): Promise<void>;
  /** Owner only. */
  setInviteEnabled(groupId: string, enabled: boolean): Promise<void>;
  inviteInfo(token: string): Promise<InviteInfo | null>;
  /** Joins with this display name (made unique if taken) and a free colour; returns the group id. */
  joinGroup(token: string, displayName: string): Promise<string>;
  /** Owner only. Adds someone without an account. */
  addManagedMember(groupId: string, name: string): Promise<void>;
  /**
   * My own row: display_name, color, share_mode. Owner: display_name and color of managed members.
   * Owner may also hand over ownership with { role: "owner" } on another joined member (they become owner, I become member).
   */
  updateMember(seen: Member, patch: { display_name?: string; color?: string; share_mode?: ShareMode; role?: "owner" }): Promise<void>;
  /** Owner removes anyone else (managed or joined). Their past events stay; they are dropped from attendees. */
  removeMember(memberId: string): Promise<void>;
  /** Leaves the group. An owner must hand over ownership first unless they are the last joined member, in which case the group is deleted. */
  leaveGroup(groupId: string): Promise<void>;
  /** Owner only. Deletes the group and everything in it. */
  deleteGroup(groupId: string): Promise<void>;

  // ---- Connected calendars ----
  /** Hosted only: saves a secret iCal URL and syncs it on the server. Demo throws RuleError explaining it needs an account. */
  addCalendarUrl(name: string, url: string, color: string): Promise<void>;
  /** Hosted: asks the server to refresh URL sources now (all of mine, or one). Demo: no-op. */
  syncCalendars(sourceId?: string): Promise<void>;
  /** Both modes: parses an .ics file in the browser, stores a "file" source and its occurrences (-30..+180 days). Returns how many were imported. */
  importIcsFile(name: string, icsText: string, color: string): Promise<number>;

  // ---- Reminders ----
  /** Replaces my planned (unsent) push reminders on the server. No-op in demo mode. */
  syncNotifications(list: PlannedNotification[]): Promise<void>;
  savePushSubscription(sub: PushSubscriptionJSON): Promise<void>;
  removePushSubscription(endpoint: string): Promise<void>;
  /** Queues a test notification to every device I turned reminders on for, within a minute. Demo: RuleError. */
  sendTestReminder(): Promise<void>;
  /** My private calendar-feed address (created on first use); `reset` replaces it. Null in demo mode. */
  calendarFeed(reset: boolean): Promise<string | null>;

  // ---- Data ----
  /** Everything I own or can see, as JSON, for "Download my data". */
  exportAll(): Promise<unknown>;
  /** Demo only: wipes this device's demo data and re-seeds. */
  resetDemo(): Promise<void>;
}
