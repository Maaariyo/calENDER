// Demo mode: everything lives on this device, in localStorage "groupy.demo.v1" (or in memory when storage is
// blocked), seeded by seed.ts relative to today. Always signed in as the sample user, Riya.
//
// Repeats the hosted rules (SPEC section 6, supabase/schema.sql) so the demo behaves like the real thing: who may
// change what, at most 6 people per group and 20 groups per person, unique names and colours, attendees and goals
// in the event's group, "Just me" events private, list items in their list's group, row limits and text limits.
// Stale edits throw ConflictError, deletes always win, and removals cascade as the database's foreign keys do.
//
// Only methods touch window/localStorage: this module is imported while the static pages are prerendered.
import { addDays, parseYmd, today } from "../dates.ts";
import { parseIcs } from "../ics.ts";
import { pickColor, uniqueName } from "../people.ts";
import {
  DEFAULT_SETTINGS,
  MAX_GROUPS_PER_USER,
  MAX_MEMBERS,
  MEMBER_COLORS,
  type BusyBlock,
  type CalendarSource,
  type Data,
  type ExternalEvent,
  type GEvent,
  type Goal,
  type Group,
  type List,
  type ListItem,
  type Member,
  type Milestone,
  type PlannedNotification,
  type Profile,
  type Settings,
  type ShareMode,
  type TableName,
  type Tables,
} from "../types.ts";
import { expandBusy, type BusyRow } from "./busy.ts";
import { buildDemoState, DEMO_EMAIL, DEMO_SCHEMA, DEMO_USER_ID, type DemoState } from "./seed.ts";
import { ConflictError, RuleError, type AuthState, type InviteInfo, type NewGroup, type NewRow, type Repo } from "./types.ts";

/** Where the demo keeps its data on this device. */
export const DEMO_KEY = "groupy.demo.v1";
const PROBE_KEY = "groupy.demo.probe";
const ME = DEMO_USER_ID;

/** Row limits, the same as the database's (SPEC section 6). */
const LIMITS = {
  groupEvents: 5000,
  justMe: 2000,
  lists: 50,
  items: 500,
  goals: 20,
  milestones: 100,
  sources: 10,
  external: 5000,
} as const;

/** Busy times can be asked for this many days at a time (group_busy_rows does the same). */
const MAX_BUSY_DAYS = 400;

const STORAGE_FULL =
  "This device's storage is full, so that change wasn't saved. Remove an imported calendar or reset the demo data in Settings.";
const NEEDS_ACCOUNT = "Accounts are part of the connected version. The demo is always signed in as Riya.";

/** Which DemoState array holds each table. */
const FIELD = {
  events: "events",
  lists: "lists",
  list_items: "items",
  goals: "goals",
  milestones: "milestones",
  calendar_sources: "sources",
  external_events: "external",
} as const satisfies Record<TableName, keyof DemoState>;

const STATE_ARRAYS = ["groups", "members", "events", "lists", "items", "goals", "milestones", "sources", "external", "busy"] as const;

type Rec = Record<string, unknown>;
type AnyRow = Tables[TableName];

// =============================================================================================================
// Small checks (the same as the database constraints in schema.sql)
// =============================================================================================================

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?Z$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{1,64}$/; // the demo's built-in tokens are short ("demo-us"); made ones are 43
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

/** Length in characters (code points), as the database counts them. */
const len = (s: string) => [...s].length;
/** At most n characters. */
const clip = (s: string, n: number) => [...s].slice(0, n).join("");

/** "YYYY-MM-DD", a real calendar day between 1900 and 2200. */
function dateOk(d: unknown): d is string {
  if (typeof d !== "string" || !DATE_RE.test(d)) return false;
  const y = Number(d.slice(0, 4));
  if (y < 1900 || y > 2200) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

/** A UTC instant as Date.toISOString() writes it. */
function instantOk(t: unknown): t is string {
  return typeof t === "string" && INSTANT_RE.test(t) && dateOk(t.slice(0, 10));
}

/** All-day: two dates, the last on or after the first. Timed: two instants, the end after the start. */
function spanOk(allDay: boolean, s: unknown, e: unknown): boolean {
  if (allDay) return dateOk(s) && dateOk(e) && e >= s;
  return instantOk(s) && instantOk(e) && Date.parse(e) > Date.parse(s);
}

function checkSpan(allDay: boolean, s: unknown, e: unknown): void {
  if (spanOk(allDay, s, e)) return;
  if (allDay && dateOk(s) && dateOk(e)) throw new RuleError("The last day can't be before the first day.");
  if (!allDay && instantOk(s) && instantOk(e)) throw new RuleError("The end must be after the start.");
  throw new RuleError(allDay ? "Pick a first and a last day." : "Pick a start and an end time.");
}

/** A text field: a string of at most `max` characters; `required` means not empty or only spaces. */
function text(v: unknown, max: number, required: boolean, message: string): string {
  if (typeof v !== "string" || len(v) > max || (required && v.trim() === "")) throw new RuleError(message);
  return v;
}

function oneOf<T extends string>(v: unknown, options: readonly T[], message: string): T {
  if (typeof v !== "string" || !(options as readonly string[]).includes(v)) throw new RuleError(message);
  return v as T;
}

function flag(v: unknown, message: string): boolean {
  if (typeof v !== "boolean") throw new RuleError(message);
  return v;
}

/** A reference to another row: an id or null. */
function ref(v: unknown, message: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string") throw new RuleError(message);
  return v;
}

function ints(v: unknown, max: number, lo: number, hi: number, message: string): number[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((n) => Number.isInteger(n) && n >= lo && n <= hi)) throw new RuleError(message);
  return [...(v as number[])];
}

function position(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 1e15) throw new RuleError("That position in the list isn't valid.");
  return v;
}

function optionalDate(v: unknown, message: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (!dateOk(v)) throw new RuleError(message);
  return v;
}

