// Supabase Edge Function "push" (Deno): sends reminders by Web Push (VAPID).
// Deploy with: npx supabase functions deploy push --no-verify-jwt   (it checks callers itself, see below)
//   POST with header x-cron-secret: sends every reminder that is due (pg_cron calls it each minute, cron.sql).
//   POST ?id=<notification id>&act=<action>: a notification button was tapped (the service worker calls it).
//     The id is an unguessable UUID that only ever reaches the owner's devices, so it acts as the key.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com), CRON_SECRET.
import { createClient } from "jsr:@supabase/supabase-js@2.119.0"; // exact versions: this code holds the service key
import webpush from "npm:web-push@3.6.7";
import { actionsFor, listItemId, snoozeMinutes } from "./actions.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Supabase retires the legacy service_role key: prefer the new secret key when present.
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const sb = createClient(SUPABASE_URL, secretKeys ? JSON.parse(secretKeys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Only real browser push services: a made-up endpoint could otherwise make this function call any host.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const pushable = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.test(u.hostname);
  } catch {
    return false; // a malformed address is skipped, never allowed to stop the run
  }
};
const LATE = 6 * 3600_000; // reminders more than 6 h late are dropped (for example after the free project was paused)

let vapidReady = false;
function setUpVapid(): boolean {
  if (vapidReady) return true;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  try {
    if (id !== null) return UUID.test(id) ? await act(id, url.searchParams.get("act") ?? "") : json({ error: "not found" }, 404);
    if (!CRON_SECRET || !timingSafeEqual(req.headers.get("x-cron-secret") ?? "", CRON_SECRET)) return json({ error: "forbidden" }, 403);
    if (!setUpVapid()) return json({ error: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set (docs/SUPABASE.md)." }, 500);
    return await send();
  } catch (e) {
    console.error(e);
    return json({ error: "push failed" }, 500);
  }
});

type Due = { id: string; user_id: string; key: string; title: string; body: string; url: string; source: string };
type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

async function send() {
  const now = Date.now();
  // Old unsent rows are purged rather than selected, so a pile of them cannot crowd out today's reminders.
  await sb.from("notifications").delete().is("sent_at", null).lt("fire_at", new Date(now - LATE).toISOString());
  let sent = 0;
  // Batches of 100, at most 10 per account each (claim_due_notifications in schema.sql), so one account cannot
  // hold up everyone else. Up to 5 batches a minute.
  for (let round = 0; round < 5; round++) {
    const { data: due, error } = await sb.rpc("claim_due_notifications", { batch: 100, per_user: 10 });
    if (error) throw error;
    if (!due?.length) break;
    sent += await deliver(due as Due[]);
    if (due.length < 100) break;
  }
  return json({ sent });
}

async function deliver(due: Due[]): Promise<number> {
  // At most 100 accounts x 10 devices, inside the API's 1000-row page.
  const { data: subs, error } = await sb.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", [...new Set(due.map((n) => n.user_id))]);
  if (error) throw error;

  const jobs = due.flatMap((n) => {
    const payload = JSON.stringify({
      id: n.id,
      key: n.key,
      title: n.title,
      body: n.body,
      url: n.url,
      actions: actionsFor(n.key, n.source),
      actUrl: `${SUPABASE_URL}/functions/v1/push?id=${n.id}`,
    });
    return ((subs ?? []) as Sub[])
      .filter((s) => s.user_id === n.user_id && pushable(s.endpoint))
      .map(async (s) => {
        try {
          // A 10 s limit, and all sends in parallel, so one slow endpoint cannot stall everyone's reminders.
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, timeout: 10_000 });
          return true;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", s.id); // device unsubscribed
          else console.error("push failed", code, e);
          return false;
        }
      });
  });
  return (await Promise.allSettled(jobs)).filter((r) => r.status === "fulfilled" && r.value).length;
}

async function act(id: string, action: string) {
  const { data: n, error } = await sb.from("notifications").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!n?.sent_at || Date.now() - new Date(n.sent_at).getTime() > 7 * 86400_000) return json({ error: "not found" }, 404);
  if (!actionsFor(n.key, n.source).some((a) => a.action === action)) return json({ error: "unknown action" }, 400);

  const minutes = snoozeMinutes(action);
  if (minutes !== null) {
    const at = new Date(Date.now() + minutes * 60_000).toISOString();
    // One snooze per button per notification: repeating the request does not stack reminders.
    const { error: snoozeError } = await sb.from("notifications").upsert(
      { user_id: n.user_id, key: `snooze:${n.id}:${action}`, fire_at: at, title: n.title, body: n.body, url: n.url, source: "snooze" },
      { onConflict: "user_id,key", ignoreDuplicates: true },
    );
    if (snoozeError) throw snoozeError;
    return json({ ok: true });
  }

  // "Mark done" on a list item: only if the account is still in the item's group; ticked off as them.
  const itemId = listItemId(n.key);
  const { data: item } = await sb.from("list_items").select("id, group_id, done").eq("id", itemId).maybeSingle();
  if (!item) return json({ error: "not found" }, 404);
  const { data: member } = await sb.from("group_members").select("id").eq("group_id", item.group_id).eq("user_id", n.user_id).maybeSingle();
  if (!member) return json({ error: "not found" }, 404);
  if (!item.done) {
    const { error: doneError } = await sb.from("list_items")
      .update({ done: true, done_by: member.id, done_at: new Date().toISOString() }).eq("id", item.id).eq("done", false);
    if (doneError) throw doneError;
  }
  return json({ ok: true });
}

function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
