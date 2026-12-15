"use client";

import { useId } from "react";
import { cx } from "@/components/ui";

/** Six dots in a ring (one per person a group can hold), shaded violet to pink to cyan. Decorative. */
export function GroupyMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const dots = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    return { x: 16 + Math.cos(a) * 10, y: 16 + Math.sin(a) * 10, r: i % 2 === 0 ? 3.6 : 3.1 };
  });
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={cx("shrink-0", className)}>
      <defs>
        <linearGradient id={`g-${id}`} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="0.5" stopColor="#f472b6" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={`url(#g-${id})`} />
      ))}
    </svg>
  );
}

/** Mark + "Groupy". */
export function GroupyWordmark({ size = 26, className }: { size?: number; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-extrabold tracking-tight text-ink", className)}>
      <GroupyMark size={size} />
      <span style={{ fontSize: Math.round(size * 0.72) }}>Groupy</span>
    </span>
  );
}