/** An instant the app may send (done_at, last_synced_at): kept as an ISO string, null when missing. */
function optionalInstant(v: unknown): string | null {
  if (typeof v !== "string" || v === "") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Fills in what the database would when a field is left out (its column defaults). */
function withDefaults(defaults: Rec, row: Rec): Rec {
  const out: Rec = { ...defaults };
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v;
  return out;
}

/** Settings saved by any version of the app, every field checked and defaults filled in. */
function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Rec;
  const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  const reminders = Array.isArray(s.default_reminders)
    ? [...new Set(s.default_reminders.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 40320))].slice(0, 5)
    : [...DEFAULT_SETTINGS.default_reminders];
  return {
    week_starts: s.week_starts === 0 || s.week_starts === 1 ? s.week_starts : DEFAULT_SETTINGS.week_starts,
    time_format: s.time_format === "12h" || s.time_format === "24h" ? s.time_format : DEFAULT_SETTINGS.time_format,
    default_reminders: reminders,
    day_start: hhmm(s.day_start, DEFAULT_SETTINGS.day_start),
    day_end: hhmm(s.day_end, DEFAULT_SETTINGS.day_end),
    weekly_digest: typeof s.weekly_digest === "boolean" ? s.weekly_digest : DEFAULT_SETTINGS.weekly_digest,
  };
}

/** Random bytes from the platform's secure source (also outside secure contexts), else Math.random. */
function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

