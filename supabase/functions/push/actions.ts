// Notification buttons, decided from the reminder's key (lib/reminders.ts planNotifications):
//   ev:<event id>:<date>:<minutes>@<HH:MM> event reminder      -> Snooze 10 min, Snooze 1 h
//   li:<item id>:<due date>          list item due       -> Mark done, Remind me in 1 h
//   ms:..., digest:..., test:...     no buttons
// Only planned reminders get buttons, so a snoozed reminder cannot be snoozed again (no snowballing).
// Pure; unit tested with Node (actions.test.ts).

export interface PushAction {
  action: "snooze10" | "snooze60" | "done";
  title: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function actionsFor(key: string, source: string): PushAction[] {
  if (source !== "plan") return [];
  if (key.startsWith("ev:")) return [{ action: "snooze10", title: "Snooze 10 min" }, { action: "snooze60", title: "Snooze 1 h" }];
  if (listItemId(key)) return [{ action: "done", title: "Mark done" }, { action: "snooze60", title: "Remind me in 1 h" }];
  return [];
}

/** The list item a "li:" reminder is about, or null. */
export function listItemId(key: string): string | null {
  const m = /^li:([^:]+):/.exec(key);
  return m && UUID.test(m[1]) ? m[1] : null;
}

/** Minutes to snooze for an action, or null when it is not a snooze. */
export function snoozeMinutes(action: string): number | null {
  return action === "snooze10" ? 10 : action === "snooze60" ? 60 : null;
}
