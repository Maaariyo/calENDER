"use client";

import { Bell, Cake, Heart, Plus, Star } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/Avatars";
import { groupsInScope } from "@/components/lists/shared";
import { Button, cx, EmptyState, SectionLabel } from "@/components/ui";
import { fmtDate, ymd } from "@/lib/dates";
import { countdownLabel, milestoneLabel, nextOccurrence, type NextMilestone } from "@/lib/milestones";
import { memberById } from "@/lib/people";
import { useData } from "@/lib/store";
import type { Group, Milestone, MilestoneKind } from "@/lib/types";
import { MILESTONE_KINDS, MilestoneSheet, remindDayLabel } from "./MilestoneSheet";

const KIND_ICON: Record<MilestoneKind, typeof Cake> = { birthday: Cake, anniversary: Heart, other: Star };

export function MilestonesTab() {
  const { data, scope, now } = useData();
  const [sheet, setSheet] = useState<{ milestone?: Milestone } | null>(null);
  const today = ymd(now);
  const groups = groupsInScope(data, scope);

  const rows = useMemo(() => {
    const inScope = new Set(groupsInScope(data, scope).map((g) => g.id));
    return data.milestones
      .filter((m) => inScope.has(m.group_id))
      .map((m) => {
        const next = nextOccurrence(m, today);
        return { m, next, label: milestoneLabel(m, data, next.years) };
      })
      .sort((a, b) => a.next.daysAway - b.next.daysAway || a.label.localeCompare(b.label));
  }, [data, scope, today]);

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">Coming up</SectionLabel>
        <Button variant="secondary" onClick={() => setSheet({})}>
          <Plus size={18} aria-hidden />
          New milestone
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<Cake />}
          title="No milestones yet"
          body="Add birthdays, anniversaries and other yearly dates. Groupy counts down and reminds everyone."
          action={<Button onClick={() => setSheet({})}>New milestone</Button>}
        />
      ) : (
        <ul className="space-y-2">
          {rows.map(({ m, next, label }) => (
            <MilestoneRow key={m.id} m={m} next={next} label={label} today={today} group={groups.find((g) => g.id === m.group_id)} onEdit={() => setSheet({ milestone: m })} />
          ))}
        </ul>
      )}

      {sheet && <MilestoneSheet key={sheet.milestone?.id ?? "new"} milestone={sheet.milestone} onClose={() => setSheet(null)} />}
    </>
  );
}

function MilestoneRow({ m, next, label, today, group, onEdit }: { m: Milestone; next: NextMilestone; label: string; today: string; group?: Group; onEdit: () => void }) {
  const { data } = useData();
  const Icon = KIND_ICON[m.kind] ?? Star;
  const member = m.kind === "birthday" ? memberById(data, m.member_id) : undefined;
  const soon = next.daysAway <= 7;
  const kindName = MILESTONE_KINDS.find((k) => k.value === m.kind)?.label ?? "Other";
  const reminders = [...m.remind_days].sort((a, b) => a - b).map((d) => remindDayLabel(d).toLowerCase());
  const dateLabel = next.date ? fmtDate(next.date, { year: next.date.slice(0, 4) !== today.slice(0, 4) }) : "";
  return (
    <li>
      <button
        type="button"
        onClick={onEdit}
        className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left transition-colors hover:border-muted/60 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="relative shrink-0">
          {member ? (
            <span aria-hidden>
              <Avatar member={member} size={44} />
            </span>
          ) : (
            <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-raised text-accent">
              <Icon size={20} />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{label}</span>
          <span className="mt-0.5 block truncate text-xs text-muted">
            <span className="sr-only">{kindName}, </span>
            {dateLabel}
            {group ? ` · ${group.emoji ? `${group.emoji} ` : ""}${group.name}` : ""}
          </span>
          {reminders.length > 0 && (
            <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
              <Bell size={12} aria-hidden />
              <span className="sr-only">Reminders: </span>
              {reminders.join(", ")}
            </span>
          )}
        </span>
        <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-xs font-bold", next.daysAway === 0 ? "bg-accent text-on-accent" : soon ? "border border-accent/60 text-accent" : "border border-line text-muted")}>
          {countdownLabel(next.daysAway)}
        </span>
      </button>
    </li>
  );
}
