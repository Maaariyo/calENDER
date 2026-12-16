// Hosted mode: Supabase (Postgres with Row Level Security and checked functions, see supabase/schema.sql).
// Group data is shared by its members through RLS; groups and members change only through the database
// functions, which repeat the app's rules. Rule errors come back as SQLSTATE GY001 with a message to show as is;
// a stale edit of a member comes back as GY409.
import { newId } from "../id.ts";
import {
  createClient,
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
  isAuthRetryableFetchError,
  type RealtimeChannel,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { addDays, parseYmd, today } from "../dates.ts";
import { parseIcs } from "../ics.ts";
import {
  DEFAULT_SETTINGS,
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
import { ConflictError, OfflineError, RuleError, type AuthState, type InviteInfo, type NewGroup, type NewRow, type Repo } from "./types.ts";

const CACHE_PREFIX = "groupy.cache.v1:"; // + user id: the copy saved at the last successful load
const LAST_USER_KEY = "groupy.cache.user"; // who was signed in, so the offline copy opens with an expired session
const PAGE = 1000; // the API returns at most this many rows per request
const MAX_EXTERNAL = 5000; // connected-calendar occurrences per account (schema.sql)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?Z$/;
const NETWORK_RE =
  /failed to fetch|fetch failed|networkerror|network request failed|load failed|network connection was lost|internet connection appears to be offline|err_internet_disconnected|err_network_changed/i;
const LIVE_TABLES = ["group_members", "events", "lists", "list_items", "goals", "milestones"] as const;

interface DbError {
  message: string;
  code?: string;
  details?: string | null;
}
interface DbResult<T> {
  data: T | null;
  error: DbError | null;
  status?: number;
}
interface SyncResult {
  id: string;
  name: string;
  ok: boolean;
  count?: number;
  error?: string;
}

const offlineNow = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Turns a database/API error into the app's error types (lib/repo/types.ts). */
function toError(e: DbError, status?: number): Error {
  const code = e.code ?? "";
  const message = e.message ?? "";
  if (code === "GY001" || code === "P0001") return new RuleError(message);
  if (code === "GY409" || code === "40001" || code === "23505" || code === "23503") return new ConflictError(); // changed or removed elsewhere
  if (status === 0 || offlineNow() || NETWORK_RE.test(message) || NETWORK_RE.test(e.details ?? "")) return new OfflineError();
  if (code === "42501") return new RuleError("You don't have access to this any more. It may have been removed from the group.");
  if (code === "23514" || code === "23502" || code.startsWith("22")) {
    return new RuleError("Something here is too long or not allowed. Check it and try again.");
  }
  if (code === "PGRST301" || code === "PGRST303" || /jwt expired/i.test(message)) {
    return new RuleError("Your session has expired. Sign out, then sign in again.");
  }
  if (code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01") {
    return new Error("This site's database isn't set up for this version of Groupy. Its owner needs to run supabase/schema.sql again.");
  }
  return new Error(message || "Something went wrong. Please try again.");
}

function check<T>(res: DbResult<T>): T {
  if (res.error) throw toError(res.error, res.status);
  return res.data as T;
}

/** Plain-English versions of the Supabase Auth errors people actually hit. */
function authError(e: { message: string; code?: string }): Error {
  if (isAuthRetryableFetchError(e) || NETWORK_RE.test(e.message)) return new OfflineError();
  const code = e.code ?? "";
  if (code === "signup_disabled" || /signups? not allowed/i.test(e.message)) return new Error("New sign-ups are closed.");
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || /rate limit/i.test(e.message)) {
    return new Error("Too many attempts. Wait a while (up to an hour) and try again.");
  }
  if (code === "invalid_credentials" || e.message === "Invalid login credentials") return new Error("Wrong email or password.");
  if (code === "email_not_confirmed" || /email not confirmed/i.test(e.message)) {
    return new Error("Confirm your email first: open the link we sent you, then sign in.");
  }
  if (code === "user_already_exists" || code === "email_exists" || /already registered/i.test(e.message)) {
    return new Error("There's already an account with this email. Sign in instead.");
  }
  if (code === "same_password") return new Error("Choose a password that's different from your current one.");
  if (code === "email_address_invalid" || /invalid.*email|email.*invalid/i.test(e.message)) return new Error("That email address doesn't look right.");
  if (/not authori[sz]ed/i.test(e.message)) {
    return new Error("This site can't send email to that address yet. Its owner needs to set up custom email (docs/SUPABASE.md).");
  }
  return new Error(e.message || "Something went wrong. Please try again.");
}

/** Settings saved by any version of the app, with every field checked and defaults filled in. */
function cleanSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  const reminders = Array.isArray(s.default_reminders)
    ? [...new Set(s.default_reminders.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 40320))].slice(0, 5)
    : DEFAULT_SETTINGS.default_reminders;
  return {
    week_starts: s.week_starts === 0 || s.week_starts === 1 ? s.week_starts : DEFAULT_SETTINGS.week_starts,
    time_format: s.time_format === "12h" || s.time_format === "24h" ? s.time_format : DEFAULT_SETTINGS.time_format,
    default_reminders: reminders,
    day_start: hhmm(s.day_start, DEFAULT_SETTINGS.day_start),
    day_end: hhmm(s.day_end, DEFAULT_SETTINGS.day_end),
    weekly_digest: typeof s.weekly_digest === "boolean" ? s.weekly_digest : DEFAULT_SETTINGS.weekly_digest,
  };
}

