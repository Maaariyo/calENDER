"use client";

import { CalendarPlus, Pause, Pencil, Plus, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { groupsInScope } from "@/components/lists/shared";
import { Button, Card, EmptyState, IconButton, Ring, SectionLabel } from "@/components/ui";
import { addDays, at, dow, ymd } from "@/lib/dates";
import { goalProgress, type GoalProgress } from "@/lib/goals";
import { useData } from "@/lib/store";
import type { Goal, Group } from "@/lib/types";
import { GoalSheet } from "./GoalSheet";

/** The next Friday 19:00-21:00 local that is still ahead (today counts if it is Friday before 7 pm). */
export function nextFridayEvening(now: Date): { start: Date; end: Date } {
  const t = ymd(now);
  let day = addDays(t, (5 - dow(t) + 7) % 7);
  if (at(day, "19:00").getTime() <= now.getTime()) day = addDays(day, 7);
  return { start: at(day, "19:00"), end: at(day, "21:00") };
}

export function GoalsTab() {
  const { data, scope, now, setEditor } = useData();
  const [sheet, setSheet] = useState<{ goal?: Goal } | null>(null);
  const groups = groupsInScope(data, scope);

  const { active, paused } = useMemo(() => {
    const order = new Map(groupsInScope(data, scope).map((g, i) => [g.id, i]));
    const rows = data.goals
      .filter((g) => order.has(g.group_id))
      .sort((a, b) => order.get(a.group_id)! - order.get(b.group_id)! || a.title.localeCompare(b.title))
      .map((g) => goalProgress(g, data, now));
    return { active: rows.filter((p) => p.goal.active), paused: rows.filter((p) => !p.goal.active) };
  }, [data, scope, now]);

  const planOne = (goal: Goal) => {
    const { start, end } = nextFridayEvening(new Date());
    setEditor({
      kind: "event",
      draft: { group_id: goal.group_id, kind: "plan", goal_id: goal.id, title: goal.title, all_day: false, start_at: start.toISOString(), end_at: end.toISOString(), attendees: [] },
    });
  };

  const groupOf = (id: string) => groups.find((g) => g.id === id);
  const card = (p: GoalProgress) => <GoalCard key={p.goal.id} p={p} group={groupOf(p.goal.group_id)} onPlan={() => planOne(p.goal)} onEdit={() => setSheet({ goal: p.goal })} />;

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">Hangout goals</SectionLabel>
        <Button variant="secondary" onClick={() => setSheet({})}>
          <Plus size={18} aria-hidden />
          New goal
        </Button>
      </div>

      {active.length === 0 && paused.length === 0 ? (
        <EmptyState
          icon={<Target />}
          title="No goals yet"
          body="Set a goal like Date night 4 times a month or Game night once a week. Plans linked to it fill the ring."
          action={<Button onClick={() => setSheet({})}>New goal</Button>}
        />
      ) : (
        <>
          {active.length > 0 ? (
            <ul className="grid gap-2 md:grid-cols-2">{active.map(card)}</ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Every goal here is paused.</p>
          )}
          {paused.length > 0 && (
            <>
              <SectionLabel className="mt-6">Paused</SectionLabel>
              <ul className="grid gap-2 md:grid-cols-2">{paused.map(card)}</ul>
            </>
          )}
        </>
      )}

      {sheet && <GoalSheet key={sheet.goal?.id ?? "new"} goal={sheet.goal} onClose={() => setSheet(null)} />}
    </>
  );
}

function GoalCard({ p, group, onPlan, onEdit }: { p: GoalProgress; group?: Group; onPlan: () => void; onEdit: () => void }) {
  const { goal } = p;
  const often = `${goal.target === 1 ? "Once" : `${goal.target} times`} a ${goal.period}`;
  return (
    <li>
      <Card className="flex h-full flex-col gap-3 p-3">
        <div className="flex items-start gap-3">
          <Ring value={goal.active ? p.ratio : 0} size={52} color={group?.color}>
            <span aria-hidden>{goal.emoji || `${p.planned}/${p.target}`}</span>
          </Ring>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-bold">{goal.title}</h3>
            <p className={p.planned >= p.target ? "text-sm font-semibold text-ok" : "text-sm"}>{p.label}</p>
            <p className="mt-0.5 truncate text-xs text-muted">
              {often} · {p.range.label}
              {group ? ` · ${group.emoji ? `${group.emoji} ` : ""}${group.name}` : ""}
            </p>
          </div>
          <IconButton label={`Edit ${goal.title}`} onClick={onEdit} className="-mt-1 -mr-1">
            <Pencil size={18} />
          </IconButton>
        </div>
        {goal.active ? (
          <Button variant="secondary" onClick={onPlan} className="w-full">
            <CalendarPlus size={18} aria-hidden />
            Plan one
          </Button>
        ) : (
          <p className="inline-flex items-center gap-1.5 text-sm text-muted">
            <Pause size={14} aria-hidden />
            Paused. Edit to turn it back on.
          </p>
        )}
      </Card>
    </li>
  );
}
