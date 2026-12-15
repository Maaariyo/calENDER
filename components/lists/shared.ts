// Small helpers shared by the Lists and Together screens.
import type { Repo } from "@/lib/repo";
import { DEFAULT_SETTINGS, type Data, type Group, type ListKind, type Settings, type TableName } from "@/lib/types";

export const LIST_KINDS: readonly { value: ListKind; label: string }[] = [
  { value: "todo", label: "To-do" },
  { value: "grocery", label: "Grocery" },
  { value: "other", label: "Other" },
];

export function kindLabel(kind: ListKind): string {
  return LIST_KINDS.find((k) => k.value === kind)?.label ?? "Other";
}

export const DEFAULT_LIST_EMOJI: Record<ListKind, string> = { todo: "📝", grocery: "🛒", other: "📌" };

/** Database limits (supabase/schema.sql), checked in the UI too so people see why before saving. */
export const LIMITS = { listsPerGroup: 50, itemsPerList: 500, goalsPerGroup: 20, milestonesPerGroup: 100 } as const;

/** A new row id. crypto.randomUUID needs a secure context; fall back to a v4 UUID from getRandomValues. */
export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Deletes several rows. Hosted mode sends each delete as its own request, so they go in small parallel batches;
 * the demo repo keeps a single copy on this device, so its deletes run one after another.
 */
export async function removeRows(r: Repo, table: TableName, ids: string[]): Promise<void> {
  if (r.mode === "supabase") {
    for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map((id) => r.remove(table, id)));
    return;
  }
  for (const id of ids) await r.remove(table, id);
}

/** The groups the screen shows for the current scope, in the user's group order. */
export function groupsInScope(data: Pick<Data, "groups">, scope: string): Group[] {
  return scope === "all" ? data.groups : data.groups.filter((g) => g.id === scope);
}

/** Group to preselect in a "new" sheet: the scope group, else the first group. */
export function defaultGroupId(data: Pick<Data, "groups">, scope: string): string {
  return scope !== "all" && data.groups.some((g) => g.id === scope) ? scope : (data.groups[0]?.id ?? "");
}

/** Profile settings with defaults filled in (older rows may miss newer keys). */
export function settingsOf(data: Pick<Data, "me">): Settings {
  return { ...DEFAULT_SETTINGS, ...(data.me.profile.settings ?? {}) };
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
