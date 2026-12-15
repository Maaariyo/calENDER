// End-to-end test of lib/repo/supabase.ts against the real schema: the app's SupabaseRepo talks to a real
// PostgREST (the same server Supabase runs) on the local test database. Only Supabase Auth's endpoints and the
// ics-sync Edge Function are imitated below (a fetch shim), because they are separate services.
// Started by supabase/test/run.sh when a PostgREST binary is available (POSTGREST=/path/to/postgrest).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import { SupabaseRepo } from "../../lib/repo/supabase.ts";
import { ConflictError, OfflineError, RuleError } from "../../lib/repo/types.ts";
import type { Data, GEvent } from "../../lib/types.ts";

const REST = process.env.GROUPY_E2E_REST ?? "http://127.0.0.1:54330";
const SECRET = process.env.GROUPY_E2E_JWT_SECRET ?? "";
if (!SECRET) throw new Error("GROUPY_E2E_JWT_SECRET is not set (run through supabase/test/run.sh)");

// The accounts run.sh created in auth.users.
const USERS: Record<string, { id: string; password: string }> = {
  "riya@example.com": { id: "10000000-0000-4000-8000-000000000001", password: "riya-pass-1" },
  "kabir@example.com": { id: "10000000-0000-4000-8000-000000000002", password: "kabir-pass-2" },
  "asha@example.com": { id: "10000000-0000-4000-8000-000000000003", password: "asha-pass-3" },
};
for (let i = 4; i <= 8; i++) USERS[`friend${i}@example.com`] = { id: `10000000-0000-4000-8000-00000000000${i}`, password: `friend-pass-${i}` };

// ---- localStorage stand-in (the browser's), items as own properties like the real one ----
const storage: Record<string, string> = {};
Object.defineProperties(storage, {
  getItem: { value: (k: string) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null) },
  setItem: { value: (k: string, v: string) => void (storage[k] = String(v)) },
  removeItem: { value: (k: string) => void delete storage[k] },
  clear: { value: () => Object.keys(storage).forEach((k) => delete storage[k]) },
  key: { value: (i: number) => Object.keys(storage)[i] ?? null },
  length: { get: () => Object.keys(storage).length },
});
(globalThis as { localStorage?: unknown }).localStorage = storage;

