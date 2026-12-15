// LocalRepo (demo mode) and its seed. Run: TZ=Asia/Kolkata node --test lib/local-repo.test.ts (part of npm test).
// The repo touches window/localStorage only inside its methods; a Map-backed localStorage and a window are put on
// globalThis before it is imported, as a browser would have them.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addDays, at, diffDays, dow, today } from "./dates.ts";
import { GROUP_COLORS, MEMBER_COLORS, type GEvent, type Member } from "./types.ts";

class MapStorage {
  #m = new Map<string, string>();
  get length(): number {
    return this.#m.size;
  }
  clear(): void {
    this.#m.clear();
  }
  getItem(k: string): string | null {
    return this.#m.has(k) ? this.#m.get(k)! : null;
  }
  key(i: number): string | null {
    return [...this.#m.keys()][i] ?? null;
  }
  removeItem(k: string): void {
    this.#m.delete(k);
  }
  setItem(k: string, v: string): void {
    this.#m.set(k, String(v));
  }
}

const storage = new MapStorage();
const win = Object.assign(new EventTarget(), { localStorage: storage });
const useStorage = (value: unknown) => Object.defineProperty(globalThis, "localStorage", { value, configurable: true, writable: true });
useStorage(storage);
Object.defineProperty(globalThis, "window", { value: win, configurable: true, writable: true });

const { LocalRepo, DEMO_KEY } = await import("./repo/local.ts");
const { buildDemoState, DEMO_SCHEMA, DEMO_TOKENS } = await import("./repo/seed.ts");
const { ConflictError, RuleError } = await import("./repo/types.ts");
type DemoState = ReturnType<typeof buildDemoState>;
type Repo = InstanceType<typeof LocalRepo>;

const T = today();
const stored = (): DemoState => JSON.parse(storage.getItem(DEMO_KEY)!) as DemoState;
const put = (s: DemoState) => storage.setItem(DEMO_KEY, JSON.stringify(s));
const groupId = (s: DemoState, name: string) => s.groups.find((g) => g.name === name)!.id;
const memberOf = (s: DemoState, group: string, name: string): Member =>
  s.members.find((m) => m.group_id === groupId(s, group) && m.display_name === name)!;
const eventNamed = (s: DemoState, title: string): GEvent => s.events.find((e) => e.title === title)!;
const isRule = (pattern: RegExp) => (e: unknown) => e instanceof RuleError && pattern.test((e as Error).message);
const isConflict = (e: unknown) => e instanceof ConflictError;
const localHm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A new event row as the app would send it. */
function newEvent(over: Partial<GEvent>): Omit<GEvent, "created_at" | "updated_at"> {
  return {
    id: crypto.randomUUID(),
    group_id: null,
    created_by: "demo-user",
    title: "Test event",
    notes: "",
    location: "",
    all_day: false,
    start_at: at(addDays(T, 2), "18:00").toISOString(),
    end_at: at(addDays(T, 2), "19:00").toISOString(),
    repeat: "none",
    repeat_until: null,
    skip_dates: [],
    attendees: [],
    kind: "event",
    goal_id: null,
    reminders: [],
    ...over,
  };
}

let repo: Repo;
beforeEach(async () => {
  useStorage(storage);
  storage.clear();
  repo = new LocalRepo();
  await repo.load(); // seeds
});

// ---------------------------------------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------------------------------------

test("seed: deterministic for a day, unique ids, stable group and member ids across days", () => {
  const a = buildDemoState("2026-12-15");
  assert.deepEqual(a, buildDemoState("2026-12-15"));
  const all = [a.groups, a.members, a.events, a.lists, a.items, a.goals, a.milestones, a.sources, a.external, a.busy].flat();
  assert.equal(new Set(all.map((r) => r.id)).size, all.length);
  const b = buildDemoState("2027-03-01");
  assert.deepEqual(b.groups.map((g) => g.id), a.groups.map((g) => g.id));
  assert.deepEqual(b.members.map((m) => m.id), a.members.map((m) => m.id));
  assert.equal(a.schema, DEMO_SCHEMA);
  assert.equal(a.seeded_on, "2026-12-15");
  assert.throws(() => buildDemoState("15/12/2026"));
  // Everything was made before the day it was built for.
  assert.ok(all.every((r) => !("created_at" in r) || (r.created_at as string) < at("2026-12-15", "00:00").toISOString()));
});

test("seed: groups, members, owners, colours, tokens and share modes", () => {
  const s = buildDemoState("2026-12-15");
  assert.deepEqual(s.groups.map((g) => [g.name, g.emoji, g.invite_token]), [
    ["Us", "💜", DEMO_TOKENS.us],
    ["Flat 4B", "🏠", DEMO_TOKENS.flat],
    ["Trek Crew", "🏔️", DEMO_TOKENS.trek],
    ["Book Club", "📚", DEMO_TOKENS.bookClub],
  ]);
  assert.deepEqual([DEMO_TOKENS.us, DEMO_TOKENS.flat, DEMO_TOKENS.trek, DEMO_TOKENS.bookClub], ["demo-us", "demo-flat", "demo-trek", "demo-book-club"]);
  const names = (g: string) => s.members.filter((m) => m.group_id === groupId(s, g)).map((m) => m.display_name);
  assert.deepEqual(names("Us"), ["Riya", "Kabir"]);
  assert.deepEqual(names("Flat 4B"), ["Riya", "Asha", "Meera", "Dev"]);
  assert.deepEqual(names("Trek Crew").sort(), ["Arjun", "Ira", "Neel", "Riya", "Sam", "Zoya"]);
  assert.deepEqual(names("Book Club"), ["Tara", "Vikram", "Nina"]);
  assert.equal(s.groups.find((g) => g.name === "Trek Crew")!.invite_enabled, true);
  assert.ok(!s.members.some((m) => m.group_id === groupId(s, "Book Club") && m.user_id === "demo-user"));
  for (const g of s.groups) {
    const ms = s.members.filter((m) => m.group_id === g.id);
    assert.ok((GROUP_COLORS as readonly string[]).includes(g.color));
    assert.equal(ms.filter((m) => m.role === "owner").length, 1, g.name);
    assert.equal(new Set(ms.map((m) => m.color)).size, ms.length, `${g.name}: colours unique`);
    assert.equal(new Set(ms.map((m) => m.display_name.toLowerCase())).size, ms.length, `${g.name}: names unique`);
    assert.ok(ms.every((m) => (MEMBER_COLORS as readonly string[]).includes(m.color)));
  }
  const mode = (g: string, n: string) => memberOf(s, g, n).share_mode;
  assert.equal(mode("Us", "Kabir"), "busy");
  assert.equal(mode("Flat 4B", "Asha"), "details");
  assert.equal(mode("Flat 4B", "Dev"), "details");
  assert.equal(mode("Flat 4B", "Meera"), "none");
  assert.equal(mode("Trek Crew", "Zoya"), "details");
  assert.equal(mode("Trek Crew", "Neel"), "busy");
});

test("seed: events, lists, goals, milestones and the Work calendar as the spec describes", () => {
  const D = "2026-12-15";
  const s = buildDemoState(D);
  const memberGroup = new Map(s.members.map((m) => [m.id, m.group_id]));

  const dateNight = eventNamed(s, "Date night");
  const dateGoal = s.goals.find((g) => g.id === dateNight.goal_id)!;
  assert.deepEqual([dateNight.repeat, dateNight.kind, dow(localDay(dateNight.start_at))], ["weekly", "plan", 5]);
  assert.deepEqual([dateGoal.title, dateGoal.target, dateGoal.period, dateGoal.group_id], ["Date night", 4, "month", groupId(s, "Us")]);

  const rent = eventNamed(s, "Rent due");
  assert.deepEqual([rent.repeat, rent.all_day, rent.start_at.slice(8), rent.group_id], ["monthly", true, "01", groupId(s, "Flat 4B")]);
  assert.equal(eventNamed(s, "Flat cleaning").repeat, "weekly");
  assert.ok(s.events.some((e) => e.title.startsWith("House dinner") && e.kind === "plan"));

  const trek = s.events.find((e) => e.title.endsWith("trek"))!;
  assert.equal(trek.all_day, true);
  assert.ok(diffDays(trek.start_at, trek.end_at) >= 1, "multi-day");
  assert.ok(diffDays(D, trek.start_at) >= 14 && diffDays(D, trek.start_at) <= 28, "about three weeks out");
  assert.equal(eventNamed(s, "Trek planning call").group_id, groupId(s, "Trek Crew"));
  assert.ok(s.events.some((e) => e.end_at < at(D, "00:00").toISOString() && !e.all_day && e.repeat === "none"), "some past events");

  const gym = s.events.filter((e) => e.title === "Gym");
  assert.equal(gym.length, 3);
  assert.deepEqual(gym.map((e) => dow(localDay(e.start_at))).sort(), [1, 3, 5]);
  assert.ok(gym.every((e) => e.group_id === null && e.repeat === "weekly" && localHm(e.start_at) === "07:00" && localHm(e.end_at) === "08:00"));
  assert.equal(eventNamed(s, "Dentist").group_id, null);

  for (const e of s.events) {
    if (e.group_id === null) {
      assert.deepEqual([e.attendees, e.goal_id], [[], null], e.title);
    } else {
      assert.ok(e.attendees.every((a) => memberGroup.get(a) === e.group_id), `${e.title}: attendees in the group`);
      if (e.goal_id) assert.equal(s.goals.find((g) => g.id === e.goal_id)!.group_id, e.group_id);
    }
  }

  const list = (group: string, name: string) => s.lists.find((l) => l.group_id === groupId(s, group) && l.name === name)!;
  const itemsOf = (id: string) => s.items.filter((i) => i.list_id === id);
  const usGroceries = list("Us", "Groceries");
  assert.equal(usGroceries.kind, "grocery");
  assert.ok(itemsOf(usGroceries.id).some((i) => i.qty !== ""));
  const chores = list("Flat 4B", "Chores");
  assert.equal(chores.kind, "todo");
  assert.ok(itemsOf(chores.id).some((i) => i.assignee && i.due_date));
  assert.ok(itemsOf(chores.id).some((i) => !i.done && i.due_date !== null && i.due_date < D), "one overdue");
  assert.ok(itemsOf(list("Trek Crew", "Packing").id).length > 0);
  for (const i of s.items) {
    assert.equal(i.group_id, s.lists.find((l) => l.id === i.list_id)!.group_id);
    if (i.assignee) assert.equal(memberGroup.get(i.assignee), i.group_id);
    if (i.done) assert.ok(i.done_by && i.done_at);
  }
  assert.ok(s.goals.some((g) => g.title === "Trek" && g.target === 1 && g.period === "month"));

  const asha = s.milestones.find((m) => m.title === "Asha's birthday")!;
  assert.deepEqual([asha.kind, asha.year_known, asha.member_id], ["birthday", true, memberOf(s, "Flat 4B", "Asha").id]);
  assert.equal(asha.date.slice(5), addDays(D, 10).slice(5));
  assert.ok(s.milestones.some((m) => m.kind === "anniversary" && m.group_id === groupId(s, "Us")));
  assert.ok(s.milestones.some((m) => m.title === "Group founded" && m.group_id === groupId(s, "Trek Crew")));

  assert.deepEqual(s.sources.map((c) => [c.name, c.kind, c.url, c.user_id]), [["Work", "file", null, "demo-user"]]);
  assert.ok(s.external.length > 50);
  for (const x of s.external) {
    assert.equal(x.source_id, s.sources[0].id);
    const d = x.all_day ? x.start_at : localDay(x.start_at);
    assert.ok(dow(d) >= 1 && dow(d) <= 5, `${x.title} on a weekday`);
    assert.ok(diffDays(D, d) >= -30 && diffDays(D, d) <= 180);
  }
  assert.ok(s.busy.every((b) => b.user_id !== "demo-user"));
  const kabirOffice = s.busy.filter((b) => b.user_id === "demo-kabir" && b.source === "calendar");
  assert.deepEqual(kabirOffice.map((b) => dow(localDay(b.start_at))).sort(), [1, 2, 3, 4, 5]);
  assert.ok(kabirOffice.every((b) => localHm(b.start_at) === "10:00" && localHm(b.end_at) === "18:00"));
});

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------------------------------------
// Storage, load, auth
// ---------------------------------------------------------------------------------------------------------

test("load: signed in as Riya, only her groups and rows, Book Club kept out", async () => {
  assert.deepEqual(await repo.getAuth(), { kind: "signed-in", email: "riya@example.com" });
  const d = await repo.load();
  const s = stored();
  assert.equal(s.schema, DEMO_SCHEMA);
  assert.equal(s.seeded_on, T);
  assert.deepEqual([d.me.user_id, d.me.email, d.me.profile.display_name], ["demo-user", "riya@example.com", "Riya"]);
  assert.deepEqual(d.groups.map((g) => g.name), ["Us", "Flat 4B", "Trek Crew"]);
  const mine = new Set(d.groups.map((g) => g.id));
  assert.equal(d.members.length, 12);
  for (const rows of [d.members, d.lists, d.items, d.goals, d.milestones]) assert.ok(rows.every((r) => mine.has(r.group_id)));
  assert.ok(d.events.every((e) => (e.group_id === null ? e.created_by === "demo-user" : mine.has(e.group_id))));
  assert.ok(!d.events.some((e) => e.title === "Book Club meet"));
  assert.equal(d.events.filter((e) => e.group_id === null).length, 4);
  assert.deepEqual(d.sources.map((c) => c.name), ["Work"]);
  assert.ok(d.external.length > 0 && d.external.every((x) => x.source_id === d.sources[0].id));
  assert.equal("busy" in d, false);
  assert.equal("schema" in d, false);
});

test("storage: changes persist, unreadable or older data is re-seeded", async () => {
  await repo.saveProfile({ display_name: "  Riya K  ", emoji: "🌼", settings: { ...(await repo.load()).me.profile.settings, time_format: "24h" } });
  const again = await new LocalRepo().load();
  assert.deepEqual([again.me.profile.display_name, again.me.profile.emoji, again.me.profile.settings.time_format], ["Riya K", "🌼", "24h"]);

  storage.setItem(DEMO_KEY, "{not json");
  assert.equal((await new LocalRepo().load()).me.profile.display_name, "Riya");
  assert.equal(stored().schema, DEMO_SCHEMA);

  const old = stored();
  old.me.profile.display_name = "From an old version";
  put({ ...old, schema: DEMO_SCHEMA - 1 });
  assert.equal((await new LocalRepo().load()).me.profile.display_name, "Riya");

  const broken = stored() as unknown as Record<string, unknown>;
  delete broken.events;
  storage.setItem(DEMO_KEY, JSON.stringify(broken));
  assert.ok((await new LocalRepo().load()).events.length > 0);
});

test("storage: runs from memory when localStorage is blocked or refuses writes", async () => {
  try {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError: storage is blocked");
      },
    });
    const r = new LocalRepo();
    const d = await r.load();
    assert.equal(d.groups.length, 3);
    await r.insert("events", newEvent({ title: "Kept in memory" }));
    assert.ok((await r.load()).events.some((e) => e.title === "Kept in memory"));

