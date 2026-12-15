"use client";

import { initials } from "@/lib/people";
import type { Member } from "@/lib/types";
import { cx } from "./ui";

/** A member's coloured initials. Managed members (no account) get a dashed ring. */
export function Avatar({ member, size = 32, className }: { member: Pick<Member, "display_name" | "color" | "user_id">; size?: number; className?: string }) {
  return (
    <span
      title={member.display_name}
      className={cx("inline-grid shrink-0 place-items-center rounded-full font-extrabold text-black", member.user_id === null && "outline-2 outline-offset-1 outline-dashed", className)}
      style={{ width: size, height: size, background: member.color, fontSize: Math.round(size * 0.38), outlineColor: member.color }}
    >
      {initials(member.display_name)}
    </span>
  );
}

/** Overlapping stack of avatars with "+N" overflow. */
export function AvatarStack({ members, size = 28, max = 6 }: { members: Pick<Member, "id" | "display_name" | "color" | "user_id">[]; size?: number; max?: number }) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <span className="inline-flex items-center" aria-label={members.map((m) => m.display_name).join(", ")}>
      {shown.map((m, i) => (
        <span key={m.id} className="rounded-full ring-2 ring-black" style={{ marginLeft: i === 0 ? 0 : -size / 3 }}>
          <Avatar member={m} size={size} />
        </span>
      ))}
      {extra > 0 && <span className="ml-1 text-xs font-bold text-muted">+{extra}</span>}
    </span>
  );
}
