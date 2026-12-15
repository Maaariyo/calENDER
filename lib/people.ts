// Small pure helpers about groups and members. No React.
import { MEMBER_COLORS, type Data, type GEvent, type Group, type Member } from "./types.ts";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return [...parts[0]].slice(0, 2).join("").toUpperCase();
  return ([...parts[0]][0] + [...parts[parts.length - 1]][0]).toUpperCase();
}

/** First colour not used yet in the group; cycles if all are taken. */
export function pickColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return MEMBER_COLORS.find((c) => !taken.has(c)) ?? MEMBER_COLORS[used.length % MEMBER_COLORS.length];
}

export function membersOf(data: Pick<Data, "members">, groupId: string): Member[] {
  return data.members.filter((m) => m.group_id === groupId).sort((a, b) => a.joined_at.localeCompare(b.joined_at));
}

export function groupById(data: Pick<Data, "groups">, id: string | null | undefined): Group | undefined {
  return id ? data.groups.find((g) => g.id === id) : undefined;
}

export function memberById(data: Pick<Data, "members">, id: string | null | undefined): Member | undefined {
  return id ? data.members.find((m) => m.id === id) : undefined;
}

/** My member row in a group (undefined if I'm not in it). */
export function myMember(data: Pick<Data, "members" | "me">, groupId: string): Member | undefined {
  return data.members.find((m) => m.group_id === groupId && m.user_id === data.me.user_id);
}

export function isOwner(data: Pick<Data, "members" | "me">, groupId: string): boolean {
  return myMember(data, groupId)?.role === "owner";
}

/** Members taking part in an event: everyone in the group when attendees is empty. "Just me" events: []. */
export function attendeesOf(data: Pick<Data, "members">, e: Pick<GEvent, "group_id" | "attendees">): Member[] {
  if (!e.group_id) return [];
  const all = membersOf(data, e.group_id);
  if (e.attendees.length === 0) return all;
  const set = new Set(e.attendees);
  return all.filter((m) => set.has(m.id));
}

/** Whether I take part: my "Just me" events, or group events where I'm an attendee (or attendees is everyone). */
export function isMine(data: Pick<Data, "members" | "me">, e: Pick<GEvent, "group_id" | "attendees" | "created_by">): boolean {
  if (!e.group_id) return e.created_by === data.me.user_id;
  const me = myMember(data, e.group_id);
  if (!me) return false;
  return e.attendees.length === 0 || e.attendees.includes(me.id);
}

/**
 * Colour to draw an event with: the single attendee's colour, else the group's colour.
 * "Just me" events use the accent violet.
 */
export function eventColor(data: Pick<Data, "members" | "groups">, e: Pick<GEvent, "group_id" | "attendees">): string {
  if (!e.group_id) return "#a78bfa";
  if (e.attendees.length === 1) {
    const m = memberById(data, e.attendees[0]);
    if (m) return m.color;
  }
  return groupById(data, e.group_id)?.color ?? "#a78bfa";
}

export function displayName(data: Pick<Data, "me">): string {
  return data.me.profile.display_name || data.me.email?.split("@")[0] || "You";
}

/** Make a display name unique within a group by adding " 2", " 3", ... (case-insensitive). */
export function uniqueName(name: string, taken: string[]): string {
  const base = name.trim().slice(0, 37) || "Friend";
  const set = new Set(taken.map((t) => t.toLowerCase()));
  if (!set.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!set.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  return `${base} ${Date.now() % 1000}`;
}
