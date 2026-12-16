// Shared bits for the Groups and Group screens: emoji choices, colour names, share-mode wording, invite links.
import { MAX_MEMBERS, MEMBER_COLORS, type Member, type ShareMode } from "@/lib/types";

/** The 24 emojis offered when making or editing a group. Each has a name for screen readers. */
export const GROUP_EMOJIS: readonly { emoji: string; label: string }[] = [
  { emoji: "👥", label: "People" },
  { emoji: "💜", label: "Purple heart" },
  { emoji: "🏠", label: "House" },
  { emoji: "👪", label: "Family" },
  { emoji: "🏔️", label: "Mountain" },
  { emoji: "🎉", label: "Party" },
  { emoji: "📚", label: "Books" },
  { emoji: "⚽", label: "Football" },
  { emoji: "🎮", label: "Games" },
  { emoji: "🍕", label: "Pizza" },
  { emoji: "☕", label: "Coffee" },
  { emoji: "✈️", label: "Travel" },
  { emoji: "🎵", label: "Music" },
  { emoji: "🌿", label: "Plant" },
  { emoji: "🐶", label: "Dog" },
  { emoji: "💼", label: "Work" },
  { emoji: "🎓", label: "Study" },
  { emoji: "🏃", label: "Running" },
  { emoji: "🍳", label: "Cooking" },
  { emoji: "🎬", label: "Films" },
  { emoji: "🧘", label: "Yoga" },
  { emoji: "🌊", label: "Beach" },
  { emoji: "🎂", label: "Birthday cake" },
  { emoji: "⭐", label: "Star" },
];

/** Names for MEMBER_COLORS (= GROUP_COLORS), in the same order, so a colour is never only a colour. */
const COLOR_NAMES = ["Blue", "Pink", "Green", "Amber", "Violet", "Orange", "Cyan", "Lime"] as const;

export function colorName(color: string): string {
  const i = MEMBER_COLORS.findIndex((c) => c.toLowerCase() === color.toLowerCase());
  return i >= 0 ? COLOR_NAMES[i] : "Custom colour";
}

export const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** How a member's share mode reads in the member list. */
export const SHARE_LABEL: Record<ShareMode, string> = {
  details: "Shares details",
  busy: "Busy only",
  none: "Hidden",
};

export const SHARE_OPTIONS: readonly { id: ShareMode; label: string; hint: string }[] = [
  { id: "details", label: "Details", hint: "Your group sees titles and times from your connected calendars and Just-me events" },
  { id: "busy", label: "Busy only", hint: "Your group sees when you're busy, not what" },
  { id: "none", label: "Hidden", hint: "Your group doesn't see your other calendars" },
];

/** "4 of 6". */
export function countLabel(n: number): string {
  return `${n} of ${MAX_MEMBERS}`;
}

/** Display names are unique within a group, ignoring case and surrounding spaces. */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Whether someone else in the group (other than `exceptId`) already uses this name. */
export function nameTakenIn(members: Pick<Member, "id" | "display_name">[], name: string, exceptId?: string): boolean {
  return members.some((m) => m.id !== exceptId && sameName(m.display_name, name));
}

/** The first name that appears twice in the list (ignoring case), or null. */
export function firstDuplicate(names: string[]): string | null {
  const seen = new Set<string>();
  for (const n of names) {
    const k = n.trim().toLowerCase();
    if (!k) continue;
    if (seen.has(k)) return n.trim();
    seen.add(k);
  }
  return null;
}

/**
 * The invite token from whatever someone pasted: a full invite link (".../groups/?join=TOKEN"), a link with the
 * token anywhere in its query, or the bare token. Null when nothing usable is in it.
 */
export function extractJoinToken(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  const m = /[?&#]join=([^&#\s]+)/i.exec(s);
  if (m) {
    let t = m[1];
    try {
      t = decodeURIComponent(t);
    } catch {
      // Keep the raw text: a malformed escape is still worth asking the server about.
    }
    t = t.trim();
    return /^[A-Za-z0-9_-]{1,64}$/.test(t) ? t : null;
  }
  return /^[A-Za-z0-9_-]{4,64}$/.test(s) ? s : null;
}

/** The link others open to join. "" when there is no public address to build it on (then the token is shared). */
export function inviteLink(base: string, token: string): string {
  const root = base.trim().replace(/\/+$/, "");
  return root ? `${root}/groups/?join=${encodeURIComponent(token)}` : "";
}

/**
 * localStorage key that keeps an invite token while someone signs in or signs up (hosted). Once the signed-in
 * invite sheet has shown, the token has done its job, so these screens clear it.
 */
export const PENDING_JOIN_KEY = "groupy.join";

export function forgetPendingJoin(): void {
  try {
    localStorage.removeItem(PENDING_JOIN_KEY);
    sessionStorage.removeItem(PENDING_JOIN_KEY);
  } catch {
    // Storage blocked (private mode): nothing was kept, so nothing to forget.
  }
}

/** A message from a thrown value, for toasts and inline errors. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