/** At most n characters (code points, as the database counts them). */
const clip = (text: string, n: number) => [...(text ?? "")].slice(0, n).join("");

function dateOk(d: string): boolean {
  if (!DATE_RE.test(d)) return false;
  const y = Number(d.slice(0, 4));
  if (y < 1900 || y > 2200) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

/** Same rules as span_ok() in schema.sql, so an import never fails on one odd event. */
function spanOk(allDay: boolean, start: string, end: string): boolean {
  if (allDay) return dateOk(start) && dateOk(end) && end >= start;
  return INSTANT_RE.test(start) && INSTANT_RE.test(end) && dateOk(start.slice(0, 10)) && dateOk(end.slice(0, 10)) && Date.parse(end) > Date.parse(start);
}

/** webcal:// becomes https://; the server checks the rest (public host, size, time) when it syncs. */
function cleanCalendarUrl(raw: string): string {
  const text = (raw ?? "").trim().replace(/^webcals?:\/\//i, "https://");
  if (!text) throw new RuleError("Paste the calendar's secret address first.");
  if (text.length > 2000) throw new RuleError("That address is too long.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new RuleError("That doesn't look like a web address. Copy the calendar's full secret address (it starts with https:// or webcal://).");
  }
  if (url.protocol !== "https:") throw new RuleError("The address must start with https:// (or webcal://).");
  if (url.username || url.password) throw new RuleError("Use the calendar's secret address without a user name or password in it.");
  url.hash = "";
  return url.toString();
}

/** Base address for links in emails: the hosted site's address when set (the native apps), else this page's. */
function siteBase(): string | null {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//.test(configured)) return configured;
  if (typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)) return window.location.origin;
  return null;
}

/** Hosted mode. */
export class SupabaseRepo implements Repo {
  readonly mode = "supabase" as const;
  private sb: SupabaseClient;
  private url: string;
  private lastSync = "";
  private recovery = false;
  private pendingRecovery: { access_token: string; refresh_token: string } | null = null;
  private linkError: string | null = null;
  private linkNotice: string | null = null;
  private cleanUrl = false;
  private listeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;
  private channelKey = "";
  private watched: { uid: string; groupIds: string[] } | null = null;
  /** Ids of every shared row in the last load, so a DELETE event (which carries only the id) can be matched. */
  private knownIds = new Set<string>();

  constructor(url: string, key: string) {
    this.url = url.replace(/\/+$/, "");
    // Sessions in the address bar are only accepted from a password-reset link (type=recovery). The client's own
    // URL detection is off: it would sign anyone into whatever account a crafted link names.
    if (typeof window !== "undefined") {
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const query = new URLSearchParams(window.location.search);
      const get = (k: string) => hash.get(k) ?? query.get(k);
      const access_token = hash.get("access_token");
      const refresh_token = hash.get("refresh_token");
      const type = get("type");
      if (type === "recovery" && access_token && refresh_token) this.pendingRecovery = { access_token, refresh_token };
      else if (access_token && (type === "signup" || type === "email" || type === "invite")) this.linkNotice = "Your email is confirmed. Sign in to continue.";
      else if (access_token && type === "email_change") this.linkNotice = "Your new email address is confirmed. Sign in with it.";
      // Fixed wording: never echo text from the link itself.
      if (get("error") || get("error_code")) {
        this.linkError = get("error_code") === "otp_expired" ? "That email link has expired or was already used. Request a new one." : "That link didn't work. Request a new one.";
      }
      this.cleanUrl = !!(access_token || refresh_token || get("error") || get("error_code"));
    }
    this.sb = createClient(this.url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Accounts
  // ---------------------------------------------------------------------------------------------------------

  async getAuth(): Promise<AuthState> {
    if (this.cleanUrl) {
      // Take the tokens out of the address bar (history, screenshots). After an await, so it runs once the router
      // has written its own first history entry. The app's own query (?join=...) is kept.
      await Promise.resolve();
      this.cleanUrl = false;
      const q = new URLSearchParams(window.location.search);
      for (const k of ["error", "error_code", "error_description", "type", "access_token", "refresh_token", "expires_in", "expires_at", "token_type"]) q.delete(k);
      const rest = q.toString();
      history.replaceState(history.state, "", window.location.pathname + (rest ? `?${rest}` : ""));
    }
    if (this.pendingRecovery) {
      const tokens = this.pendingRecovery;
      this.pendingRecovery = null;
      // Never let a link replace a session that is already open: a crafted "reset" link could otherwise switch
      // someone into another account without them noticing.
      if ((await this.sb.auth.getSession()).data.session) {
        this.linkError = "You're already signed in. To use a password reset link, sign out first, then open the link again.";
        return this.getAuth();
      }
      // Set first: setSession fires SIGNED_IN, which re-reads auth before this call returns.
      this.recovery = true;
      const { error } = await this.sb.auth.setSession(tokens);
      if (error) {
        this.recovery = false;
        this.linkError = "That email link has expired or was already used. Request a new one.";
      }
    }
    const { data, error } = await this.sb.auth.getSession();
    const session = data.session;
    if (!session) {
      // No connection and the access token needs a refresh: carry on with the offline copy of the last account.
      if (error && isAuthRetryableFetchError(error)) {
        const last = this.lastUser();
        if (last) return { kind: "signed-in", email: last.email };
      }
      const notice = this.linkError ?? this.linkNotice;
      this.linkError = this.linkNotice = null;
      return notice ? { kind: "signed-out", notice } : { kind: "signed-out" };
    }
    const email = session.user.email ?? null;
    this.rememberUser(session.user.id, email);
    if (this.recovery) return { kind: "recovery", email };
    const notice = this.linkError; // a link that could not be used while signed in: said once
    this.linkError = this.linkNotice = null;
    return notice ? { kind: "signed-in", email, notice } : { kind: "signed-in", email };
  }

  async signIn(email: string, password: string): Promise<void> {
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw authError(error);
  }

  async signUp(email: string, password: string, displayName: string): Promise<"signed-in" | "check-email"> {
    const base = siteBase();
    const { data, error } = await this.sb.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: clip(displayName.trim(), 40) }, ...(base ? { emailRedirectTo: `${base}/` } : {}) },
    });
    if (error) throw authError(error);
    return data.session ? "signed-in" : "check-email";
  }

  async signOut(): Promise<void> {
    this.recovery = false;
    this.lastSync = "";
    this.closeChannel();
    this.watched = null;
    this.knownIds.clear();
    // This device must stop receiving this account's reminders, or the next person to use it would see them.
    try {
      const reg = typeof navigator !== "undefined" ? await navigator.serviceWorker?.getRegistration() : undefined;
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        await this.sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
    } catch {
      /* sign out regardless */
    }
    // The offline copy is personal data: never leave it behind on a shared computer.
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE_PREFIX) || k === LAST_USER_KEY) localStorage.removeItem(k);
    } catch {
      /* storage blocked */
    }
    // Signing out everywhere needs the server; offline, at least sign out on this device.
    const { error } = await this.sb.auth.signOut();
    if (error) await this.sb.auth.signOut({ scope: "local" });
  }

  async requestPasswordReset(email: string): Promise<void> {
    const base = siteBase();
    // The link returns to this site; Supabase allows it when it matches the Site URL or a listed Redirect URL.
    const { error } = await this.sb.auth.resetPasswordForEmail(email.trim(), base ? { redirectTo: `${base}/` } : {});
    // "Not authorized" only happens for existing accounts outside the Supabase team: reporting it would reveal
    // that the account exists, so it gets the same answer as an unknown email.
    if (error && !/not authori[sz]ed/i.test(error.message)) throw authError(error);
  }

  async updatePassword(password: string): Promise<void> {
    // Leave recovery mode first: the USER_UPDATED event re-reads auth before updateUser returns.
    this.recovery = false;
    const { error } = await this.sb.auth.updateUser({ password });
    if (error) {
      this.recovery = true;
      throw authError(error);
    }
  }

  onAuthChange(cb: () => void): () => void {
    const { data } = this.sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") cb();
    });
    return () => data.subscription.unsubscribe();
  }

  private rememberUser(id: string, email: string | null) {
    try {
      localStorage.setItem(LAST_USER_KEY, JSON.stringify({ id, email }));
    } catch {
      /* storage blocked: the offline copy is a convenience */
    }
  }

  private lastUser(): { id: string; email: string | null } | null {
    try {
      const v = JSON.parse(localStorage.getItem(LAST_USER_KEY) ?? "null") as { id?: unknown; email?: unknown } | null;
      return v && typeof v.id === "string" ? { id: v.id, email: typeof v.email === "string" ? v.email : null } : null;
    } catch {
      return null;
    }
  }

  private async session(): Promise<{ id: string; email: string | null }> {
    const { data, error } = await this.sb.auth.getSession();
    const user = data.session?.user;
    if (user) return { id: user.id, email: user.email ?? null };
    if ((error && isAuthRetryableFetchError(error)) || offlineNow()) throw new OfflineError();
    throw new RuleError("You're signed out. Sign in again.");
  }

  private async userId(): Promise<string> {
    return (await this.session()).id;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------------------------------------

  /** Every visible row of a table, in pages (the API stops at 1000 rows per request and says nothing). */
  private async all<T>(table: string, order: string[] = ["id"], columns = "*"): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = this.sb.from(table).select(columns);
      for (const o of order) q = q.order(o);
      // Rows of a table named at run time: typed by the caller.
      const page = check<T[]>((await q.range(from, from + PAGE - 1)) as unknown as DbResult<T[]>) ?? [];
      out.push(...page);
      if (page.length < PAGE) return out;
    }
  }

  private async fetchAll(): Promise<Data> {
    const me = await this.session();
    const [profileRes, groups, members, events, lists, items, goals, milestones, sources, external] = await Promise.all([
      this.sb.from("profiles").select("*").eq("user_id", me.id).maybeSingle(),
      this.all<Group>("groups", ["created_at", "id"]),
      this.all<Member>("group_members", ["joined_at", "id"]),
      this.all<GEvent>("events"),
      this.all<List>("lists", ["sort", "id"]),
      this.all<ListItem>("list_items", ["sort", "id"]),
      this.all<Goal>("goals"),
      this.all<Milestone>("milestones"),
      this.all<CalendarSource>("calendar_sources", ["created_at", "id"]),
      this.all<ExternalEvent>("external_events"),
    ]);
    let row = check<Profile | null>(profileRes as DbResult<Profile | null>);
    if (!row) {
      // Accounts made before the profile trigger existed: create the row now.
      check(await this.sb.from("profiles").upsert({ user_id: me.id }, { onConflict: "user_id", ignoreDuplicates: true }));
      row = { user_id: me.id, display_name: "", emoji: "", settings: DEFAULT_SETTINGS, updated_at: new Date().toISOString() };
    }
    const profile: Profile = {
      user_id: row.user_id,
      display_name: row.display_name ?? "",
      emoji: row.emoji ?? "",
      settings: cleanSettings(row.settings),
      updated_at: row.updated_at,
    };
    return {
      me: { user_id: me.id, email: me.email, profile },
      groups,
      members,
      events: events.map((e) => ({ ...e, skip_dates: e.skip_dates ?? [], attendees: e.attendees ?? [], reminders: e.reminders ?? [] })),
      lists,
      items,
      goals,
      milestones: milestones.map((m) => ({ ...m, remind_days: m.remind_days ?? [] })),
      sources,
      external,
    };
  }

  /** Loads everything; with no connection, falls back to the copy saved at the last successful load. */
  async load(): Promise<Data> {
    let uid: string | null = null;
    try {
      // The device knows it has no connection: open the saved copy at once instead of waiting for retries.
      if (offlineNow()) throw new OfflineError();
      uid = await this.userId();
      const data = await this.fetchAll();
      try {
        localStorage.setItem(CACHE_PREFIX + uid, JSON.stringify({ at: new Date().toISOString(), data }));
      } catch {
        /* storage full or blocked: the offline copy is a convenience */
      }
      this.watched = { uid, groupIds: data.groups.map((g) => g.id) };
      this.knownIds = new Set(
        [data.groups, data.members, data.events, data.lists, data.items, data.goals, data.milestones].flatMap((rows) => rows.map((r) => r.id)),
      );
      this.ensureChannel();
      return data;
    } catch (e) {
      if (!(e instanceof OfflineError)) throw e;
      const id = uid ?? this.lastUser()?.id;
      const saved = id ? this.readOffline(id) : null;
      if (!saved) throw e;
      return saved;
    }
  }

  private readOffline(uid: string): Data | null {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + uid);
      if (!raw) return null;
      const { at, data } = JSON.parse(raw) as { at: string; data: Data };
      if (!data?.me || data.me.user_id !== uid) return null;
      const list = <T>(v: T[] | undefined) => (Array.isArray(v) ? v : []);
      return {
        me: { ...data.me, profile: { ...data.me.profile, settings: cleanSettings(data.me.profile?.settings) } },
        groups: list(data.groups),
        members: list(data.members),
        events: list(data.events),
        lists: list(data.lists),
        items: list(data.items),
        goals: list(data.goals),
        milestones: list(data.milestones),
        sources: list(data.sources),
        external: list(data.external),
        offlineSince: at,
      };
    } catch {
      return null;
    }
  }

  async loadBusy(groupIds: string[], fromIso: string, toIso: string): Promise<BusyBlock[]> {
    const ids = [...new Set(groupIds)].filter((id) => UUID_RE.test(id));
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (!ids.length || !(to.getTime() > from.getTime())) return [];
    const rows: BusyRow[] = [];
    for (let at = 0; ; at += PAGE) {
      const page =
        check<BusyRow[]>(await this.sb.rpc("group_busy_rows", { p_groups: ids, p_from: from.toISOString(), p_to: to.toISOString() }).range(at, at + PAGE - 1)) ?? [];
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    return expandBusy(
      rows.map((r) => ({ ...r, skip_dates: r.skip_dates ?? [], repeat: r.repeat ?? "none", repeat_until: r.repeat_until ?? null })),
      from,
      to,
    );
  }

  /**
   * Live changes in my groups (Supabase Realtime, RLS applies). The channel follows the groups of the latest
   * load: it is rebuilt when I join or leave a group.
   */
  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    this.ensureChannel();
    return () => {
      this.listeners.delete(cb);
      if (this.listeners.size === 0) this.closeChannel();
    };
  }

  private ensureChannel() {
    if (!this.listeners.size || !this.watched) return;
    const { uid, groupIds } = this.watched;
    const ids = [...groupIds].filter((id) => UUID_RE.test(id)).sort();
    const key = `${uid}|${ids.join(",")}`;
    if (this.channel && key === this.channelKey) return;
    this.closeChannel();
    const notify = () => {
      for (const l of [...this.listeners]) l();
    };
    const channel = this.sb.channel(`groupy:${uid}:${Date.now().toString(36)}`);
    if (ids.length) {
      const list = ids.join(",");
      channel.on("postgres_changes", { event: "*", schema: "public", table: "groups", filter: `id=in.(${list})` }, notify);
      for (const table of LIVE_TABLES) {
        channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `group_id=in.(${list})` }, notify);
      }
    }
    // Joining or leaving a group, and "Just me" events, from my other devices.
    channel.on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `user_id=eq.${uid}` }, notify);
    channel.on("postgres_changes", { event: "*", schema: "public", table: "events", filter: `created_by=eq.${uid}` }, notify);
    // Realtime can't filter DELETE events (with RLS they carry only the primary key), so the filtered listeners
    // above never hear about rows other members delete. Listen to deletes unfiltered and reload only when the
    // deleted id is one this account had loaded.
    const onDelete = (payload: { old?: { id?: unknown } }) => {
      const id = payload.old?.id;
      if (typeof id === "string" && this.knownIds.has(id)) notify();
    };
    for (const table of ["groups", ...LIVE_TABLES]) {
      channel.on("postgres_changes", { event: "DELETE", schema: "public", table }, onDelete);
    }
    channel.subscribe();
    this.channel = channel;
    this.channelKey = key;
  }

  private closeChannel() {
    if (this.channel) void this.sb.removeChannel(this.channel);
    this.channel = null;
    this.channelKey = "";
  }

  // ---------------------------------------------------------------------------------------------------------
  // Generic rows
  // ---------------------------------------------------------------------------------------------------------

  async insert<T extends TableName>(table: T, row: NewRow<T>): Promise<void> {
    // The database sets created_at, updated_at and created_by (to the signed-in account) itself.
    const { created_at: _c, updated_at: _u, created_by: _b, ...fields } = row as Record<string, unknown>;
    // Private rows always belong to the signed-in account (Row Level Security refuses anything else).
    if (table === "calendar_sources" || table === "external_events") fields.user_id = await this.userId();
    check(await this.sb.from(table).insert(fields));
  }

  async update<T extends TableName>(table: T, seen: Tables[T], patch: Partial<Tables[T]>): Promise<void> {
    // The database owns id, created_at, updated_at and created_by.
    const { id: _id, created_at: _c, updated_at: _u, created_by: _b, ...fields } = patch as Record<string, unknown>;
    if (Object.keys(fields).length === 0) return;
    const rows = check<unknown[]>(await this.sb.from(table).update(fields).eq("id", seen.id).eq("updated_at", seen.updated_at).select("id"));
    if (!rows || rows.length === 0) throw new ConflictError(); // changed or deleted on another device
  }

  async remove(table: TableName, id: string): Promise<void> {
    check(await this.sb.from(table).delete().eq("id", id));
  }

  async saveProfile(p: Pick<Profile, "display_name" | "emoji" | "settings">): Promise<void> {
    const user_id = await this.userId();
    check(
      await this.sb
        .from("profiles")
        .upsert({ user_id, display_name: clip(p.display_name.trim(), 40), emoji: clip(p.emoji.trim(), 8), settings: cleanSettings(p.settings) }, { onConflict: "user_id" }),
    );
  }

  // ---------------------------------------------------------------------------------------------------------
  // Groups and members (all checked by the database functions)
  // ---------------------------------------------------------------------------------------------------------

  async createGroup(g: NewGroup): Promise<string> {
    return check<string>(
      await this.sb.rpc("create_group", { p_name: g.name, p_emoji: g.emoji, p_color: g.color, p_my_name: g.my_name, p_managed: g.managed ?? [] }),
    );
  }

  async updateGroup(id: string, patch: { name?: string; emoji?: string; color?: string }): Promise<void> {
    check(await this.sb.rpc("update_group", { p_group: id, p_name: patch.name ?? null, p_emoji: patch.emoji ?? null, p_color: patch.color ?? null }));
  }

  async resetInvite(groupId: string): Promise<void> {
    check(await this.sb.rpc("reset_invite", { p_group: groupId }));
  }

  async setInviteEnabled(groupId: string, enabled: boolean): Promise<void> {
    check(await this.sb.rpc("set_invite_enabled", { p_group: groupId, p_enabled: enabled }));
  }

  async inviteInfo(token: string): Promise<InviteInfo | null> {
    const t = token.trim();
    if (!TOKEN_RE.test(t)) return null;
    const rows = check<InviteInfo[]>(await this.sb.rpc("invite_info", { p_token: t })) ?? [];
    const r = rows[0];
    return r
      ? { group_name: r.group_name, emoji: r.emoji ?? "", member_count: Number(r.member_count), can_join: !!r.can_join, already_member: !!r.already_member }
      : null;
  }

  async joinGroup(token: string, displayName: string): Promise<string> {
    const t = token.trim();
    if (!TOKEN_RE.test(t)) throw new RuleError("That invite link isn't valid.");
    return check<string>(await this.sb.rpc("join_group", { p_token: t, p_name: displayName }));
  }

  async addManagedMember(groupId: string, name: string): Promise<void> {
    check(await this.sb.rpc("add_managed_member", { p_group: groupId, p_name: name }));
  }

  async updateMember(seen: Member, patch: { display_name?: string; color?: string; share_mode?: ShareMode; role?: "owner" }): Promise<void> {
    check(
      await this.sb.rpc("update_member", {
        p_member: seen.id,
        p_seen: seen.updated_at,
        p_display_name: patch.display_name ?? null,
        p_color: patch.color ?? null,
        p_share_mode: patch.share_mode ?? null,
        p_role: patch.role ?? null,
      }),
    );
  }

  async removeMember(memberId: string): Promise<void> {
    check(await this.sb.rpc("remove_member", { p_member: memberId }));
  }

  async leaveGroup(groupId: string): Promise<void> {
    check(await this.sb.rpc("leave_group", { p_group: groupId }));
  }

  async deleteGroup(groupId: string): Promise<void> {
    check(await this.sb.rpc("delete_group", { p_group: groupId }));
  }

  // ---------------------------------------------------------------------------------------------------------
  // Connected calendars
  // ---------------------------------------------------------------------------------------------------------

  async addCalendarUrl(name: string, url: string, color: string): Promise<void> {
    const user_id = await this.userId();
    const id = newId();
    const row = {
      id,
      user_id,
      name: clip(name.trim(), 60) || "Calendar",
      kind: "url",
      url: cleanCalendarUrl(url),
      color,
      enabled: true,
      last_synced_at: null,
      last_error: null,
    };
    check(await this.sb.from("calendar_sources").insert(row));
    try {
      const results = await this.invokeSync({ source_id: id });
      const r = results.find((x) => x.id === id);
      if (!r) throw new Error("The calendar couldn't be read. Try again.");
      if (!r.ok) throw new RuleError(r.error ?? "The calendar couldn't be read. Check the address and try again.");
    } catch (e) {
      // Nothing half-added: a mistyped or unreachable address leaves no calendar behind.
      await this.sb.from("calendar_sources").delete().eq("id", id);
      throw e;
    }
  }

  async syncCalendars(sourceId?: string): Promise<void> {
    const results = await this.invokeSync(sourceId ? { source_id: sourceId } : {});
    const failed = results.filter((r) => !r.ok);
    if (!failed.length) return;
    const names = failed.map((f) => f.name).join(", ");
    throw new RuleError(`Couldn't refresh ${names}: ${failed[0].error ?? "try again later."}`);
  }

  private async invokeSync(body: { source_id?: string }): Promise<SyncResult[]> {
    await this.userId(); // signed in (and online) first, for a clear message
    const { data, error } = await this.sb.functions.invoke("ics-sync", { body });
    if (error) throw await this.functionError(error);
    const results = (data as { results?: SyncResult[] } | null)?.results;
    if (!Array.isArray(results)) throw new Error("The calendar service gave an unexpected answer. Try again later.");
    return results;
  }

  private async functionError(error: unknown): Promise<Error> {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response;
      let body: { error?: unknown; message?: unknown } = {};
      try {
        body = (await res.json()) as typeof body;
      } catch {
        /* not JSON */
      }
      if (typeof body.error === "string" && body.error) return res.status >= 500 ? new Error(body.error) : new RuleError(body.error);
      if (res.status === 404) return new Error("Calendar sync isn't set up on this site yet (the ics-sync function is missing; see docs/SUPABASE.md).");
      if (res.status === 401) return new RuleError("Your session has expired. Sign out, then sign in again.");
      return new Error(`The calendar service failed (HTTP ${res.status}). Try again later.`);
    }
    if (error instanceof FunctionsFetchError) {
      return offlineNow() ? new OfflineError() : new Error("Couldn't reach the calendar service. Check your connection and try again.");
    }
    if (error instanceof FunctionsRelayError) return new Error("The calendar service is unavailable right now. Try again later.");
    return error instanceof Error ? error : new Error(String(error));
  }

  async importIcsFile(name: string, icsText: string, color: string): Promise<number> {
    const user_id = await this.userId();
    // -30..+180 days around today, as local days (the day after +180 is the exclusive end).
    const now = today();
    const from = parseYmd(addDays(now, -30));
    const to = parseYmd(addDays(now, 181));

    const counted = await this.sb.from("external_events").select("id", { count: "exact", head: true });
    if (counted.error) throw toError(counted.error, counted.status);
    const room = MAX_EXTERNAL - (counted.count ?? 0);
    if (room <= 0) throw new RuleError(`Your connected calendars already have ${MAX_EXTERNAL} events, the most allowed. Remove a calendar first.`);

    const occurrences = parseIcs(icsText, from, to, room).filter((o) => spanOk(o.all_day, o.start_at, o.end_at));
    if (!occurrences.length) throw new RuleError("No events found in this file from the last 30 days or the next 6 months.");

    const source_id = newId();
    check(
      await this.sb.from("calendar_sources").insert({
        id: source_id,
        user_id,
        name: clip(name.trim(), 60) || "Imported calendar",
        kind: "file",
        url: null,
        color,
        enabled: true,
        last_synced_at: new Date().toISOString(),
        last_error: null,
      }),
    );
    const rows = occurrences.map((o) => ({
      id: newId(),
      user_id,
      source_id,
      uid: clip(o.uid ?? "", 500),
      title: clip(o.title ?? "", 200),
      all_day: o.all_day,
      start_at: o.start_at,
      end_at: o.end_at,
    }));
    try {
      for (let i = 0; i < rows.length; i += 500) check(await this.sb.from("external_events").insert(rows.slice(i, i + 500)));
    } catch (e) {
      // All or nothing: removing the calendar removes the occurrences already saved.
      await this.sb.from("calendar_sources").delete().eq("id", source_id);
      throw e;
    }
    return rows.length;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Reminders
  // ---------------------------------------------------------------------------------------------------------

  async syncNotifications(list: PlannedNotification[]): Promise<void> {
    const user_id = await this.userId();
    const cutoffMs = Date.now() + 60_000; // the next minute belongs to the sender
    const cutoff = new Date(cutoffMs).toISOString();
    // The server caps planned reminders at 3000 per account; keep the soonest 2000 (later ones are planned on a
    // later visit, as time moves on).
    const rows = list
      .filter((n) => Date.parse(n.fire_at) > cutoffMs && n.key)
      .slice(0, 2000)
      .map((n) => ({
        user_id,
        key: clip(n.key, 200),
        fire_at: new Date(n.fire_at).toISOString(),
        title: clip(n.title, 120) || "Reminder",
        body: clip(n.body ?? "", 300),
        url: /^\/(?![/\\])/.test(n.url ?? "") && (n.url ?? "").length <= 200 ? n.url : "/",
        source: "plan",
      }));
    const signature = `${user_id}|${JSON.stringify(rows)}`;
    if (signature === this.lastSync) return;
    check(await this.sb.from("notifications").delete().eq("user_id", user_id).eq("source", "plan").is("sent_at", null).gt("fire_at", cutoff));
    // In chunks: if one fails, the reminders already saved still fire. Keys already sent are left alone.
    for (let i = 0; i < rows.length; i += 500) {
      check(await this.sb.from("notifications").upsert(rows.slice(i, i + 500), { onConflict: "user_id,key", ignoreDuplicates: true }));
    }
    this.lastSync = signature;
  }

  async savePushSubscription(sub: PushSubscriptionJSON): Promise<void> {
    if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      throw new RuleError("This browser gave an incomplete notification subscription. Try turning reminders on again.");
    }
    check(await this.sb.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth }));
  }

  async removePushSubscription(endpoint: string): Promise<void> {
    check(await this.sb.from("push_subscriptions").delete().eq("endpoint", endpoint));
  }

  async sendTestReminder(): Promise<void> {
    const user_id = await this.userId();
    const devices = await this.sb.from("push_subscriptions").select("id", { count: "exact", head: true });
    if (devices.error) throw toError(devices.error, devices.status);
    if (!devices.count) throw new RuleError("Turn on reminders for this device first.");
    // source "test", so the next re-plan of reminders does not delete it before the sender runs.
    check(
      await this.sb.from("notifications").insert({
        user_id,
        key: `test:${Date.now()}`,
        fire_at: new Date().toISOString(),
        title: "Test reminder",
        body: "Reminders reach this device. You can turn them off in Settings.",
        url: "/settings/",
        source: "test",
      }),
    );
  }

  async calendarFeed(reset: boolean): Promise<string | null> {
    const token = check<string>(await this.sb.rpc("calendar_feed_token", { p_reset: reset }));
    return `${this.url}/functions/v1/feed?token=${encodeURIComponent(token)}`;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Data
  // ---------------------------------------------------------------------------------------------------------

  async exportAll(): Promise<unknown> {
    const data = await this.fetchAll();
    const reminders = await this.all<Record<string, unknown>>("notifications", ["fire_at", "id"], "key, fire_at, title, body, url, source, sent_at");
    return { app: "Groupy", exported_at: new Date().toISOString(), ...data, reminders };
  }

  async resetDemo(): Promise<void> {
    throw new RuleError("Resetting sample data is only available in the demo.");
  }
}