/** A v4 UUID, like the database's gen_random_uuid(). */
function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 32 random bytes as url-safe base64 without padding (43 characters), like random_token() in schema.sql. */
function newToken(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const b = randomBytes(32);
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    const chars = i + 2 < b.length ? 4 : i + 1 < b.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += alphabet[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

const byCreated = (a: { created_at: string; id: string }, b: { created_at: string; id: string }) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const byJoined = (a: Member, b: Member) =>
  a.joined_at < b.joined_at ? -1 : a.joined_at > b.joined_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const bySort = (a: { sort: number; id: string }, b: { sort: number; id: string }) =>
  a.sort - b.sort || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether parsed storage is demo data this version understands. Anything else is replaced by a fresh seed. */
function isDemoState(v: unknown): v is DemoState {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const s = v as Rec;
  if (s.schema !== DEMO_SCHEMA || typeof s.seeded_on !== "string") return false;
  const me = s.me as Rec | null | undefined;
  if (!me || typeof me !== "object" || me.user_id !== ME) return false;
  const profile = me.profile as Rec | null | undefined;
  if (!profile || typeof profile !== "object" || typeof profile.display_name !== "string") return false;
  return STATE_ARRAYS.every((k) => {
    const rows = s[k];
    return Array.isArray(rows) && rows.every((r) => !!r && typeof r === "object" && typeof (r as Rec).id === "string");
  });
}

// =============================================================================================================
// LocalRepo
// =============================================================================================================

/** Demo mode (SPEC section 4): this device only, signed in as the sample user. */
export class LocalRepo implements Repo {
  readonly mode = "demo" as const;

  /** Set when localStorage can't be used (blocked, private mode): the demo then runs from memory until reload. */
  private memoryOnly = false;
  private probed = false;
  /** The demo data as JSON while running from memory (a fresh copy is parsed for every call, as from storage). */
  private memory: string | null = null;
  /** Last updated_at handed out, so versions strictly increase even within one millisecond. */
  private lastStamp = 0;

  // ---------------------------------------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------------------------------------

  private storage(): Storage | null {
    if (this.memoryOnly) return null;
    try {
      const ls = globalThis.localStorage;
      if (!ls) throw new Error("No localStorage");
      if (!this.probed) {
        // Some browsers expose storage that refuses every write (old private modes): test once.
        ls.setItem(PROBE_KEY, "1");
        ls.removeItem(PROBE_KEY);
        this.probed = true;
      }
      return ls;
    } catch {
      this.memoryOnly = true;
      return null;
    }
  }

  private raw(): string | null {
    const ls = this.storage();
    if (ls) {
      try {
        return ls.getItem(DEMO_KEY);
      } catch {
        this.memoryOnly = true;
      }
    }
    return this.memory;
  }

  /** A fresh copy of the demo data. Missing, unreadable or older-schema data is replaced by a new seed. */
  private read(): DemoState {
    const raw = this.raw();
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isDemoState(parsed)) return parsed;
      } catch {
        // Unreadable: seed again below.
      }
    }
    const fresh = buildDemoState(today());
    try {
      this.write(fresh);
    } catch {
      // Storage refuses even the seed: keep the demo working from memory.
      this.memoryOnly = true;
      this.memory = JSON.stringify(fresh);
    }
    return fresh;
  }

  /** Saves the whole demo state. Throws RuleError (and saves nothing) when the device's storage is full. */
  private write(s: DemoState): void {
    const raw = JSON.stringify(s);
    const ls = this.storage();
    if (!ls) {
      this.memory = raw;
      return;
    }
    try {
      ls.setItem(DEMO_KEY, raw);
    } catch {
      throw new RuleError(STORAGE_FULL);
    }
  }

  /** A new updated_at, later than `after` (the row's current version) and than every earlier stamp. */
  private stamp(after?: string): string {
    let t = Math.max(Date.now(), this.lastStamp + 1);
    if (after) {
      const prev = Date.parse(after);
      if (!Number.isNaN(prev) && t <= prev) t = prev + 1;
    }
    this.lastStamp = t;
    return new Date(t).toISOString();
  }

  // ---------------------------------------------------------------------------------------------------------
  // Accounts: the demo is always signed in as the sample user
  // ---------------------------------------------------------------------------------------------------------

  async getAuth(): Promise<AuthState> {
    return { kind: "signed-in", email: DEMO_EMAIL };
  }

  async signIn(_email: string, _password: string): Promise<void> {
    throw new RuleError(NEEDS_ACCOUNT);
  }

  async signUp(_email: string, _password: string, _displayName: string): Promise<"signed-in" | "check-email"> {
    throw new RuleError(NEEDS_ACCOUNT);
  }

  async signOut(): Promise<void> {
    throw new RuleError("The demo is always signed in as Riya. To start over, reset the demo data in Settings.");
  }

  async requestPasswordReset(_email: string): Promise<void> {
    throw new RuleError("Passwords are part of the connected version. The demo has no account or password.");
  }

  async updatePassword(_password: string): Promise<void> {
    throw new RuleError("Passwords are part of the connected version. The demo has no account or password.");
  }

  /** The demo never signs in or out, so there is nothing to report. */
  onAuthChange(_cb: () => void): () => void {
    return () => {};
  }

  // ---------------------------------------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------------------------------------

  async load(): Promise<Data> {
    const s = this.read();
    const mine = new Set(s.members.filter((m) => m.user_id === ME).map((m) => m.group_id));
    const inMine = (r: { group_id: string }) => mine.has(r.group_id);
    return {
      me: { user_id: ME, email: DEMO_EMAIL, profile: { ...s.me.profile, user_id: ME, settings: cleanSettings(s.me.profile.settings) } },
      groups: s.groups.filter((g) => mine.has(g.id)).sort(byCreated),
      members: s.members.filter(inMine).sort(byJoined),
      events: s.events.filter((e) => (e.group_id === null ? e.created_by === ME : mine.has(e.group_id))),
      lists: s.lists.filter(inMine).sort(bySort),
      items: s.items.filter(inMine).sort(bySort),
      goals: s.goals.filter(inMine),
      milestones: s.milestones.filter(inMine),
      sources: s.sources.filter((c) => c.user_id === ME).sort(byCreated),
      external: s.external.filter((x) => x.user_id === ME),
    };
  }

  /**
   * The other members' time in my groups, as each one's share mode in that group allows: Hidden gives nothing,
   * Busy only gives blocks without titles. Their own time lives in DemoState.busy (seed.ts), the demo's stand-in
   * for their connected calendars and "Just me" events. Never includes mine.
   */
  async loadBusy(groupIds: string[], fromIso: string, toIso: string): Promise<BusyBlock[]> {
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to.getTime() <= from.getTime()) return [];
    if (to.getTime() - from.getTime() > MAX_BUSY_DAYS * 86_400_000) {
      throw new RuleError(`Busy times can be loaded for up to ${MAX_BUSY_DAYS} days at a time.`);
    }
    const s = this.read();
    const rows: BusyRow[] = [];
    for (const gid of new Set(groupIds)) {
      if (!s.members.some((m) => m.group_id === gid && m.user_id === ME)) continue;
      for (const m of s.members) {
        if (m.group_id !== gid || m.user_id === null || m.user_id === ME || m.share_mode === "none") continue;
        const details = m.share_mode === "details";
        for (const b of s.busy) {
          if (b.user_id !== m.user_id) continue;
          rows.push({
            group_id: gid,
            member_id: m.id,
            source: b.source,
            all_day: b.all_day,
            start_at: b.start_at,
            end_at: b.end_at,
            repeat: b.repeat,
            repeat_until: b.repeat_until,
            skip_dates: [...b.skip_dates],
            title: details ? b.title : null,
          });
        }
      }
    }
    return expandBusy(rows, from, to);
  }

  /** Changes made in another tab of this browser (the "storage" event). Returns unsubscribe. */
  subscribe(cb: () => void): () => void {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {};
    const onStorage = (e: Event) => {
      const key = (e as StorageEvent).key;
      if (key === null || key === DEMO_KEY) cb();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Generic rows
  // ---------------------------------------------------------------------------------------------------------

  async insert<T extends TableName>(table: T, row: NewRow<T>): Promise<void> {
    const s = this.read();
    const rows = tableRows(s, table);
    const input = { ...(row as unknown as Rec) };
    const id = typeof input.id === "string" && input.id.trim() !== "" ? input.id : newId();
    // The same id twice: the database refuses it as a duplicate key, which the app treats as a conflict.
    if (rows.some((r) => r.id === id)) throw new ConflictError();
    const t = this.stamp();
    const full = this.check(s, table, { ...input, id, created_at: t, updated_at: t }, null);
    this.checkLimit(s, table, full);
    rows.push(full);
    this.write(s);
  }

  async update<T extends TableName>(table: T, seen: Tables[T], patch: Partial<Tables[T]>): Promise<void> {
    // id, created_at, updated_at and created_by belong to the database, never to the app. Fields left undefined
    // are not sent (as JSON drops them on the way to the server), so they keep their stored values.
    const { id: _id, created_at: _c, updated_at: _u, created_by: _b, ...given } = (patch ?? {}) as Rec;
    const fields = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined));
    if (Object.keys(fields).length === 0) return;
    const s = this.read();
    const rows = tableRows(s, table);
    const i = rows.findIndex((r) => r.id === seen.id);
    const old = i >= 0 ? rows[i] : undefined;
    // Changed or deleted since `seen` was loaded (or no longer mine to see).
    if (!old || !visible(s, table, old) || old.updated_at !== seen.updated_at) throw new ConflictError();
    rows[i] = this.check(s, table, { ...old, ...fields, id: old.id, created_at: old.created_at, updated_at: this.stamp(old.updated_at) }, old);
    this.write(s);
  }

  async remove(table: TableName, id: string): Promise<void> {
    const s = this.read();
    const rows = tableRows(s, table);
    const row = rows.find((r) => r.id === id);
    // Deletes always win: already gone (or not mine) is fine.
    if (!row || !visible(s, table, row)) return;
    (s[FIELD[table]] as AnyRow[]) = rows.filter((r) => r.id !== id);
    // The database's foreign keys: a list owns its items, a calendar its occurrences; a goal is unlinked.
    if (table === "lists") s.items = s.items.filter((it) => it.list_id !== id);
    if (table === "calendar_sources") s.external = s.external.filter((x) => x.source_id !== id);
    if (table === "goals") {
      for (const e of s.events) {
        if (e.goal_id !== id) continue;
        e.goal_id = null;
        e.updated_at = this.stamp(e.updated_at);
      }
    }
    this.write(s);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Profile
  // ---------------------------------------------------------------------------------------------------------

  async saveProfile(p: Pick<Profile, "display_name" | "emoji" | "settings">): Promise<void> {
    const s = this.read();
    const profile = s.me.profile;
    s.me.profile = {
      user_id: ME,
      display_name: clip(String(p.display_name ?? "").trim(), 40),
      emoji: clip(String(p.emoji ?? "").trim(), 8),
      settings: cleanSettings(p.settings),
      updated_at: this.stamp(profile.updated_at),
    };
    this.write(s);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Groups and members (the database functions create_group ... delete_group, step by step)
  // ---------------------------------------------------------------------------------------------------------

  async createGroup(g: NewGroup): Promise<string> {
    const s = this.read();
    const name = String(g.name ?? "").trim();
    const emoji = String(g.emoji ?? "").trim();
    const color = String(g.color ?? "").trim().toLowerCase();
    if (len(name) < 1 || len(name) > 40) throw new RuleError("Give the group a name of up to 40 characters.");
    if (len(emoji) > 8) throw new RuleError("Pick a single emoji.");
    if (!isPaletteColor(color)) throw new RuleError("Pick one of the colours shown.");
    const myName = defaultName(s, g.my_name);
    if (len(myName) > 40) throw new RuleError("Your name can be up to 40 characters.");
    const names: string[] = [];
    for (const raw of g.managed ?? []) {
      const n = String(raw ?? "").trim();
      if (n === "") continue;
      if (len(n) > 40) throw new RuleError("Names can be 1 to 40 characters.");
      if (n.toLowerCase() === myName.toLowerCase() || names.some((x) => x.toLowerCase() === n.toLowerCase())) {
        throw new RuleError(`Two people in a group can't both be called ${n}.`);
      }
      names.push(n);
    }
    if (names.length > MAX_MEMBERS - 1) throw new RuleError(`A group can have up to ${MAX_MEMBERS} people, including you.`);
    if (myGroupCount(s) >= MAX_GROUPS_PER_USER) {
      throw new RuleError(`You're in ${MAX_GROUPS_PER_USER} groups, the most allowed. Leave one to make another.`);
    }

    const t = this.stamp();
    const group: Group = { id: newId(), created_at: t, updated_at: t, name, emoji, color, created_by: ME, invite_token: newToken(), invite_enabled: true };
    s.groups.push(group);
    // The owner takes the group's colour; everyone else the first free one.
    s.members.push(this.newMember(group.id, ME, myName, color, "owner", t));
    for (const n of names) {
      const used = s.members.filter((m) => m.group_id === group.id).map((m) => m.color);
      s.members.push(this.newMember(group.id, null, n, pickColor(used), "member"));
    }
    this.write(s);
    return group.id;
  }

  async updateGroup(id: string, patch: { name?: string; emoji?: string; color?: string }): Promise<void> {
    const s = this.read();
    requireOwner(s, id);
    const group = s.groups.find((g) => g.id === id)!;
    let name: string | undefined;
    let emoji: string | undefined;
    let color: string | undefined;
    if (patch.name !== undefined && patch.name !== null) {
      name = String(patch.name).trim();
      if (len(name) < 1 || len(name) > 40) throw new RuleError("Give the group a name of up to 40 characters.");
    }
    if (patch.emoji !== undefined && patch.emoji !== null) {
      emoji = String(patch.emoji).trim();
      if (len(emoji) > 8) throw new RuleError("Pick a single emoji.");
    }
    if (patch.color !== undefined && patch.color !== null) {
      color = String(patch.color).trim().toLowerCase();
      if (!isPaletteColor(color)) throw new RuleError("Pick one of the colours shown.");
    }
    group.name = name ?? group.name;
    group.emoji = emoji ?? group.emoji;
    group.color = color ?? group.color;
    group.updated_at = this.stamp(group.updated_at);
    this.write(s);
  }

  async resetInvite(groupId: string): Promise<void> {
    const s = this.read();
    requireOwner(s, groupId);
    const group = s.groups.find((g) => g.id === groupId)!;
    group.invite_token = newToken();
    group.updated_at = this.stamp(group.updated_at);
    this.write(s);
  }

  async setInviteEnabled(groupId: string, enabled: boolean): Promise<void> {
    const s = this.read();
    requireOwner(s, groupId);
    const group = s.groups.find((g) => g.id === groupId)!;
    group.invite_enabled = enabled === true;
    group.updated_at = this.stamp(group.updated_at);
    this.write(s);
  }

  async inviteInfo(token: string): Promise<InviteInfo | null> {
    const t = String(token ?? "").trim();
    if (!TOKEN_RE.test(t)) return null;
    const s = this.read();
    const group = s.groups.find((g) => g.invite_token === t);
    if (!group) return null;
    const people = s.members.filter((m) => m.group_id === group.id);
    return {
      group_name: group.name,
      emoji: group.emoji,
      member_count: people.length,
      can_join: group.invite_enabled && people.length < MAX_MEMBERS,
      already_member: people.some((m) => m.user_id === ME),
    };
  }

  async joinGroup(token: string, displayName: string): Promise<string> {
    const t = String(token ?? "").trim();
    if (!TOKEN_RE.test(t)) throw new RuleError("That invite link isn't valid.");
    const s = this.read();
    const group = s.groups.find((g) => g.invite_token === t);
    if (!group) throw new RuleError("That invite link doesn't work any more. Ask for a new one.");
    const people = s.members.filter((m) => m.group_id === group.id);
    if (people.some((m) => m.user_id === ME)) return group.id;
    if (!group.invite_enabled) throw new RuleError("This invite link is turned off. Ask the group's owner to turn it on.");
    if (people.length >= MAX_MEMBERS) throw new RuleError(`This group is full (${MAX_MEMBERS} of ${MAX_MEMBERS}).`);
    if (myGroupCount(s) >= MAX_GROUPS_PER_USER) {
      throw new RuleError(`You're in ${MAX_GROUPS_PER_USER} groups, the most allowed. Leave one to join another.`);
    }
    // Made unique if someone there already has it ("Riya 2"); a free colour.
    const wanted = clip(defaultName(s, displayName), 40);
    const taken = people.map((m) => m.display_name);
    const name = taken.some((n) => n.toLowerCase() === wanted.toLowerCase()) ? uniqueName(wanted, taken) : wanted;
    s.members.push(this.newMember(group.id, ME, name, pickColor(people.map((m) => m.color)), "member"));
    this.write(s);
    return group.id;
  }

  async addManagedMember(groupId: string, name: string): Promise<void> {
    const s = this.read();
    requireOwner(s, groupId);
    const people = s.members.filter((m) => m.group_id === groupId);
    if (people.length >= MAX_MEMBERS) throw new RuleError(`This group is full (${MAX_MEMBERS} of ${MAX_MEMBERS}).`);
    const n = checkMemberName(s, groupId, name, null);
    s.members.push(this.newMember(groupId, null, n, pickColor(people.map((m) => m.color)), "member"));
    this.write(s);
  }

  async updateMember(seen: Member, patch: { display_name?: string; color?: string; share_mode?: ShareMode; role?: "owner" }): Promise<void> {
    const s = this.read();
    const m = s.members.find((x) => x.id === seen.id);
    if (!m) throw new RuleError("This person is no longer in the group.");
    const me = s.members.find((x) => x.group_id === m.group_id && x.user_id === ME);
    if (!me) throw new RuleError("You're not in this group.");
    if (m.updated_at !== seen.updated_at) throw new ConflictError();

    const role = patch.role ?? null;
    const nameIn = patch.display_name ?? null;
    const colorIn = patch.color ?? null;
    const mode = patch.share_mode ?? null;
    if (role !== null) {
      if (role !== "owner") throw new RuleError("Only ownership can be handed over.");
      if (me.role !== "owner") throw new RuleError("Only the group's owner can do that.");
      if (m.id !== me.id && m.user_id === null) throw new RuleError("Someone without an account can't own the group.");
    }
    if ((nameIn !== null || colorIn !== null) && m.id !== me.id) {
      if (m.user_id !== null) throw new RuleError("Only they can change their own name and colour.");
      if (me.role !== "owner") throw new RuleError("Only the group's owner can do that.");
    }
    if (mode !== null) {
      if (m.id !== me.id) throw new RuleError("Only they can choose what they share.");
      if (mode !== "details" && mode !== "busy" && mode !== "none") throw new RuleError("Choose Details, Busy only or Hidden.");
    }
    const name = nameIn !== null ? checkMemberName(s, m.group_id, nameIn, m.id) : null;
    let color: string | null = null;
    if (colorIn !== null) {
      color = String(colorIn).trim().toLowerCase();
      if (!isPaletteColor(color)) throw new RuleError("Pick one of the colours shown.");
      if (s.members.some((x) => x.group_id === m.group_id && x.id !== m.id && x.color.toLowerCase() === color)) {
        throw new RuleError("Someone in this group already has that colour. Pick another.");
      }
    }

    m.display_name = name ?? m.display_name;
    m.color = color ?? m.color;
    m.share_mode = mode ?? m.share_mode;
    m.updated_at = this.stamp(m.updated_at);
    if (role === "owner" && m.id !== me.id) {
      me.role = "member";
      me.updated_at = this.stamp(me.updated_at);
      m.role = "owner";
    }
    this.write(s);
  }

  async removeMember(memberId: string): Promise<void> {
    const s = this.read();
    const m = s.members.find((x) => x.id === memberId);
    if (!m) throw new RuleError("This person is no longer in the group.");
    requireOwner(s, m.group_id);
    if (m.user_id === ME) throw new RuleError("To leave the group yourself, use Leave group.");
    this.detach(s, m);
    this.write(s);
  }

  async leaveGroup(groupId: string): Promise<void> {
    const s = this.read();
    const me = s.members.find((m) => m.group_id === groupId && m.user_id === ME);
    if (!me) throw new RuleError("You're not in this group.");
    if (me.role === "owner") {
      if (s.members.some((m) => m.group_id === groupId && m.user_id !== null && m.id !== me.id)) {
        throw new RuleError("Make someone else the owner before you leave.");
      }
      // Nobody else here has an account: the group goes with its last account holder.
      deleteGroupRows(s, groupId);
    } else {
      this.detach(s, me);
    }
    this.write(s);
  }

  async deleteGroup(groupId: string): Promise<void> {
    const s = this.read();
    requireOwner(s, groupId);
    deleteGroupRows(s, groupId);
    this.write(s);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Connected calendars
  // ---------------------------------------------------------------------------------------------------------

  async addCalendarUrl(_name: string, _url: string, _color: string): Promise<void> {
    throw new RuleError("Linking a calendar by its address needs the connected version with an account. In the demo, import an .ics file instead.");
  }

  /** Nothing to refresh: the demo has no linked calendars, only imported files. */
  async syncCalendars(): Promise<void> {}

  async importIcsFile(name: string, icsText: string, color: string): Promise<number> {
    const s = this.read();
    const c = String(color ?? "").trim();
    if (!HEX_RE.test(c)) throw new RuleError("Pick one of the colours shown.");
    if (s.sources.filter((x) => x.user_id === ME).length >= LIMITS.sources) {
      throw new RuleError(`You have ${LIMITS.sources} connected calendars, the most allowed. Remove one first.`);
    }
    const room = LIMITS.external - s.external.filter((x) => x.user_id === ME).length;
    if (room <= 0) {
      throw new RuleError(`Your connected calendars already have ${LIMITS.external} events, the most allowed. Remove a calendar first.`);
    }
    // -30..+180 days around today, as local days (the day after +180 is the exclusive end).
    const now = today();
    const from = parseYmd(addDays(now, -30));
    const to = parseYmd(addDays(now, 181));
    const occurrences = parseIcs(String(icsText ?? ""), from, to, room).filter((o) => spanOk(o.all_day, o.start_at, o.end_at));
    if (occurrences.length === 0) throw new RuleError("No events found in this file from the last 30 days or the next 6 months.");

    const t = this.stamp();
    const source: CalendarSource = {
      id: newId(),
      created_at: t,
      updated_at: t,
      user_id: ME,
      name: clip(String(name ?? "").trim(), 60) || "Imported calendar",
      kind: "file",
      url: null,
      color: c,
      enabled: true,
      last_synced_at: t,
      last_error: null,
    };
    s.sources.push(source);
    for (const o of occurrences) {
      s.external.push({
        id: newId(),
        created_at: t,
        updated_at: t,
        user_id: ME,
        source_id: source.id,
        uid: clip(String(o.uid ?? ""), 500),
        title: clip(String(o.title ?? ""), 200),
        all_day: o.all_day,
        start_at: o.start_at,
        end_at: o.end_at,
      });
    }
    this.write(s);
    return occurrences.length;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Reminders: in the demo, the Android and iOS apps schedule them on the phone; there is no push server
  // ---------------------------------------------------------------------------------------------------------

  async syncNotifications(_list: PlannedNotification[]): Promise<void> {}

  async savePushSubscription(_sub: PushSubscriptionJSON): Promise<void> {}

  async removePushSubscription(_endpoint: string): Promise<void> {}

  async sendTestReminder(): Promise<void> {
    throw new RuleError(
      "Test reminders come from the reminder service of the connected version, with an account. In the demo, reminders work in the Android and iOS apps, which schedule them on the phone.",
    );
  }

  async calendarFeed(_reset: boolean): Promise<string | null> {
    return null;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------------------------------------

  /** Everything the demo keeps on this device. */
  async exportAll(): Promise<unknown> {
    const s = this.read();
    return { app: "Groupy", mode: "demo", exported_at: new Date().toISOString(), ...s };
  }

  async resetDemo(): Promise<void> {
    const ls = this.storage();
    if (ls) {
      try {
        ls.removeItem(DEMO_KEY);
      } catch {
        // The new seed below overwrites it anyway.
      }
    }
    this.memory = null;
    this.write(buildDemoState(today()));
  }

  // ---------------------------------------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------------------------------------

  private newMember(group_id: string, user_id: string | null, display_name: string, color: string, role: Member["role"], at?: string): Member {
    const t = at ?? this.stamp();
    return { id: newId(), created_at: t, updated_at: t, group_id, user_id, display_name, color, role, share_mode: "details", joined_at: t };
  }

  /**
   * Takes someone out of their group (detach_member): dropped from attendees (their past events stay), their list
   * items unassigned and ticks unlinked, birthdays unlinked, then their member row goes.
   */
  private detach(s: DemoState, m: Member): void {
    for (const e of s.events) {
      if (e.group_id !== m.group_id || !e.attendees.includes(m.id)) continue;
      e.attendees = e.attendees.filter((a) => a !== m.id);
      e.updated_at = this.stamp(e.updated_at);
    }
    for (const it of s.items) {
      if (it.assignee !== m.id && it.done_by !== m.id) continue;
      if (it.assignee === m.id) it.assignee = null;
      if (it.done_by === m.id) it.done_by = null;
      it.updated_at = this.stamp(it.updated_at);
    }
    for (const ms of s.milestones) {
      if (ms.member_id !== m.id) continue;
      ms.member_id = null;
      ms.updated_at = this.stamp(ms.updated_at);
    }
    s.members = s.members.filter((x) => x.id !== m.id);
  }

  /** Row limits (enforce_limits in schema.sql), checked before a new row is added. */
  private checkLimit(s: DemoState, table: TableName, row: AnyRow): void {
    switch (table) {
      case "events": {
        const e = row as GEvent;
        if (e.group_id !== null && s.events.filter((x) => x.group_id === e.group_id).length >= LIMITS.groupEvents) {
          throw new RuleError(`This group has ${LIMITS.groupEvents} events, the most allowed. Delete some old ones first.`);
        }
        if (e.group_id === null && s.events.filter((x) => x.group_id === null && x.created_by === ME).length >= LIMITS.justMe) {
          throw new RuleError(`You have ${LIMITS.justMe} "Just me" events, the most allowed. Delete some old ones first.`);
        }
        return;
      }
      case "lists":
        if (s.lists.filter((x) => x.group_id === (row as List).group_id).length >= LIMITS.lists) {
          throw new RuleError(`This group has ${LIMITS.lists} lists, the most allowed.`);
        }
        return;
      case "list_items":
        if (s.items.filter((x) => x.list_id === (row as ListItem).list_id).length >= LIMITS.items) {
          throw new RuleError(`This list has ${LIMITS.items} items, the most allowed. Clear the done ones first.`);
        }
        return;
      case "goals":
        if (s.goals.filter((x) => x.group_id === (row as Goal).group_id).length >= LIMITS.goals) {
          throw new RuleError(`This group has ${LIMITS.goals} goals, the most allowed.`);
        }
        return;
      case "milestones":
        if (s.milestones.filter((x) => x.group_id === (row as Milestone).group_id).length >= LIMITS.milestones) {
          throw new RuleError(`This group has ${LIMITS.milestones} dates, the most allowed.`);
        }
        return;
      case "calendar_sources":
        if (s.sources.filter((x) => x.user_id === ME).length >= LIMITS.sources) {
          throw new RuleError(`You have ${LIMITS.sources} connected calendars, the most allowed. Remove one first.`);
        }
        return;
      case "external_events":
        if (s.external.filter((x) => x.user_id === ME).length >= LIMITS.external) {
          throw new RuleError(`Your connected calendars have ${LIMITS.external} events, the most allowed. Remove a calendar first.`);
        }
        return;
    }
  }

  /**
   * The row as the database would store it: defaults filled in, every field checked (constraints and triggers in
   * schema.sql), fields set by the database (created_by, user_id, done_at/done_by) decided here. `old` is the
   * stored row for an update, null for an insert.
   */
  private check<T extends TableName>(s: DemoState, table: T, r: Rec, old: Tables[T] | null): Tables[T] {
    switch (table) {
      case "events":
        return this.checkEvent(s, r, old as GEvent | null) as Tables[T];
      case "lists":
        return checkList(s, r, old as List | null) as Tables[T];
      case "list_items":
        return this.checkItem(s, r, old as ListItem | null) as Tables[T];
      case "goals":
        return checkGoal(s, r, old as Goal | null) as Tables[T];
      case "milestones":
        return checkMilestone(s, r, old as Milestone | null) as Tables[T];
      case "calendar_sources":
        return checkSource(r) as Tables[T];
      case "external_events":
        return checkExternal(s, r) as Tables[T];
      default:
        throw new Error(`Unknown table: ${String(table)}`);
    }
  }

  private checkEvent(s: DemoState, input: Rec, old: GEvent | null): GEvent {
    const r = old
      ? input
      : withDefaults(
          { notes: "", location: "", all_day: false, repeat: "none", repeat_until: null, skip_dates: [], attendees: [], kind: "event", goal_id: null, reminders: [] },
          input,
        );
    const group_id = ref(r.group_id, "Pick a group or Just me.");
    // Who made it is decided by the database, never taken from the app.
    const created_by = old ? old.created_by : ME;
    const all_day = flag(r.all_day, "Choose whether it's all day.");
    checkSpan(all_day, r.start_at, r.end_at);
    const repeat = oneOf(r.repeat, ["none", "daily", "weekly", "biweekly", "monthly", "yearly"] as const, "Choose how often it repeats.");
    const repeat_until = optionalDate(r.repeat_until, "The day the repeats end isn't a valid date.");
    if (!Array.isArray(r.skip_dates) || r.skip_dates.length > 500 || !r.skip_dates.every(dateOk)) {
      throw new RuleError("The skipped dates aren't valid.");
    }
    if (!Array.isArray(r.attendees) || !r.attendees.every((a) => typeof a === "string" && a !== "")) {
      throw new RuleError("Everyone taking part must be in this group.");
    }
    // No duplicates, first mention wins.
    const attendees = [...new Set(r.attendees as string[])];
    if (attendees.length > 6) throw new RuleError("An event can include up to 6 people.");
    const goal_id = ref(r.goal_id, "That goal belongs to another group.");
    const e: GEvent = {
      id: r.id as string,
      created_at: r.created_at as string,
      updated_at: r.updated_at as string,
      group_id,
      created_by,
      title: text(r.title, 120, true, "Give the event a title of up to 120 characters."),
      notes: text(r.notes, 2000, false, "Notes can be up to 2000 characters."),
      location: text(r.location, 200, false, "The place can be up to 200 characters."),
      all_day,
      start_at: r.start_at as string,
      end_at: r.end_at as string,
      repeat,
      repeat_until,
      skip_dates: [...(r.skip_dates as string[])],
      attendees,
      kind: oneOf(r.kind, ["event", "plan"] as const, "Choose Event or Plan."),
      goal_id,
      reminders: ints(r.reminders, 5, 0, 40320, "Pick up to 5 reminders, each up to 4 weeks before."),
    };

    if (group_id === null) {
      if (attendees.length > 0) throw new RuleError(`"Just me" events can't include other people.`);
      if (goal_id !== null) throw new RuleError(`"Just me" events can't count toward a group goal.`);
      if (created_by !== ME) throw new RuleError(`Only the person who made this event can make it "Just me".`);
      return e;
    }
    if (!isMember(s, group_id)) throw new RuleError("You're not in this group.");
    // Only what changed is checked, so rows saved before someone left still save.
    const groupChanged = !old || old.group_id !== group_id;
    if (attendees.length > 0 && (groupChanged || !sameList(old!.attendees, attendees))) {
      if (!attendees.every((a) => inGroup(s, group_id, a))) throw new RuleError("Everyone taking part must be in this group.");
    }
    if (goal_id !== null && (groupChanged || old!.goal_id !== goal_id)) {
      const goal = s.goals.find((x) => x.id === goal_id);
      if (!goal) throw new RuleError("That goal was deleted. Pick another one or none.");
      if (goal.group_id !== group_id) throw new RuleError("That goal belongs to another group.");
    }
    return e;
  }

  private checkItem(s: DemoState, input: Rec, old: ListItem | null): ListItem {
    const r = old
      ? input
      : withDefaults({ qty: "", done: false, done_by: null, done_at: null, assignee: null, due_date: null, sort: 0 }, input);
    const group_id = ref(r.group_id, "Pick a group.");
    if (group_id === null) throw new RuleError("Pick a group.");
    if (!isMember(s, group_id)) throw new RuleError("You're not in this group.");
    if (old && old.group_id !== group_id) throw new RuleError("An item can't move to another group.");
    const list_id = ref(r.list_id, "That list was deleted.");
    if (list_id === null) throw new RuleError("That list was deleted.");
    if (!old || old.list_id !== list_id) {
      const list = s.lists.find((l) => l.id === list_id);
      if (!list) throw new RuleError("That list was deleted.");
      if (list.group_id !== group_id) throw new RuleError("That list belongs to another group.");
    }
    const assignee = ref(r.assignee, "The person it's assigned to isn't in this group.");
    if (assignee !== null && (!old || old.assignee !== assignee) && !inGroup(s, group_id, assignee)) {
      throw new RuleError("The person it's assigned to isn't in this group.");
    }
    let done_by = ref(r.done_by, "The person who ticked it off isn't in this group.");
    if (done_by !== null && (!old || old.done_by !== done_by) && !inGroup(s, group_id, done_by)) {
      throw new RuleError("The person who ticked it off isn't in this group.");
    }
    const done = flag(r.done, "Choose whether it's done.");
    let done_at = optionalInstant(r.done_at);
    // Ticked off: remember when and by whom (me, unless the app said); unticked: forget both.
    if (!done) {
      done_by = null;
      done_at = null;
    } else if (!old || !old.done) {
      done_at ??= this.stamp();
      done_by ??= s.members.find((m) => m.group_id === group_id && m.user_id === ME)?.id ?? null;
    }
    return {
      id: r.id as string,
      created_at: r.created_at as string,
      updated_at: r.updated_at as string,
      list_id,
      group_id,
      text: text(r.text, 200, true, "Items can be 1 to 200 characters."),
      qty: text(r.qty, 40, false, "The quantity can be up to 40 characters."),
      done,
      done_by,
      done_at,
      assignee,
      due_date: optionalDate(r.due_date, "The due date isn't a valid date."),
      sort: position(r.sort),
      created_by: old ? old.created_by : ME,
    };
  }
}

// =============================================================================================================
// Helpers on the demo state
// =============================================================================================================

function tableRows<T extends TableName>(s: DemoState, table: T): Tables[T][] {
  const field = (FIELD as Record<string, keyof DemoState | undefined>)[table];
  if (!field) throw new Error(`Unknown table: ${String(table)}`);
  return s[field] as unknown as Tables[T][];
}

function isMember(s: DemoState, groupId: string): boolean {
  return s.members.some((m) => m.group_id === groupId && m.user_id === ME);
}

function inGroup(s: DemoState, groupId: string, memberId: string): boolean {
  return s.members.some((m) => m.id === memberId && m.group_id === groupId);
}

function myGroupCount(s: DemoState): number {
  return s.members.filter((m) => m.user_id === ME).length;
}

function isPaletteColor(c: string): boolean {
  return (MEMBER_COLORS as readonly string[]).includes(c);
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether I may see (and so change) a row, as Row Level Security decides. */
function visible(s: DemoState, table: TableName, row: AnyRow): boolean {
  if (table === "events") {
    const e = row as GEvent;
    return e.group_id === null ? e.created_by === ME : isMember(s, e.group_id);
  }
  if (table === "calendar_sources" || table === "external_events") return (row as CalendarSource | ExternalEvent).user_id === ME;
  return isMember(s, (row as List | ListItem | Goal | Milestone).group_id);
}

function requireOwner(s: DemoState, groupId: string): Member {
  const me = s.members.find((m) => m.group_id === groupId && m.user_id === ME);
  if (!me || !s.groups.some((g) => g.id === groupId)) throw new RuleError("You're not in this group.");
  if (me.role !== "owner") throw new RuleError("Only the group's owner can do that.");
  return me;
}

/** The name I get in a group when I don't type one: my profile name, then the start of my email (default_name). */
function defaultName(s: DemoState, given: unknown): string {
  const typed = String(given ?? "").trim();
  if (typed) return typed;
  const profile = clip(s.me.profile.display_name.trim(), 40);
  if (profile) return profile;
  return clip(DEMO_EMAIL.split("@")[0], 40) || "Friend";
}

/** Trimmed, 1..40 characters, nobody else in the group has it (case-insensitive) (check_member_name). */
function checkMemberName(s: DemoState, groupId: string, raw: unknown, except: string | null): string {
  const n = String(raw ?? "").trim();
  if (len(n) < 1 || len(n) > 40) throw new RuleError("Names can be 1 to 40 characters.");
  if (s.members.some((m) => m.group_id === groupId && m.id !== except && m.display_name.toLowerCase() === n.toLowerCase())) {
    throw new RuleError(`Someone in this group is already called ${n}.`);
  }
  return n;
}

/** A group and everything in it (the database's "on delete cascade"). */
function deleteGroupRows(s: DemoState, groupId: string): void {
  s.groups = s.groups.filter((g) => g.id !== groupId);
  s.members = s.members.filter((m) => m.group_id !== groupId);
  s.events = s.events.filter((e) => e.group_id !== groupId);
  s.lists = s.lists.filter((l) => l.group_id !== groupId);
  s.items = s.items.filter((i) => i.group_id !== groupId);
  s.goals = s.goals.filter((g) => g.group_id !== groupId);
  s.milestones = s.milestones.filter((m) => m.group_id !== groupId);
}

function checkList(s: DemoState, input: Rec, old: List | null): List {
  const r = old ? input : withDefaults({ emoji: "", kind: "todo", sort: 0 }, input);
  const group_id = ref(r.group_id, "Pick a group.");
  if (group_id === null) throw new RuleError("Pick a group.");
  if (!isMember(s, group_id)) throw new RuleError("You're not in this group.");
  if (old && old.group_id !== group_id) throw new RuleError("A list can't move to another group.");
  return {
    id: r.id as string,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    group_id,
    name: text(r.name, 60, true, "Give the list a name of up to 60 characters."),
    emoji: text(r.emoji, 8, false, "Pick a single emoji."),
    kind: oneOf(r.kind, ["todo", "grocery", "other"] as const, "Choose To-do, Grocery or Other."),
    sort: position(r.sort),
  };
}

function checkGoal(s: DemoState, input: Rec, old: Goal | null): Goal {
  const r = old ? input : withDefaults({ emoji: "", target: 1, period: "month", active: true }, input);
  const group_id = ref(r.group_id, "Pick a group.");
  if (group_id === null) throw new RuleError("Pick a group.");
  if (!isMember(s, group_id)) throw new RuleError("You're not in this group.");
  if (old && old.group_id !== group_id) throw new RuleError("A goal can't move to another group.");
  if (!Number.isInteger(r.target) || (r.target as number) < 1 || (r.target as number) > 31) {
    throw new RuleError("The target can be 1 to 31.");
  }
  return {
    id: r.id as string,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    group_id,
    title: text(r.title, 60, true, "Give the goal a name of up to 60 characters."),
    emoji: text(r.emoji, 8, false, "Pick a single emoji."),
    target: r.target as number,
    period: oneOf(r.period, ["week", "month"] as const, "Choose per week or per month."),
    active: flag(r.active, "Choose whether the goal is active."),
  };
}

function checkMilestone(s: DemoState, input: Rec, old: Milestone | null): Milestone {
  const r = old ? input : withDefaults({ member_id: null, kind: "other", year_known: true, remind_days: [] }, input);
  const group_id = ref(r.group_id, "Pick a group.");
  if (group_id === null) throw new RuleError("Pick a group.");
  if (!isMember(s, group_id)) throw new RuleError("You're not in this group.");
  const member_id = ref(r.member_id, "That person isn't in this group.");
  if (member_id !== null && (!old || old.member_id !== member_id || old.group_id !== group_id) && !inGroup(s, group_id, member_id)) {
    throw new RuleError("That person isn't in this group.");
  }
  if (!dateOk(r.date)) throw new RuleError("Pick a valid date.");
  const year_known = flag(r.year_known, "Choose whether you know the year.");
  return {
    id: r.id as string,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    group_id,
    member_id,
    title: text(r.title, 80, true, "Give the date a name of up to 80 characters."),
    kind: oneOf(r.kind, ["birthday", "anniversary", "other"] as const, "Choose Birthday, Anniversary or Other."),
    // Year not known: stored as 2000 (a leap year, so 29 February is kept).
    date: year_known ? r.date : `2000-${r.date.slice(5)}`,
    year_known,
    remind_days: ints(r.remind_days, 4, 0, 60, "Pick up to 4 reminders, each up to 60 days before."),
  };
}

function checkSource(input: Rec): CalendarSource {
  const r = withDefaults({ url: null, enabled: true, last_synced_at: null, last_error: null }, input);
  const kind = oneOf(r.kind, ["url", "file"] as const, "Choose a calendar link or a file.");
  // A linked calendar needs the server that refreshes it: the demo keeps imported files only.
  if (kind === "url") throw new RuleError("Linking a calendar by its address needs the connected version with an account. In the demo, import an .ics file instead.");
  if (r.url !== null && r.url !== "") throw new RuleError("An imported file has no address.");
  if (typeof r.color !== "string" || !HEX_RE.test(r.color)) throw new RuleError("Pick one of the colours shown.");
  const last_error = r.last_error === null || r.last_error === undefined ? null : text(r.last_error, 300, false, "That error message is too long.");
  return {
    id: r.id as string,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    // My calendars are always mine.
    user_id: ME,
    name: text(r.name, 60, true, "Give the calendar a name of up to 60 characters."),
    kind,
    url: null,
    color: r.color,
    enabled: flag(r.enabled, "Choose whether the calendar shows."),
    last_synced_at: optionalInstant(r.last_synced_at),
    last_error,
  };
}

function checkExternal(s: DemoState, input: Rec): ExternalEvent {
  const r = withDefaults({ uid: "", title: "", all_day: false }, input);
  const source_id = ref(r.source_id, "That calendar was removed.");
  if (source_id === null || !s.sources.some((c) => c.id === source_id && c.user_id === ME)) {
    throw new RuleError("That calendar was removed.");
  }
  const all_day = flag(r.all_day, "Choose whether it's all day.");
  checkSpan(all_day, r.start_at, r.end_at);
  return {
    id: r.id as string,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    user_id: ME,
    source_id,
    uid: text(r.uid, 500, false, "That event's id is too long."),
    title: text(r.title, 200, false, "Titles can be up to 200 characters."),
    all_day,
    start_at: r.start_at as string,
    end_at: r.end_at as string,
  };
}