    useStorage({
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    });
    const r2 = new LocalRepo();
    await r2.insert("events", newEvent({ title: "Also in memory" }));
    assert.ok((await r2.load()).events.some((e) => e.title === "Also in memory"));
  } finally {
    useStorage(storage);
  }
});

test("storage: a full device refuses the change and keeps the stored data", async () => {
  const before = storage.getItem(DEMO_KEY);
  const full = {
    getItem: (k: string) => storage.getItem(k),
    removeItem: (k: string) => storage.removeItem(k),
    setItem: (k: string, v: string) => {
      if (k === DEMO_KEY) throw new Error("QuotaExceededError");
      storage.setItem(k, v);
    },
  };
  try {
    useStorage(full);
    const r = new LocalRepo();
    await assert.rejects(r.insert("events", newEvent({ title: "Too much" })), isRule(/storage is full/));
  } finally {
    useStorage(storage);
  }
  assert.equal(storage.getItem(DEMO_KEY), before);
});

test("accounts: demo stays signed in; account actions say they need the connected version", async () => {
  const unsubscribe = repo.onAuthChange(() => {});
  assert.equal(typeof unsubscribe, "function");
  unsubscribe();
  await assert.rejects(repo.signOut(), RuleError);
  await assert.rejects(repo.signIn("a@b.c", "x"), RuleError);
  await assert.rejects(repo.signUp("a@b.c", "x", "A"), RuleError);
  await assert.rejects(repo.requestPasswordReset("a@b.c"), RuleError);
  await assert.rejects(repo.updatePassword("secret"), RuleError);
});