// ---- fetch shim: /rest/v1 -> real PostgREST; /auth/v1 and /functions/v1 imitated ----
let offline = false;
let syncMode: "ok" | "fail" | "missing" = "ok";
const realFetch = globalThis.fetch;
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
function jwt(sub: string, email: string) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ sub, email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600 }));
  return `${head}.${body}.${b64url(createHmac("sha256", SECRET).update(`${head}.${body}`).digest())}`;
}
const reply = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  if (offline) throw new TypeError("fetch failed");
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.pathname.startsWith("/rest/v1/")) {
    const target = REST + url.pathname.slice("/rest/v1".length) + url.search;
    const headers = new Headers(req.headers);
    headers.delete("host");
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer();
    return realFetch(target, { method: req.method, headers, body });
  }
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
    const { email, password } = (await req.json()) as { email: string; password: string };
    const u = USERS[email];
    if (!u || u.password !== password) {
      return reply(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
    }
    const now = Math.floor(Date.now() / 1000);
    return reply(200, {
      access_token: jwt(u.id, email), token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: `refresh-${u.id}`,
      user: { id: u.id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    });
  }
  if (url.pathname === "/auth/v1/signup") {
    const { email } = (await req.json()) as { email: string };
    if (email.startsWith("closed")) return reply(422, { code: 422, error_code: "signup_disabled", msg: "Signups not allowed for this instance" });
    return reply(200, { id: "20000000-0000-4000-8000-000000000001", aud: "authenticated", role: "", email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  }
  if (url.pathname === "/auth/v1/logout") return reply(204, null);
  if (url.pathname === "/functions/v1/ics-sync") {
    const body = (await req.json()) as { source_id?: string };
    if (syncMode === "missing") return reply(404, { code: "NOT_FOUND", message: "Requested function was not found" });
    const id = body.source_id ?? "none";
    return syncMode === "ok"
      ? reply(200, { results: [{ id, name: "Work", ok: true, count: 3 }] })
      : reply(200, { results: [{ id, name: "Work", ok: false, error: "Nothing was found at that address (HTTP 404)." }] });
  }
  return reply(404, { message: `not imitated: ${url.pathname}` });
}) as typeof fetch;

// Each person gets their own client (own Auth storage key, as on their own device).
const person = (name: string) => new SupabaseRepo(`http://${name}.supabase.test`, "anon-key-for-tests");
const riya = person("riya");
const kabir = person("kabir");
const asha = person("asha");
const friends = [4, 5, 6, 7, 8].map((i) => ({ repo: person(`friend${i}`), email: `friend${i}@example.com`, password: `friend-pass-${i}` }));

const inOneHour = () => new Date(Date.now() + 3600_000).toISOString();
const iso = (msFromNow: number) => new Date(Date.now() + msFromNow).toISOString();
let groupId = "";
let data: Data;

before(async () => {
  await riya.signIn("riya@example.com", "riya-pass-1");
  await kabir.signIn("kabir@example.com", "kabir-pass-2");
  await asha.signIn("asha@example.com", "asha-pass-3");
  for (const f of friends) await f.repo.signIn(f.email, f.password);
});

after(() => {
  globalThis.fetch = realFetch;
});

test("accounts: friendly errors, signed-in state, profile from sign-up name", async () => {
  await assert.rejects(person("x").signIn("riya@example.com", "wrong"), /Wrong email or password\./);
  await assert.rejects(person("y").signUp("closed@example.com", "secret-123", "Nope"), /New sign-ups are closed\./);
  assert.equal(await person("z").signUp("new@example.com", "secret-123", "New"), "check-email");
  const auth = await riya.getAuth();
  assert.deepEqual(auth, { kind: "signed-in", email: "riya@example.com" });
  data = await riya.load();
  assert.equal(data.me.profile.display_name, "Riya");
  assert.equal(data.me.profile.settings.time_format, "12h");
  await riya.saveProfile({ display_name: "Riya S", emoji: "🌸", settings: { ...data.me.profile.settings, time_format: "24h" } });
  data = await riya.load();
  assert.equal(data.me.profile.display_name, "Riya S");
  assert.equal(data.me.profile.settings.time_format, "24h");
});

test("groups: create, invite, join up to 6, rule errors come back as RuleError", async () => {
  groupId = await riya.createGroup({ name: "Flat 4B", emoji: "🏠", color: "#60a5fa", my_name: "Riya", managed: ["Granny"] });
  data = await riya.load();
  const group = data.groups.find((g) => g.id === groupId)!;
  assert.ok(group, "creator sees the group");
  assert.equal(data.members.filter((m) => m.group_id === groupId).length, 2);

  const info = await kabir.inviteInfo(group.invite_token);
  assert.deepEqual(info, { group_name: "Flat 4B", emoji: "🏠", member_count: 2, can_join: true, already_member: false });
  assert.equal(await kabir.joinGroup(group.invite_token, "Kabir"), groupId);
  assert.equal(await asha.joinGroup(group.invite_token, "riya"), groupId); // name taken: made unique
  for (const f of friends.slice(0, 2)) await f.repo.joinGroup(group.invite_token, "Friend");
  const full = await friends[2].repo.inviteInfo(group.invite_token);
  assert.equal(full?.can_join, false);
  await assert.rejects(friends[2].repo.joinGroup(group.invite_token, "Late"), (e: unknown) => e instanceof RuleError && /full \(6 of 6\)/.test(e.message));
  assert.equal(await friends[2].repo.inviteInfo("not-a-token"), null);

  data = await riya.load();
  const names = data.members.filter((m) => m.group_id === groupId).map((m) => m.display_name).sort();
  assert.deepEqual(names, ["Friend", "Friend 2", "Granny", "Kabir", "Riya", "riya 2"]); // Asha asked for "riya": made unique
  await assert.rejects(kabir.updateGroup(groupId, { name: "Kabir's flat" }), (e: unknown) => e instanceof RuleError && /owner/.test(e.message));
  await riya.updateGroup(groupId, { name: "Flat 4B (2027)" });
});

test("rows: insert, stale update is a ConflictError, limits are RuleErrors, deletes always win", async () => {
  const id = crypto.randomUUID();
  const event = {
    id, group_id: groupId, created_by: "ignored-by-the-database", title: "House dinner", notes: "", location: "Toit", all_day: false,
    start_at: iso(86400_000), end_at: iso(86400_000 + 7200_000), repeat: "none" as const, repeat_until: null, skip_dates: [],
    attendees: [], kind: "event" as const, goal_id: null, reminders: [30],
  };
  await riya.insert("events", event);
  const seen = (await riya.load()).events.find((e) => e.id === id) as GEvent;
  assert.equal(seen.created_by, USERS["riya@example.com"].id, "created_by set by the database");
  const kabirsCopy = (await kabir.load()).events.find((e) => e.id === id) as GEvent;
  await kabir.update("events", kabirsCopy, { title: "House dinner at 8" });
  await assert.rejects(riya.update("events", seen, { title: "Mine" }), ConflictError);
  const fresh = (await riya.load()).events.find((e) => e.id === id) as GEvent;
  assert.equal(fresh.title, "House dinner at 8");
  await riya.update("events", fresh, { title: "House dinner, 8 pm" });

  await assert.rejects(riya.insert("events", { ...event, id: crypto.randomUUID(), title: "x".repeat(121) }), RuleError);
  await assert.rejects(
    riya.insert("events", { ...event, id: crypto.randomUUID(), group_id: null, attendees: [seen.id] }),
    (e: unknown) => e instanceof RuleError && /Just me/.test(e.message),
  );
  await kabir.remove("events", id);
  await assert.rejects(riya.update("events", fresh, { title: "Too late" }), ConflictError, "updating a deleted row is a conflict");
});

test("members: own settings, stale member edit, owner hand-over, leave and remove", async () => {
  data = await kabir.load();
  const me = data.members.find((m) => m.group_id === groupId && m.user_id === USERS["kabir@example.com"].id)!;
  await kabir.updateMember(me, { share_mode: "busy" });
  await assert.rejects(kabir.updateMember(me, { display_name: "K" }), ConflictError, "the copy is stale after the first change");
  const fresh = (await kabir.load()).members.find((m) => m.id === me.id)!;
  assert.equal(fresh.share_mode, "busy");
  const taken = (await kabir.load()).members.find((m) => m.group_id === groupId && m.display_name === "Riya")!;
  await assert.rejects(kabir.updateMember(fresh, { color: taken.color }), (e: unknown) => e instanceof RuleError && /colour/.test(e.message));
  await kabir.updateMember(fresh, { share_mode: "details" });

  await friends[1].repo.leaveGroup(groupId);
  data = await riya.load();
  const friend = data.members.find((m) => m.group_id === groupId && m.display_name === "Friend")!;
  await riya.removeMember(friend.id);
  data = await riya.load();
  assert.equal(data.members.filter((m) => m.group_id === groupId).length, 4);
});

test("busy times: other members' blocks by share mode, unrolled with repeats", async () => {
  // Kabir: weekly gym, shares details. Asha: a dentist visit, shares busy only.
  const gym = {
    id: crypto.randomUUID(), group_id: null, created_by: "", title: "Gym", notes: "", location: "", all_day: false,
    start_at: iso(-14 * 86400_000), end_at: iso(-14 * 86400_000 + 3600_000), repeat: "weekly" as const, repeat_until: null,
    skip_dates: [], attendees: [], kind: "event" as const, goal_id: null, reminders: [],
  };
  await kabir.insert("events", gym);
  await asha.insert("events", { ...gym, id: crypto.randomUUID(), title: "Dentist", repeat: "none", start_at: iso(2 * 86400_000), end_at: iso(2 * 86400_000 + 3600_000) });
  const ashaMember = (await asha.load()).members.find((m) => m.group_id === groupId && m.user_id === USERS["asha@example.com"].id)!;
  await asha.updateMember(ashaMember, { share_mode: "busy" });

  const from = new Date();
  const to = new Date(Date.now() + 21 * 86400_000);
  const blocks = await riya.loadBusy([groupId], from.toISOString(), to.toISOString());
  const gyms = blocks.filter((b) => b.title === "Gym");
  assert.ok(gyms.length >= 3 && gyms.length <= 4, `weekly gym unrolled over 3 weeks (got ${gyms.length})`);
  assert.equal(blocks.filter((b) => b.source === "personal" && b.title === null).length, 1, "busy only: no title");
  assert.ok(blocks.every((b) => b.group_id === groupId));
  assert.ok(blocks.every((b) => new Date(b.end_at) > from && new Date(b.start_at) < to));
  const mine = await kabir.loadBusy([groupId], from.toISOString(), to.toISOString());
  assert.equal(mine.filter((b) => b.title === "Gym").length, 0, "never my own blocks");
  assert.deepEqual(await riya.loadBusy([], from.toISOString(), to.toISOString()), []);
});

test("connected calendars: .ics import, add by link (errors leave nothing behind), sync errors", async () => {
  const d = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10).replaceAll("-", "");
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:a@test", `DTSTART:${d(1)}T090000Z`, `DTEND:${d(1)}T100000Z`, "SUMMARY:Standup", "END:VEVENT",
    "BEGIN:VEVENT", "UID:b@test", `DTSTART;VALUE=DATE:${d(3)}`, `DTEND;VALUE=DATE:${d(4)}`, "SUMMARY:Holiday", "END:VEVENT",
    "END:VCALENDAR", "",
  ].join("\r\n");
  assert.equal(await riya.importIcsFile("Work", ics, "#22d3ee"), 2);
  data = await riya.load();
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0].kind, "file");
  assert.equal(data.external.length, 2);
  await assert.rejects(riya.importIcsFile("Empty", "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", "#22d3ee"), RuleError);

  syncMode = "fail";
  await assert.rejects(riya.addCalendarUrl("Work", "webcal://calendar.example.com/secret.ics", "#a78bfa"), /HTTP 404/);
  assert.equal((await riya.load()).sources.length, 1, "a failed first sync leaves no calendar behind");
  syncMode = "missing";
  await assert.rejects(riya.addCalendarUrl("Work", "https://calendar.example.com/secret.ics", "#a78bfa"), /ics-sync function is missing/);
  await assert.rejects(riya.addCalendarUrl("Work", "http://calendar.example.com/a.ics", "#a78bfa"), /https/);
  syncMode = "ok";
  await riya.addCalendarUrl("Uni", "webcal://calendar.example.com/uni.ics", "#a78bfa");
  data = await riya.load();
  const uni = data.sources.find((s) => s.kind === "url")!;
  assert.equal(uni.url, "https://calendar.example.com/uni.ics");
  await riya.syncCalendars(uni.id);
  syncMode = "fail";
  await assert.rejects(riya.syncCalendars(), /Couldn't refresh Work: Nothing was found/);
  syncMode = "ok";
  await riya.update("calendar_sources", uni, { enabled: false });
  await riya.remove("calendar_sources", uni.id);
});

