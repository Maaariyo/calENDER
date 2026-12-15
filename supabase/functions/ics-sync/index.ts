// Supabase Edge Function "ics-sync" (Deno): refreshes connected calendars (secret iCal addresses).
// Deploy with: npx supabase functions deploy ics-sync --no-verify-jwt   (it checks callers itself, see below)
//
//   POST, header Authorization: Bearer <user access token>, body {} or {"source_id": "<uuid>"}
//       The app's "Sync now" / "Add by link": that user's URL calendars (or just the one).
//   POST, header x-cron-secret: <CRON_SECRET>, body {"source_id": "<uuid>"} or {}
//       pg_cron (cron.sql) every 30 minutes, one request per calendar that is due. With no source_id: every turned-on
//       URL calendar not synced in 25 minutes, oldest first, as many as fit in about 100 seconds (the rest are
//       still due on the next run).
//
// Each calendar is downloaded safely (fetch.ts: HTTPS only, public hosts only, 10 s, 2 MB), unrolled for
// -30..+180 days (parseIcs) and its occurrences replaced in one transaction (replace_external_events). Failures
// are recorded in calendar_sources.last_error with a message the app shows. At most 5000 occurrences per account.
// Answer: {"results": [{"id", "name", "ok", "count"?, "error"?}]}.
import { createClient } from "jsr:@supabase/supabase-js@2.119.0"; // exact version: this code holds the service key
import { parseIcs } from "../_shared/ics.ts";
import { fetchCalendar, MAX_BYTES, normalizeCalendarUrl, SyncError, TIMEOUT_MS } from "./fetch.ts";

const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  secretKeys ? JSON.parse(secretKeys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

const DAY = 86_400_000;
const MAX_PER_USER = 5000;
const DUE_AFTER_MS = 25 * 60_000;
const USER_MIN_INTERVAL_MS = 20_000; // "Sync now" pressed repeatedly does not re-download within 20 s
const CRON_BUDGET_MS = 100_000; // stay well inside the function's 150 s limit
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Source = { id: string; user_id: string; name: string; url: string | null; last_synced_at: string | null };
type Result = { id: string; name: string; ok: boolean; count?: number; error?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  let body: { source_id?: unknown } = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return json({ error: "The request wasn't valid JSON." }, 400);
  }
  const sourceId = typeof body?.source_id === "string" && UUID.test(body.source_id) ? body.source_id : null;
  if (body?.source_id !== undefined && body?.source_id !== null && !sourceId) return json({ error: "That calendar wasn't found." }, 404);

  try {
    const secret = req.headers.get("x-cron-secret");
    if (secret !== null) {
      if (!CRON_SECRET || !timingSafeEqual(secret, CRON_SECRET)) return json({ error: "forbidden" }, 403);
      return json({ results: await syncAll(await dueSources(sourceId), Date.now() + CRON_BUDGET_MS) });
    }

    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Sign in to sync your calendars." }, 401);
    const { data: auth, error: authError } = await sb.auth.getUser(token);
    if (authError || !auth?.user) return json({ error: "Your session has expired. Sign in again to sync your calendars." }, 401);

    let q = sb.from("calendar_sources").select("id, user_id, name, url, last_synced_at")
      .eq("user_id", auth.user.id).eq("kind", "url").order("created_at").limit(20);
    q = sourceId ? q.eq("id", sourceId) : q.eq("enabled", true);
    const { data, error } = await q;
    if (error) throw error;
    const sources = (data ?? []) as Source[];
    if (sourceId && sources.length === 0) return json({ error: "That calendar wasn't found." }, 404);

    const now = Date.now();
    const recent = sources.filter((s) => s.last_synced_at && now - Date.parse(s.last_synced_at) < USER_MIN_INTERVAL_MS);
    const results = await syncAll(sources.filter((s) => !recent.includes(s)));
    // Synced moments ago: report the stored outcome instead of downloading again.
    for (const s of recent) results.push(await storedResult(s));
    return json({ results });
  } catch (e) {
    console.error(e);
    return json({ error: "Calendar sync failed on the server. Try again in a few minutes." }, 500);
  }
});

