// Run: node --test supabase/functions/feed/items.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { feedItems, type FeedEvent } from "./items.ts";

const ME = "user-me";
const ev = (over: Partial<FeedEvent>): FeedEvent => ({
  id: "e",
  group_id: "g1",
  created_by: "someone",
  title: "Dinner",
  notes: "",
  location: "",
  all_day: false,
  start_at: "2026-12-20T13:30:00.000Z",
  end_at: "2026-12-20T15:00:00.000Z",
  repeat: "none",
  repeat_until: null,
  skip_dates: [],
  attendees: [],
  reminders: [30],
  updated_at: "2026-12-15T10:00:00.000000+00:00",
  ...over,
});

test("feed has the group events I take part in, my own events and my groups' milestones", () => {
  const items = feedItems(
    ME,
    [{ id: "m1", group_id: "g1" }, { id: "m2", group_id: "g2" }],
    [{ id: "g1", name: "Flat 4B", emoji: "🏠" }, { id: "g2", name: "Us", emoji: "" }],
    [
      ev({ id: "everyone" }),
      ev({ id: "with-me", attendees: ["m1", "x"] }),
      ev({ id: "without-me", attendees: ["x"] }),
      ev({ id: "other-group", group_id: "g9" }),
      ev({ id: "my-own", group_id: null, created_by: ME, notes: "Bring card", location: "Clinic", repeat: "weekly", skip_dates: ["2026-12-27"] }),
      ev({ id: "someone-elses-own", group_id: null, created_by: "someone" }),
    ],
    [
      { id: "b1", group_id: "g2", title: "Our anniversary", date: "2019-02-14", remind_days: [0, 7], updated_at: "x" },
      { id: "b2", group_id: "g9", title: "Not mine", date: "2000-01-01", remind_days: [], updated_at: "x" },
    ],
  );
  assert.deepEqual(items.map((i) => i.uid), [
    "event-everyone@groupy", "event-with-me@groupy", "event-my-own@groupy", "milestone-b1@groupy",
  ]);
  const own = items[2];
  assert.equal(own.description, "Bring card");
  assert.equal(own.location, "Clinic");
  assert.equal(own.repeat, "weekly");
  assert.deepEqual(own.skip_dates, ["2026-12-27"]);
  assert.deepEqual(own.alarms, [30]);
  assert.equal(items[0].description, "🏠 Flat 4B");
  const ms = items[3];
  assert.equal(ms.all_day, true);
  assert.equal(ms.repeat, "yearly");
  assert.equal(ms.start_at, "2019-02-14");
  assert.equal(ms.end_at, "2019-02-14");
  assert.deepEqual(ms.alarms, [0, 10080]);
  assert.equal(ms.description, "Us");
});

test("unknown repeat values are treated as none", () => {
  const [item] = feedItems(ME, [{ id: "m1", group_id: "g1" }], [], [ev({ repeat: "hourly" })], []);
  assert.equal(item.repeat, "none");
});
