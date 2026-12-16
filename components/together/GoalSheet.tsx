"use client";

import { useSeenRow } from "@/components/useSeenRow";
import { Minus, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { EmojiPicker, GOAL_EMOJIS } from "@/components/lists/EmojiPicker";
import { defaultGroupId, LIMITS, newId } from "@/components/lists/shared";
import { Sheet } from "@/components/Sheet";
import { Button, Chip, Field, IconButton, Input, Select, Toggle } from "@/components/ui";
import { groupById } from "@/lib/people";
import { useData } from "@/lib/store";
import type { Goal, GoalPeriod } from "@/lib/types";

const clampTarget = (n: number) => Math.min(31, Math.max(1, Math.round(n) || 1));

/** New goal or edit one: group, title, emoji, target 1-31, per week or month, active. Delete with confirm. */
export function GoalSheet({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const { data, scope, run } = useData();
  const formId = useId();
  // The row as it was when the sheet opened: a save is refused if someone changed it since.
  const { seen, markStale } = useSeenRow(goal, data.goals);
  const [groupId, setGroupId] = useState(() => goal?.group_id ?? defaultGroupId(data, scope));
  const [title, setTitle] = useState(goal?.title ?? "");
  const [emoji, setEmoji] = useState(goal?.emoji ?? GOAL_EMOJIS[0].e);
  const [target, setTarget] = useState(goal?.target ?? 2);
  const [targetText, setTargetText] = useState(String(goal?.target ?? 2));
  const [period, setPeriod] = useState<GoalPeriod>(goal?.period ?? "month");
  const [active, setActive] = useState(goal?.active ?? true);
  const [busy, setBusy] = useState(false);

  const group = groupById(data, groupId);
  const full = !seen && data.goals.filter((g) => g.group_id === groupId).length >= LIMITS.goalsPerGroup;
  const trimmed = title.trim();
  const canSave = !!group && trimmed.length > 0 && !full && !busy;

  const setTargetValue = (n: number) => {
    const v = clampTarget(n);
    setTarget(v);
    setTargetText(String(v));
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave || !group) return;
    const t = clampTarget(target);
    if (seen) {
      const patch: Partial<Goal> = {};
      if (trimmed !== seen.title) patch.title = trimmed;
      if (emoji !== seen.emoji) patch.emoji = emoji;
      if (t !== seen.target) patch.target = t;
      if (period !== seen.period) patch.period = period;
      if (active !== seen.active) patch.active = active;
      if (Object.keys(patch).length === 0) return onClose();
      setBusy(true);
      const ok = await run((r) => r.update("goals", seen, patch), "Goal saved");
      if (!ok) markStale();
      setBusy(false);
      if (ok) onClose();
      return;
    }
    setBusy(true);
    const ok = await run((r) => r.insert("goals", { id: newId(), group_id: group.id, title: trimmed, emoji, target: t, period, active }), "Goal added");
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!seen) return;
    const linked = data.events.filter((ev) => ev.goal_id === seen.id);
    if (!confirm(`Delete the goal "${seen.title}"?${linked.length ? " Plans linked to it stay on the calendar." : ""}`)) return;
    setBusy(true);
    const ok = await run(async (r) => {
      // The hosted database unlinks plans itself (on delete set null); the demo repo is told plan by plan.
      if (r.mode !== "supabase") for (const ev of linked) await r.update("events", ev, { goal_id: null });
      await r.remove("goals", seen.id);
    }, "Goal deleted");
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={seen ? "Edit goal" : "New goal"}
      footer={
        <Button type="submit" form={formId} disabled={!canSave} className="w-full">
          {seen ? "Save" : "Add goal"}
        </Button>
      }
    >
      <form id={formId} onSubmit={save} className="space-y-4 px-5 pt-1 pb-5">
        {seen ? (
          <p className="text-sm text-muted">{group ? `${group.emoji ? `${group.emoji} ` : ""}${group.name}` : "Group"}</p>
        ) : (
          <Field label="Group" hint={full ? <span className="text-danger">This group has {LIMITS.goalsPerGroup} goals, the most allowed.</span> : undefined}>
            <Select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              {data.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.emoji ? `${g.emoji} ` : ""}
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Goal">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} required placeholder="Date night, Game night" autoComplete="off" />
        </Field>
        <EmojiPicker label="Emoji" value={emoji} onChange={setEmoji} options={GOAL_EMOJIS} />
        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">How often</legend>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-line bg-raised p-0.5">
              <IconButton label="One fewer" onClick={() => setTargetValue(target - 1)} disabled={target <= 1}>
                <Minus size={18} />
              </IconButton>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                value={targetText}
                aria-label="Times per period"
                onChange={(e) => {
                  setTargetText(e.target.value);
                  const n = Number(e.target.value);
                  if (e.target.value !== "" && Number.isFinite(n)) setTarget(clampTarget(n));
                }}
                onBlur={() => setTargetValue(Number(targetText))}
                className="h-11 w-12 bg-transparent text-center text-lg font-bold text-ink outline-none [appearance:textfield] focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-inner-spin-button]:appearance-none"
              />
              <IconButton label="One more" onClick={() => setTargetValue(target + 1)} disabled={target >= 31}>
                <Plus size={18} />
              </IconButton>
            </div>
            <span className="text-sm text-muted">{target === 1 ? "time" : "times"} a</span>
            <Chip active={period === "week"} onClick={() => setPeriod("week")} className="min-h-11">
              week
            </Chip>
            <Chip active={period === "month"} onClick={() => setPeriod("month")} className="min-h-11">
              month
            </Chip>
          </div>
          <p className="mt-1 text-xs text-muted">Plans linked to this goal count toward it.</p>
        </fieldset>
        <Toggle checked={active} onChange={setActive} label="Active" hint="Turn off to pause this goal without deleting it." />
        {seen && (
          <div className="border-t border-line pt-4">
            <Button variant="danger" onClick={remove} disabled={busy} className="w-full">
              Delete goal
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