/** Cron: one calendar (if it is still a turned-on URL calendar), or every one that is due, oldest first. */
async function dueSources(sourceId: string | null): Promise<Source[]> {
  let q = sb.from("calendar_sources").select("id, user_id, name, url, last_synced_at").eq("kind", "url").eq("enabled", true);
  if (sourceId) {
    q = q.eq("id", sourceId);
  } else {
    const before = new Date(Date.now() - DUE_AFTER_MS).toISOString();
    q = q.or(`last_synced_at.is.null,last_synced_at.lt."${before}"`).order("last_synced_at", { ascending: true, nullsFirst: true }).limit(1000);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Source[];
}

/** Three at a time: quick for a person's few calendars, gentle on the function's limits. No new download starts
 * after `deadline` (ms since epoch); calendars left over stay due for the next run. */
async function syncAll(sources: Source[], deadline = Infinity): Promise<Result[]> {
  const results: Result[] = [];
  const queue = [...sources];
  const worker = async () => {
    for (let s = queue.shift(); s && Date.now() < deadline; s = queue.shift()) results.push(await syncOne(s));
  };
  await Promise.all([worker(), worker(), worker()]);
  return results;
}

async function syncOne(source: Source): Promise<Result> {
  try {
    const url = normalizeCalendarUrl(source.url ?? "");
    const text = await fetchCalendar(url, { resolve: resolveHost, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES });

    // Room left under the per-account cap, not counting this calendar's current occurrences (they are replaced).
    const { count, error: countError } = await sb.from("external_events").select("id", { count: "exact", head: true })
      .eq("user_id", source.user_id).neq("source_id", source.id);
    if (countError) throw countError;
    const room = MAX_PER_USER - (count ?? 0);
    if (room <= 0) {
      throw new SyncError(`Your connected calendars already have ${MAX_PER_USER} events, the most allowed. Remove a calendar first.`);
    }

    const now = Date.now();
    const occurrences = parseIcs(text, new Date(now - 30 * DAY), new Date(now + 180 * DAY), room);
    const rows = occurrences.map((o) => ({
      uid: String(o.uid ?? "").slice(0, 500),
      title: String(o.title ?? "").slice(0, 200),
      all_day: o.all_day,
      start_at: o.start_at,
      end_at: o.end_at,
    }));
    const { data, error } = await sb.rpc("replace_external_events", { p_source: source.id, p_rows: rows });
    if (error) throw error;
    if (data === -1) return { id: source.id, name: source.name, ok: false, error: "This calendar was removed." };
    return { id: source.id, name: source.name, ok: true, count: data as number };
  } catch (e) {
    const message = e instanceof SyncError ? e.message : "Something went wrong while reading this calendar. It will be tried again later.";
    if (!(e instanceof SyncError)) console.error("sync failed", source.id, e);
    const { error } = await sb.from("calendar_sources")
      .update({ last_synced_at: new Date().toISOString(), last_error: message.slice(0, 300) }).eq("id", source.id);
    if (error) console.error("could not record the sync error", source.id, error);
    return { id: source.id, name: source.name, ok: false, error: message };
  }
}

async function storedResult(s: Source): Promise<Result> {
  const { data } = await sb.from("calendar_sources").select("last_error").eq("id", s.id).maybeSingle();
  const err = (data as { last_error: string | null } | null)?.last_error;
  return err ? { id: s.id, name: s.name, ok: false, error: err } : { id: s.id, name: s.name, ok: true };
}

/** Every address the host resolves to; [] when DNS lookups are not available here (the URL checks still apply). */
async function resolveHost(hostname: string): Promise<string[]> {
  const out: string[] = [];
  for (const type of ["A", "AAAA"] as const) {
    try {
      out.push(...(await Deno.resolveDns(hostname, type)));
    } catch {
      // No records of this type, or lookups not permitted in this runtime.
    }
  }
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
