// Busy time per member for "Find a time". Pure (no React), so it can be checked with node directly.
import { mergeIntervals, toInterval, type Interval } from "../../lib/freetime.ts";
import { attendeesOf, isMine } from "../../lib/people.ts";
import { instances } from "../../lib/recur.ts";
import type { BusyBlock, Data } from "../../lib/types.ts";

export type BusyData = Pick<Data, "me" | "members" | "events" | "sources" | "external">;

/**
 * Busy intervals over [from, to) for the chosen members of one group, merged per member. For each member:
 * 1. their busy blocks in THIS group (what their share mode lets this group see), from useBusy;
 * 2. group events in any of my groups that they take part in. The same person is matched across groups by
 *    user_id; a managed member (no account) only by their member id;
 * 3. for me: my events (group events I take part in and my "Just me" events) and my enabled connected calendars.
 * All-day items block whole local days.
 */
export function busyByMember(data: BusyData, blocks: BusyBlock[], groupId: string, memberIds: string[], from: Date, to: Date): Record<string, Interval[]> {
  const wanted = new Set(memberIds);
  const chosen = data.members.filter((m) => m.group_id === groupId && wanted.has(m.id));
  const chosenIds = new Set(chosen.map((m) => m.id));
  const out: Record<string, Interval[]> = {};
  for (const m of chosen) out[m.id] = [];
  const f = from.getTime();
  const t = to.getTime();
  const push = (memberId: string, iv: Interval | null) => {
    if (iv && iv.end.getTime() > f && iv.start.getTime() < t) out[memberId].push(iv);
  };

  // 1. Busy blocks shared with this group.
  for (const b of blocks) {
    if (b.group_id === groupId && chosenIds.has(b.member_id)) push(b.member_id, toInterval(b));
  }

  const meId = data.me.user_id;
  const me = chosen.find((m) => m.user_id === meId);
  const others = chosen.filter((m) => m !== me);

  // 2. Group events the other chosen members take part in, in any of my groups.
  if (others.length > 0) {
    for (const e of data.events) {
      if (!e.group_id) continue;
      const taking = attendeesOf(data, e);
      const who = others.filter((m) => taking.some((a) => (m.user_id ? a.user_id === m.user_id : a.id === m.id)));
      if (who.length === 0) continue;
      for (const i of instances(e, from, to)) for (const m of who) push(m.id, { start: i.start, end: i.end });
    }
  }

  // 3. Me: my events in every group and "Just me", plus my connected calendars that are on.
  if (me) {
    for (const e of data.events) {
      if (!isMine(data, e)) continue;
      for (const i of instances(e, from, to)) push(me.id, { start: i.start, end: i.end });
    }
    const enabled = new Set(data.sources.filter((s) => s.enabled).map((s) => s.id));
    for (const x of data.external) if (enabled.has(x.source_id)) push(me.id, toInterval(x));
  }

  for (const id of Object.keys(out)) out[id] = mergeIntervals(out[id]);
  return out;
}