test("subscribe: other tabs' changes to the demo key call back until unsubscribed", () => {
  let calls = 0;
  const off = repo.subscribe(() => calls++);
  const fire = (key: string | null) => win.dispatchEvent(Object.assign(new Event("storage"), { key }));
  fire(DEMO_KEY);
  fire("groupy.scope");
  fire(null); // storage cleared
  assert.equal(calls, 2);
  off();
  fire(DEMO_KEY);
  assert.equal(calls, 2);
});

// ---------------------------------------------------------------------------------------------------------
// Generic rows: versions, rules, cascades
// ---------------------------------------------------------------------------------------------------------

test("update: stale or deleted rows conflict; versions strictly increase; database fields are ignored", async () => {
  const seen = eventNamed(stored(), "Dentist");
  await repo.update("events", seen, { location: "New clinic" });
  const v1 = eventNamed(stored(), "Dentist");
  assert.equal(v1.location, "New clinic");
  assert.ok(v1.updated_at > seen.updated_at);
  await assert.rejects(repo.update("events", seen, { location: "Stale" }), isConflict);

  await repo.update("events", v1, { notes: "a" });
  const v2 = eventNamed(stored(), "Dentist");
  await repo.update("events", v2, { notes: "b" });
  const v3 = eventNamed(stored(), "Dentist");
  assert.ok(v2.updated_at > v1.updated_at && v3.updated_at > v2.updated_at, "strictly increasing within the same millisecond");

  await repo.update("events", v3, { created_by: "demo-kabir", updated_at: "2000-01-01T00:00:00.000Z", title: "Dentist (check-up)" } as Partial<GEvent>);
  const v4 = stored().events.find((e) => e.id === v3.id)!;
  assert.deepEqual([v4.created_by, v4.title], ["demo-user", "Dentist (check-up)"]);
  assert.ok(v4.updated_at > v3.updated_at);

  // Fields left undefined keep their stored values, as with the server (JSON drops them).
  const night = eventNamed(stored(), "Date night");
  await repo.update("events", night, { goal_id: undefined, notes: "Pick somewhere new." });
  assert.deepEqual([eventNamed(stored(), "Date night").goal_id, eventNamed(stored(), "Date night").notes], [night.goal_id, "Pick somewhere new."]);

  await repo.update("events", v4, {}); // nothing to change: no error
  await repo.remove("events", v4.id);
  await assert.rejects(repo.update("events", v4, { title: "Gone" }), isConflict);
  await repo.remove("events", v4.id); // deletes always win, even twice
});