test("reminders, devices, calendar feed, export", async () => {
  await assert.rejects(riya.sendTestReminder(), /Turn on reminders for this device first/);
  await assert.rejects(
    riya.savePushSubscription({ endpoint: "https://evil.example.com/push", keys: { p256dh: "k", auth: "a" } }),
    (e: unknown) => e instanceof RuleError && /isn't supported/.test(e.message),
  );
  await riya.savePushSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/device-1", keys: { p256dh: "key", auth: "auth" } });
  await riya.sendTestReminder();
  await riya.syncNotifications([
    { key: "ev:1:2026-12-20:30", fire_at: inOneHour(), title: "Dinner", body: "7 pm · Flat 4B", url: "/calendar/?date=2026-12-20" },
    { key: "soon", fire_at: iso(10_000), title: "Too soon", body: "", url: "/" },
    { key: "evil", fire_at: inOneHour(), title: "Link", body: "", url: "//evil.example.com" },
  ]);
  const exported = (await riya.exportAll()) as { reminders: { key: string; url: string; source: string }[]; groups: unknown[] };
  const keys = exported.reminders.map((r) => r.key).sort();
  assert.ok(keys.includes("ev:1:2026-12-20:30") && keys.includes("evil") && !keys.includes("soon"), keys.join(","));
  assert.equal(exported.reminders.find((r) => r.key === "evil")?.url, "/", "never a link to another site");
  assert.ok(exported.reminders.some((r) => r.source === "test"));
  assert.ok(Array.isArray(exported.groups));
  await riya.syncNotifications([]);
  const after = (await riya.exportAll()) as { reminders: { key: string }[] };
  assert.ok(!after.reminders.some((r) => r.key.startsWith("ev:")), "re-planning replaces planned reminders");
  await riya.removePushSubscription("https://fcm.googleapis.com/fcm/send/device-1");

  const feed = await riya.calendarFeed(false);
  assert.match(feed ?? "", /^http:\/\/riya\.supabase\.test\/functions\/v1\/feed\?token=[A-Za-z0-9_-]{43}$/);
  assert.equal(await riya.calendarFeed(false), feed);
  assert.notEqual(await riya.calendarFeed(true), feed);
  await assert.rejects(riya.resetDemo(), RuleError);
});

