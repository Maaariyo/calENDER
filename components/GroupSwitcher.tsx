"use client";

import { useStore } from "@/lib/store";
import { Chip } from "./ui";

/** Horizontal chips: "All groups" + one per group. Drives the shared `scope` in the store. */
export function GroupSwitcher({ className }: { className?: string }) {
  const { data, scope, setScope } = useStore();
  if (!data || data.groups.length === 0) return null;
  return (
    <div className={`no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 ${className ?? ""}`} role="group" aria-label="Show groups">
      <Chip active={scope === "all"} onClick={() => setScope("all")}>
        All groups
      </Chip>
      {data.groups.map((g) => (
        <Chip key={g.id} active={scope === g.id} color={g.color} onClick={() => setScope(g.id)}>
          <span aria-hidden>{g.emoji || "👥"}</span>
          {g.name}
        </Chip>
      ))}
    </div>
  );
}