test("insert: events follow the group rules (attendees, goal, Just me, membership, limits of text)", async () => {
  const s = stored();
  const us = groupId(s, "Us");
  const flat = groupId(s, "Flat 4B");
  const kabir = memberOf(s, "Us", "Kabir").id;
  const asha = memberOf(s, "Flat 4B", "Asha").id;
  const trekGoal = s.goals.find((g) => g.title === "Trek")!.id;
  const dateGoal = s.goals.find((g) => g.title === "Date night")!.id;

  await assert.rejects(repo.insert("events", newEvent({ group_id: us, attendees: [asha] })), isRule(/must be in this group/));
  await assert.rejects(repo.insert("events", newEvent({ attendees: [kabir] })), isRule(/"Just me" events can't include/));
  await assert.rejects(repo.insert("events", newEvent({ goal_id: dateGoal })), isRule(/"Just me" events can't count/));
  await assert.rejects(repo.insert("events", newEvent({ group_id: us, kind: "plan", goal_id: trekGoal })), isRule(/another group/));
  await assert.rejects(repo.insert("events", newEvent({ group_id: groupId(s, "Book Club") })), isRule(/not in this group/));
  await assert.rejects(repo.insert("events", newEvent({ title: "   " })), isRule(/title/));
  await assert.rejects(repo.insert("events", newEvent({ title: "x".repeat(121) })), isRule(/120/));
  await assert.rejects(
    repo.insert("events", newEvent({ start_at: at(T, "10:00").toISOString(), end_at: at(T, "09:00").toISOString() })),
    isRule(/end must be after/),
  );
  await assert.rejects(repo.insert("events", newEvent({ all_day: true, start_at: T, end_at: addDays(T, -1) })), isRule(/last day/));
  await assert.rejects(repo.insert("events", newEvent({ reminders: [0, 5, 10, 15, 30, 60] })), isRule(/up to 5 reminders/));

  const id = crypto.randomUUID();
  await repo.insert("events", newEvent({ id, group_id: us, created_by: "demo-kabir", attendees: [kabir, kabir], kind: "plan", goal_id: dateGoal }));
  const e = stored().events.find((x) => x.id === id)!;
  assert.deepEqual([e.created_by, e.attendees, e.goal_id], ["demo-user", [kabir], dateGoal]);
  assert.equal(e.created_at, e.updated_at);
  await assert.rejects(repo.insert("events", newEvent({ id })), isConflict);

  // Moving it to another group: Kabir isn't in Flat 4B, and the goal belongs to Us.
  await assert.rejects(repo.update("events", e, { group_id: flat }), isRule(/must be in this group/));
  await assert.rejects(repo.update("events", e, { group_id: flat, attendees: [] }), isRule(/another group/));
  await repo.update("events", e, { group_id: flat, attendees: [asha], goal_id: null });
  assert.equal(stored().events.find((x) => x.id === id)!.group_id, flat);
  // Someone else's group event can't become their private one through me.
  const lunch = eventNamed(stored(), "Sunday lunch with Kabir's parents");
  await assert.rejects(repo.update("events", lunch, { group_id: null }), isRule(/Just me/));
});

test("insert: list items stay in their list's group; ticking records who and when", async () => {
  const s = stored();
  const us = groupId(s, "Us");
  const flat = groupId(s, "Flat 4B");
  const chores = s.lists.find((l) => l.name === "Chores")!;
  const myFlat = memberOf(s, "Flat 4B", "Riya").id;
  const base = { id: crypto.randomUUID(), list_id: chores.id, group_id: flat, text: "Water the plants", qty: "", done: false, done_by: null, done_at: null, assignee: null, due_date: null, sort: 9, created_by: "demo-user" };

  await assert.rejects(repo.insert("list_items", { ...base, group_id: us }), isRule(/another group/));
  await assert.rejects(repo.insert("list_items", { ...base, assignee: memberOf(s, "Us", "Kabir").id }), isRule(/assigned to isn't in this group/));
  await assert.rejects(repo.insert("list_items", { ...base, list_id: crypto.randomUUID() }), isRule(/list was deleted/));
  await assert.rejects(repo.insert("list_items", { ...base, due_date: "2026-02-30" }), isRule(/due date/));

  await repo.insert("list_items", { ...base, done: true });
  let it = stored().items.find((i) => i.id === base.id)!;
  assert.equal(it.done_by, myFlat);
  assert.ok(it.done_at && !Number.isNaN(Date.parse(it.done_at)));
  await repo.update("list_items", it, { done: false });
  it = stored().items.find((i) => i.id === base.id)!;
  assert.deepEqual([it.done, it.done_by, it.done_at], [false, null, null]);
  await assert.rejects(repo.update("list_items", it, { group_id: us }), isRule(/can't move to another group/));
});

test("insert: milestones without a year are stored as 2000; goals and lists are checked", async () => {
  const s = stored();
  const us = groupId(s, "Us");
  const id = crypto.randomUUID();
  await repo.insert("milestones", { id, group_id: us, member_id: memberOf(s, "Us", "Kabir").id, title: "Kabir's name day", kind: "other", date: "1990-02-29".replace("1990", "1992"), year_known: false, remind_days: [1] });
  assert.equal(stored().milestones.find((m) => m.id === id)!.date, "2000-02-29");
  await assert.rejects(
    repo.insert("milestones", { id: crypto.randomUUID(), group_id: us, member_id: memberOf(s, "Flat 4B", "Asha").id, title: "x", kind: "birthday", date: "1999-01-01", year_known: true, remind_days: [] }),
    isRule(/isn't in this group/),
  );
  await assert.rejects(repo.insert("goals", { id: crypto.randomUUID(), group_id: us, title: "Walks", emoji: "", target: 40, period: "week", active: true }), isRule(/1 to 31/));
  await assert.rejects(repo.insert("lists", { id: crypto.randomUUID(), group_id: us, name: "", emoji: "", kind: "todo", sort: 0 }), isRule(/name/));
  const list = s.lists.find((l) => l.group_id === us)!;
  await assert.rejects(repo.update("lists", list, { group_id: groupId(s, "Flat 4B") }), isRule(/can't move/));
});

test("limits: 50 lists per group", async () => {
  const us = groupId(stored(), "Us");
  const have = stored().lists.filter((l) => l.group_id === us).length;
  for (let i = have; i < 50; i++) await repo.insert("lists", { id: crypto.randomUUID(), group_id: us, name: `List ${i}`, emoji: "", kind: "other", sort: i });
  await assert.rejects(repo.insert("lists", { id: crypto.randomUUID(), group_id: us, name: "One more", emoji: "", kind: "other", sort: 99 }), isRule(/50 lists/));
});

test("remove: a list takes its items, a goal is unlinked from events, a calendar takes its occurrences", async () => {
  let s = stored();
  const chores = s.lists.find((l) => l.name === "Chores")!;
  const others = s.items.filter((i) => i.list_id !== chores.id).length;
  await repo.remove("lists", chores.id);
  s = stored();
  assert.equal(s.items.filter((i) => i.list_id === chores.id).length, 0);
  assert.equal(s.items.length, others);

  const night = eventNamed(s, "Date night");
  await repo.remove("goals", night.goal_id!);
  s = stored();
  const after = eventNamed(s, "Date night");
  assert.equal(after.goal_id, null);
  assert.ok(after.updated_at > night.updated_at);
  await assert.rejects(repo.update("events", night, { title: "Stale" }), isConflict);

  await repo.remove("calendar_sources", s.sources[0].id);
  assert.deepEqual([stored().sources.length, stored().external.length], [0, 0]);

  await repo.remove("events", crypto.randomUUID()); // missing: fine
  const bookList = s.lists.find((l) => l.group_id === groupId(s, "Book Club"))!;
  await repo.remove("lists", bookList.id); // not mine to see: nothing happens
  assert.ok(stored().lists.some((l) => l.id === bookList.id));
});

// ---------------------------------------------------------------------------------------------------------
// Groups and members
// ---------------------------------------------------------------------------------------------------------

test("members: the 7th person is refused, managed members count, names and colours stay unique", async () => {
  const flat = groupId(stored(), "Flat 4B");
  await assert.rejects(repo.addManagedMember(flat, "  asha "), isRule(/already called asha/));
  await assert.rejects(repo.addManagedMember(flat, ""), isRule(/1 to 40/));
  await repo.addManagedMember(flat, "Grandma");
  await repo.addManagedMember(flat, "Bunty");
  await assert.rejects(repo.addManagedMember(flat, "Extra"), isRule(/full \(6 of 6\)/));
  const ms = stored().members.filter((m) => m.group_id === flat);
  assert.equal(ms.length, 6);
  assert.equal(new Set(ms.map((m) => m.color)).size, 6);
  const grandma = ms.find((m) => m.display_name === "Grandma")!;
  assert.deepEqual([grandma.user_id, grandma.role], [null, "member"]);
  assert.deepEqual(await repo.inviteInfo("demo-flat"), { group_name: "Flat 4B", emoji: "🏠", member_count: 6, can_join: false, already_member: true });
  assert.deepEqual(await repo.inviteInfo("demo-trek"), { group_name: "Trek Crew", emoji: "🏔️", member_count: 6, can_join: false, already_member: true });
});

test("join: Book Club's link works in the demo, gives a unique name and a free colour", async () => {
  assert.deepEqual(await repo.inviteInfo(" demo-book-club "), { group_name: "Book Club", emoji: "📚", member_count: 3, can_join: true, already_member: false });
  const id = await repo.joinGroup("demo-book-club", "");
  const d = await repo.load();
  assert.ok(d.groups.some((g) => g.id === id && g.name === "Book Club"));
  assert.ok(d.events.some((e) => e.title === "Book Club meet"));
  const mine = d.members.find((m) => m.group_id === id && m.user_id === "demo-user")!;
  const others = d.members.filter((m) => m.group_id === id && m.id !== mine.id);
  assert.deepEqual([mine.display_name, mine.role], ["Riya", "member"]);
  assert.ok(!others.some((m) => m.color === mine.color));
  assert.equal(await repo.joinGroup("demo-book-club", "Riya"), id); // already in: same group, no second row
  assert.equal(stored().members.filter((m) => m.group_id === id).length, 4);
  await assert.rejects(repo.addManagedMember(id, "Kid"), isRule(/Only the group's owner/));

  assert.equal(await repo.inviteInfo("no-such-link"), null);
  assert.equal(await repo.inviteInfo("not a token!"), null);
  await assert.rejects(repo.joinGroup("no-such-link", "Riya"), isRule(/doesn't work any more/));
  await assert.rejects(repo.joinGroup("not a token!", "Riya"), isRule(/isn't valid/));
});

test("join: refused when the group is full or the link is off; a taken name gets a number", async () => {
  let s = stored();
  const book = groupId(s, "Book Club");
  // Three more people join Book Club on their own devices.
  const extra = ["Omar", "Lena", "Kiran"].map((name, i) => ({ ...memberOf(s, "Book Club", "Nina"), id: crypto.randomUUID(), user_id: `demo-extra-${i}`, display_name: name, color: MEMBER_COLORS[3 + i] }));
  put({ ...s, members: [...s.members, ...extra] });
  assert.deepEqual(await repo.inviteInfo("demo-book-club"), { group_name: "Book Club", emoji: "📚", member_count: 6, can_join: false, already_member: false });
  await assert.rejects(repo.joinGroup("demo-book-club", "Riya"), isRule(/full \(6 of 6\)/));

  await repo.resetDemo();
  s = stored();
  s.groups.find((g) => g.id === book)!.invite_enabled = false;
  put(s);
  assert.equal((await repo.inviteInfo("demo-book-club"))!.can_join, false);
  await assert.rejects(repo.joinGroup("demo-book-club", "Riya"), isRule(/turned off/));

  await repo.resetDemo();
  s = stored();
  memberOf(s, "Book Club", "Tara").display_name = "Riya";
  put(s);
  await repo.joinGroup("demo-book-club", "riya");
  const names = stored().members.filter((m) => m.group_id === book).map((m) => m.display_name);
  assert.ok(names.includes("riya 2"), names.join(", "));
});

test("owner-only: Riya can't run Trek Crew (Zoya owns it) or change other people's choices", async () => {
  const s = stored();
  const trek = groupId(s, "Trek Crew");
  const neel = memberOf(s, "Trek Crew", "Neel");
  const owner = isRule(/Only the group's owner can do that/);
  await assert.rejects(repo.updateGroup(trek, { name: "Hikers" }), owner);
  await assert.rejects(repo.resetInvite(trek), owner);
  await assert.rejects(repo.setInviteEnabled(trek, false), owner);
  await assert.rejects(repo.addManagedMember(trek, "Kid"), owner);
  await assert.rejects(repo.removeMember(neel.id), owner);
  await assert.rejects(repo.deleteGroup(trek), owner);
  await assert.rejects(repo.updateMember(neel, { share_mode: "details" }), isRule(/Only they can choose/));
  await assert.rejects(repo.updateMember(neel, { display_name: "N" }), isRule(/Only they can change their own name/));
  await assert.rejects(repo.updateMember(neel, { role: "owner" }), owner);
  await assert.rejects(repo.updateGroup(groupId(s, "Book Club"), { name: "x" }), isRule(/not in this group/));
  assert.equal(stored().groups.find((g) => g.id === trek)!.name, "Trek Crew");
});

test("owner: group settings, invite link, my own member row, handing over ownership", async () => {
  let s = stored();
  const us = groupId(s, "Us");
  const flat = groupId(s, "Flat 4B");
  await assert.rejects(repo.updateGroup(us, { name: "  " }), isRule(/name of up to 40/));
  await assert.rejects(repo.updateGroup(us, { color: "#123456" }), isRule(/colours shown/));
  await repo.updateGroup(us, { name: "Us two", emoji: "💕", color: MEMBER_COLORS[4].toUpperCase() });
  s = stored();
  assert.deepEqual([s.groups.find((g) => g.id === us)!.name, s.groups.find((g) => g.id === us)!.emoji, s.groups.find((g) => g.id === us)!.color], ["Us two", "💕", MEMBER_COLORS[4]]);

  await repo.resetInvite(flat);
  const token = stored().groups.find((g) => g.id === flat)!.invite_token;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await repo.inviteInfo("demo-flat"), null, "old link stops working");
  await repo.setInviteEnabled(flat, false);
  assert.equal((await repo.inviteInfo(token))!.can_join, false);

  const me = memberOf(stored(), "Flat 4B", "Riya");
  await assert.rejects(repo.updateMember(me, { color: memberOf(stored(), "Flat 4B", "Asha").color }), isRule(/already has that colour/));
  await assert.rejects(repo.updateMember(me, { display_name: "DEV" }), isRule(/already called DEV/));
  await repo.updateMember(me, { share_mode: "none", display_name: " Riya S ", color: MEMBER_COLORS[7] });
  const me2 = memberOf(stored(), "Flat 4B", "Riya S");
  assert.deepEqual([me2.share_mode, me2.color], ["none", MEMBER_COLORS[7]]);
  await assert.rejects(repo.updateMember(me, { share_mode: "details" }), isConflict);

  await repo.addManagedMember(flat, "Grandma");
  const grandma = memberOf(stored(), "Flat 4B", "Grandma");
  await assert.rejects(repo.updateMember(grandma, { role: "owner" }), isRule(/without an account can't own/));
  await repo.updateMember(grandma, { display_name: "Nani" });
  assert.ok(memberOf(stored(), "Flat 4B", "Nani"));

  // "Us" is called "Us two" now: find people by the group's id.
  const inUs = (st: DemoState, name: string) => st.members.find((m) => m.group_id === us && m.display_name === name)!;
  await repo.updateMember(inUs(stored(), "Kabir"), { role: "owner" });
  s = stored();
  assert.deepEqual([inUs(s, "Kabir").role, inUs(s, "Riya").role], ["owner", "member"]);
  await assert.rejects(repo.updateGroup(us, { name: "Mine again" }), isRule(/Only the group's owner/));
});

test("createGroup: rules, my name from the profile, colours, and at most 20 groups", async () => {
  await assert.rejects(repo.createGroup({ name: "", emoji: "", color: MEMBER_COLORS[0], my_name: "", managed: [] }), isRule(/name of up to 40/));
  await assert.rejects(repo.createGroup({ name: "X", emoji: "", color: "#ffffff", my_name: "", managed: [] }), isRule(/colours shown/));
  await assert.rejects(repo.createGroup({ name: "X", emoji: "", color: MEMBER_COLORS[0], my_name: "", managed: ["a", "b", "c", "d", "e", "f"] }), isRule(/up to 6 people/));
  await assert.rejects(repo.createGroup({ name: "X", emoji: "", color: MEMBER_COLORS[0], my_name: "", managed: ["Mum", "mum"] }), isRule(/both be called mum/));
  await assert.rejects(repo.createGroup({ name: "X", emoji: "", color: MEMBER_COLORS[0], my_name: "Mum", managed: ["Mum"] }), isRule(/both be called/));

  const id = await repo.createGroup({ name: " Family ", emoji: "👪", color: MEMBER_COLORS[3], my_name: "", managed: ["Mum", " ", "Dad"] });
  const s = stored();
  const g = s.groups.find((x) => x.id === id)!;
  assert.deepEqual([g.name, g.created_by, g.invite_enabled], ["Family", "demo-user", true]);
  assert.match(g.invite_token, /^[A-Za-z0-9_-]{43}$/);
  const ms = s.members.filter((m) => m.group_id === id);
  assert.deepEqual(ms.map((m) => [m.display_name, m.role, m.user_id]), [["Riya", "owner", "demo-user"], ["Mum", "member", null], ["Dad", "member", null]]);
  assert.equal(ms[0].color, MEMBER_COLORS[3]);
  assert.equal(new Set(ms.map((m) => m.color)).size, 3);

  for (let i = 4; i < 20; i++) await repo.createGroup({ name: `Group ${i}`, emoji: "", color: MEMBER_COLORS[i % 8], my_name: "Riya", managed: [] });
  assert.equal((await repo.load()).groups.length, 20);
  await assert.rejects(repo.createGroup({ name: "One more", emoji: "", color: MEMBER_COLORS[0], my_name: "", managed: [] }), isRule(/20 groups/));
  await assert.rejects(repo.joinGroup("demo-book-club", "Riya"), isRule(/20 groups/));
});

test("removeMember: dropped from attendees, items unassigned, birthdays unlinked; not myself", async () => {
  let s = stored();
  const dev = memberOf(s, "Flat 4B", "Dev");
  const plumber = eventNamed(s, "Plumber: kitchen sink");
  assert.deepEqual(plumber.attendees, [dev.id]);
  await repo.removeMember(dev.id);
  s = stored();
  assert.ok(!s.members.some((m) => m.id === dev.id));
  const p2 = eventNamed(s, "Plumber: kitchen sink");
  assert.deepEqual(p2.attendees, []);
  assert.ok(p2.updated_at > plumber.updated_at);
  assert.ok(!s.items.some((i) => i.assignee === dev.id || i.done_by === dev.id));
  assert.equal(s.items.find((i) => i.text === "Take out the recycling")!.assignee, null);

  const kabir = memberOf(s, "Us", "Kabir");
  await repo.removeMember(kabir.id);
  assert.equal(stored().milestones.find((m) => m.title === "Kabir's birthday")!.member_id, null);

  await assert.rejects(repo.removeMember(memberOf(s, "Flat 4B", "Riya").id), isRule(/use Leave group/));
  await assert.rejects(repo.removeMember(dev.id), isRule(/no longer in the group/));
});

test("leaveGroup: owner must hand over first; a member leaves cleanly; the last account holder deletes it", async () => {
  let s = stored();
  const flat = groupId(s, "Flat 4B");
  const trek = groupId(s, "Trek Crew");
  const myTrek = memberOf(s, "Trek Crew", "Riya").id;
  await assert.rejects(repo.leaveGroup(flat), isRule(/Make someone else the owner/));
  await assert.rejects(repo.leaveGroup(groupId(s, "Book Club")), isRule(/not in this group/));

  assert.ok(eventNamed(s, "Nandi Hills sunrise ride").attendees.includes(myTrek));
  await repo.leaveGroup(trek);
  s = stored();
  assert.ok(!(await repo.load()).groups.some((g) => g.id === trek));
  assert.ok(s.groups.some((g) => g.id === trek), "the group carries on without me");
  assert.ok(!eventNamed(s, "Nandi Hills sunrise ride").attendees.includes(myTrek));
  assert.equal(s.items.find((i) => i.text === "Book the cab to the bus stand")!.assignee, null);

  const solo = await repo.createGroup({ name: "Kids", emoji: "🧸", color: MEMBER_COLORS[0], my_name: "", managed: ["Aarav"] });
  await repo.insert("events", newEvent({ group_id: solo, title: "School play" }));
  await repo.leaveGroup(solo);
  s = stored();
  assert.ok(!s.groups.some((g) => g.id === solo));
  assert.ok(!s.members.some((m) => m.group_id === solo));
  assert.ok(!s.events.some((e) => e.group_id === solo));
});

test("deleteGroup: removes the group and everything in it", async () => {
  const flat = groupId(stored(), "Flat 4B");
  await repo.deleteGroup(flat);
  const s = stored();
  assert.ok(!s.groups.some((g) => g.id === flat));
  for (const rows of [s.members, s.lists, s.items, s.goals, s.milestones]) assert.ok(!rows.some((r) => r.group_id === flat));
  assert.ok(!s.events.some((e) => e.group_id === flat));
  assert.equal((await repo.load()).groups.length, 2);
});

// ---------------------------------------------------------------------------------------------------------
// Busy times (needs lib/recur.ts instances through busy.ts expandBusy)
// ---------------------------------------------------------------------------------------------------------

test("loadBusy: share modes respected (Busy only has no titles, Hidden shows nothing), never mine", async () => {
  const s = stored();
  const us = groupId(s, "Us");
  const flat = groupId(s, "Flat 4B");
  const trek = groupId(s, "Trek Crew");
  const from = at(T, "00:00");
  const to = at(addDays(T, 7), "00:00");
  const mine = new Set(s.members.filter((m) => m.user_id === "demo-user").map((m) => m.id));
  const nameOf = new Map(s.members.map((m) => [m.id, m.display_name]));

  const usBusy = await repo.loadBusy([us], from.toISOString(), to.toISOString());
  assert.ok(usBusy.length > 0);
  assert.ok(usBusy.every((b) => b.group_id === us && nameOf.get(b.member_id) === "Kabir" && b.title === null));
  const office = usBusy.filter((b) => !b.all_day && localHm(b.start_at) === "10:00" && localHm(b.end_at) === "18:00");
  assert.equal(office.length, 5, "a week has five office days");
  assert.ok(usBusy.every((b, i) => i === 0 || usBusy[i - 1].start_at <= b.start_at || usBusy[i - 1].all_day || b.all_day));

  const flatBusy = await repo.loadBusy([flat], from.toISOString(), to.toISOString());
  const who = new Set(flatBusy.map((b) => nameOf.get(b.member_id)));
  assert.ok(who.has("Asha") && who.has("Dev"));
  assert.ok(!who.has("Meera"), "Meera hides her calendar");
  assert.ok(flatBusy.every((b) => b.title !== null));
  assert.ok(flatBusy.some((b) => b.title!.startsWith("Class:")));
  assert.ok(flatBusy.some((b) => b.title === "Hospital shift" || b.title === "Night shift"));

  const trekBusy = await repo.loadBusy([trek], from.toISOString(), to.toISOString());
  assert.ok(trekBusy.filter((b) => nameOf.get(b.member_id) === "Neel").every((b) => b.title === null));
  assert.ok(trekBusy.filter((b) => nameOf.get(b.member_id) === "Zoya").every((b) => b.title !== null));
  assert.ok(trekBusy.some((b) => nameOf.get(b.member_id) === "Zoya"));

  const both = await repo.loadBusy([us, flat, us], from.toISOString(), to.toISOString());
  assert.equal(both.length, usBusy.length + flatBusy.length);
  for (const b of [...usBusy, ...flatBusy, ...trekBusy]) assert.ok(!mine.has(b.member_id), "never my own blocks");

  assert.deepEqual(await repo.loadBusy([groupId(s, "Book Club")], from.toISOString(), to.toISOString()), [], "not my group");
  assert.deepEqual(await repo.loadBusy([us], to.toISOString(), from.toISOString()), []);
  assert.deepEqual(await repo.loadBusy([us], "nonsense", to.toISOString()), []);
  await assert.rejects(repo.loadBusy([us], from.toISOString(), at(addDays(T, 401), "00:00").toISOString()), isRule(/400 days/));
});

test("loadBusy: follows a member's share mode when it changes", async () => {
  const s = stored();
  const us = groupId(s, "Us");
  const range = [at(T, "00:00").toISOString(), at(addDays(T, 7), "00:00").toISOString()] as const;
  memberOf(s, "Us", "Kabir").share_mode = "details";
  put(s);
  const shown = await repo.loadBusy([us], ...range);
  assert.ok(shown.length > 0 && shown.every((b) => b.title !== null));
  assert.ok(shown.some((b) => b.title === "Office" && b.source === "calendar"));
  assert.ok(shown.some((b) => b.title === "Football" && b.source === "personal"));
  memberOf(s, "Us", "Kabir").share_mode = "none";
  put(s);
  assert.deepEqual(await repo.loadBusy([us], ...range), []);
});

// ---------------------------------------------------------------------------------------------------------
// Connected calendars (importIcsFile needs lib/ics.ts parseIcs), reminders, data
// ---------------------------------------------------------------------------------------------------------

test("importIcsFile: stores a file calendar with its occurrences in the -30..+180 day window", async () => {
  const compact = (d: string) => d.replaceAll("-", "");
  const tomorrow = addDays(T, 1);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Groupy test//EN",
    "BEGIN:VEVENT",
    "UID:standup@test",
    "DTSTAMP:20261201T000000Z",
    `DTSTART:${compact(tomorrow)}T033000Z`,
    `DTEND:${compact(tomorrow)}T040000Z`,
    "RRULE:FREQ=WEEKLY;COUNT=3",
    "SUMMARY:Standup",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:offsite@test",
    "DTSTAMP:20261201T000000Z",
    `DTSTART;VALUE=DATE:${compact(addDays(T, 3))}`,
    `DTEND;VALUE=DATE:${compact(addDays(T, 4))}`,
    "SUMMARY:Offsite",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:old@test",
    "DTSTAMP:20261201T000000Z",
    "DTSTART:20200101T090000Z",
    "DTEND:20200101T100000Z",
    "SUMMARY:Long ago",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  const n = await repo.importIcsFile("  Team  ", ics, MEMBER_COLORS[2]);
  assert.equal(n, 4);
  const d = await repo.load();
  const src = d.sources.find((c) => c.name === "Team")!;
  assert.deepEqual([src.kind, src.url, src.color, src.enabled, src.user_id], ["file", null, MEMBER_COLORS[2], true, "demo-user"]);
  const rows = d.external.filter((x) => x.source_id === src.id);
  assert.equal(rows.length, 4);
  assert.equal(rows.filter((x) => x.title === "Standup").length, 3);
  const offsite = rows.find((x) => x.title === "Offsite")!;
  assert.deepEqual([offsite.all_day, offsite.start_at, offsite.end_at], [true, addDays(T, 3), addDays(T, 3)]);
  assert.ok(!rows.some((x) => x.title === "Long ago"));

  await assert.rejects(repo.importIcsFile("Empty", "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", MEMBER_COLORS[0]), isRule(/No events found/));
  await assert.rejects(repo.importIcsFile("Bad colour", ics, "blue"), isRule(/colours shown/));
  for (let i = 2; i < 10; i++) await repo.importIcsFile(`Cal ${i}`, ics, MEMBER_COLORS[0]);
  assert.equal((await repo.load()).sources.length, 10);
  await assert.rejects(repo.importIcsFile("Eleventh", ics, MEMBER_COLORS[0]), isRule(/10 connected calendars/));
});

test("connected-only features explain themselves; reminder sync is a no-op; feed is null", async () => {
  await assert.rejects(
    repo.addCalendarUrl("Work", "https://calendar.example.com/secret.ics", MEMBER_COLORS[0]),
    isRule(/^Linking a calendar by its address needs the connected version with an account\. In the demo, import an \.ics file instead\.$/),
  );
  await assert.rejects(
    repo.insert("calendar_sources", { id: crypto.randomUUID(), user_id: "demo-user", name: "Linked", kind: "url", url: "https://x.example.com/a.ics", color: MEMBER_COLORS[0], enabled: true, last_synced_at: null, last_error: null }),
    isRule(/connected version/),
  );
  await assert.rejects(repo.sendTestReminder(), isRule(/connected version/));
  assert.equal(await repo.calendarFeed(false), null);
  assert.equal(await repo.calendarFeed(true), null);
  const before = storage.getItem(DEMO_KEY);
  await repo.syncCalendars();
  await repo.syncNotifications([{ key: "k", fire_at: new Date().toISOString(), title: "t", body: "", url: "/" }]);
  await repo.savePushSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "a", auth: "b" } });
  await repo.removePushSubscription("https://fcm.googleapis.com/x");
  assert.equal(storage.getItem(DEMO_KEY), before);
});

test("saveProfile cleans its input; exportAll returns the stored state; resetDemo re-seeds", async () => {
  await repo.saveProfile({
    display_name: "x".repeat(60),
    emoji: "🌸",
    settings: { week_starts: 5, time_format: "13h", default_reminders: [10, 10, -1, 99999, 60], day_start: "25:00", day_end: "21:30", weekly_digest: false } as never,
  });
  const p = (await repo.load()).me.profile;
  assert.equal(p.display_name.length, 40);
  assert.deepEqual(p.settings, { week_starts: 1, time_format: "12h", default_reminders: [10, 60], day_start: "08:00", day_end: "21:30", weekly_digest: false });

  const exported = (await repo.exportAll()) as DemoState & { app: string; mode: string };
  assert.deepEqual([exported.app, exported.mode, exported.schema], ["Groupy", "demo", DEMO_SCHEMA]);
  assert.ok(exported.groups.some((g) => g.name === "Book Club"));
  assert.equal(exported.busy.length, stored().busy.length);

  await repo.deleteGroup(groupId(stored(), "Us"));
  await repo.resetDemo();
  const d = await repo.load();
  assert.deepEqual(d.groups.map((g) => g.name), ["Us", "Flat 4B", "Trek Crew"]);
  assert.equal(d.me.profile.display_name, "Riya");
});