test("offline: the last copy opens with offlineSince; writes say you're offline", async () => {
  await riya.load();
  offline = true;
  try {
    const copy = await riya.load();
    assert.ok(copy.offlineSince, "offline copy is marked");
    assert.ok(copy.groups.some((g) => g.id === groupId));
    await assert.rejects(riya.insert("lists", { id: crypto.randomUUID(), group_id: groupId, name: "Groceries", emoji: "🛒", kind: "grocery", sort: 0 }), OfflineError);
    await assert.rejects(riya.createGroup({ name: "X", emoji: "", color: "#60a5fa", my_name: "Riya", managed: [] }), OfflineError);
  } finally {
    offline = false;
  }
});

test("leaving and deleting; signing out clears the offline copy", async () => {
  await assert.rejects(kabir.deleteGroup(groupId), (e: unknown) => e instanceof RuleError && /owner/.test(e.message));
  await assert.rejects(riya.leaveGroup(groupId), (e: unknown) => e instanceof RuleError && /owner before you leave/.test(e.message));
  await riya.deleteGroup(groupId);
  assert.equal((await kabir.load()).groups.length, 0);
  assert.ok(Object.keys(storage).some((k) => k.startsWith("groupy.cache.v1:")));
  await riya.signOut();
  await kabir.signOut();
  await asha.signOut();
  for (const f of friends) await f.repo.signOut();
  assert.ok(!Object.keys(storage).some((k) => k.startsWith("groupy.cache")), "no personal data left on the device");
  assert.equal((await riya.getAuth()).kind, "signed-out");
});
