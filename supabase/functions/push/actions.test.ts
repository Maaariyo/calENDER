// Run: node --test supabase/functions/push/actions.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsFor, listItemId, snoozeMinutes } from "./actions.ts";

const ITEM = "3f2b8c1e-9a4d-4e2f-8b7a-1c2d3e4f5a6b";

test("buttons depend on the kind of reminder", () => {
  assert.deepEqual(actionsFor("ev:abc:2026-12-20:30", "plan").map((a) => a.action), ["snooze10", "snooze60"]);
  assert.deepEqual(actionsFor(`li:${ITEM}:2026-12-20`, "plan").map((a) => a.action), ["done", "snooze60"]);
  assert.deepEqual(actionsFor("ms:abc:2026-12-20:7", "plan"), []);
  assert.deepEqual(actionsFor("digest:2026-12-20", "plan"), []);
  assert.deepEqual(actionsFor("test:1", "test"), []);
  assert.deepEqual(actionsFor("ev:abc:2026-12-20:30", "snooze"), [], "snoozes are not snoozed again");
});

test("list item ids are read only from well-formed keys", () => {
  assert.equal(listItemId(`li:${ITEM}:2026-12-20`), ITEM);
  assert.equal(listItemId("li:not-a-uuid:2026-12-20"), null);
  assert.equal(listItemId(`ev:${ITEM}:2026-12-20:30`), null);
});

test("snooze lengths", () => {
  assert.equal(snoozeMinutes("snooze10"), 10);
  assert.equal(snoozeMinutes("snooze60"), 60);
  assert.equal(snoozeMinutes("done"), null);
});
