"use client";

import { useSeenRow } from "@/components/useSeenRow";
import { useId, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatars";
import { defaultGroupId, LIMITS, newId } from "@/components/lists/shared";
import { Sheet } from "@/components/Sheet";
import { Button, Chip, Field, Input, Select, Toggle } from "@/components/ui";
import { isYmd } from "@/lib/dates";
import { groupById, memberById, membersOf } from "@/lib/people";
import { useData } from "@/lib/store";
import type { Milestone, MilestoneKind } from "@/lib/types";

export const MILESTONE_KINDS: readonly { value: MilestoneKind; label: string }[] = [
  { value: "birthday", label: "Birthday" },
  { value: "anniversary", label: "Anniversary" },
  { value: "other", label: "Other" },
];

export const REMIND_DAY_CHOICES = [0, 1, 3, 7, 14, 30] as const;
const MAX_REMINDERS = 4;
/** Stored year when the year isn't known (a leap year, so 29 Feb works). */
const UNKNOWN_YEAR = "2000";

export function remindDayLabel(d: number): string {
  if (d === 0) return "On the day";
  return `${d} day${d === 1 ? "" : "s"} before`;
}

/** What the date field shows for a stored milestone. Unknown year: the date this year (29 Feb: the next leap year). */
function dateForInput(m: Pick<Milestone, "date" | "year_known">, now: Date): string {
  if (m.year_known) return m.date;
  const md = m.date.slice(5);
  let y = now.getFullYear();
  for (let i = 0; i < 8 && !isYmd(`${y}-${md}`); i++) y++;
  return isYmd(`${y}-${md}`) ? `${y}-${md}` : m.date;
}

/** New or edit milestone: group, kind, title, member for birthdays, date, "I know the year", reminders. */
export function MilestoneSheet({ milestone, onClose }: { milestone?: Milestone; onClose: () => void }) {
  const { data, scope, run, now } = useData();
  const formId = useId();
  // The row as it was when the sheet opened: a save is refused if someone changed it since.
  const { seen, markStale } = useSeenRow(milestone, data.milestones);
  const [groupId, setGroupId] = useState(() => milestone?.group_id ?? defaultGroupId(data, scope));
  const [kind, setKind] = useState<MilestoneKind>(milestone?.kind ?? "birthday");
  const [memberId, setMemberId] = useState<string | null>(milestone?.member_id ?? null);
  const [title, setTitle] = useState(milestone?.title ?? "");
  const [date, setDate] = useState(() => (milestone ? dateForInput(milestone, now) : ""));
  const [yearKnown, setYearKnown] = useState(milestone?.year_known ?? true);
  const [remind, setRemind] = useState<number[]>(milestone?.remind_days ?? [0, 7]);
  const [busy, setBusy] = useState(false);

  const group = groupById(data, groupId);
  const members = membersOf(data, groupId);
  const member = kind === "birthday" ? memberById(data, memberId) : undefined;
  const full = !seen && data.milestones.filter((m) => m.group_id === groupId).length >= LIMITS.milestonesPerGroup;
  const autoTitle = member ? `${member.display_name}'s birthday`.slice(0, 80) : "";
  const finalTitle = title.trim() || autoTitle;
  const year = Number(date.slice(0, 4));
  const dateOk = isYmd(date) && (!yearKnown || (year >= 1900 && year <= 2200));
  const canSave = !!group && finalTitle.length > 0 && dateOk && !full && !busy;

  const pickGroup = (id: string) => {
    setGroupId(id);
    // A birthday's person must be in the milestone's group.
    if (memberId && !membersOf(data, id).some((m) => m.id === memberId)) setMemberId(null);
  };

  const toggleRemind = (d: number) =>
    setRemind((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : cur.length >= MAX_REMINDERS ? cur : [...cur, d].sort((a, b) => a - b)));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave || !group) return;
    const row = {
      group_id: group.id,
      member_id: kind === "birthday" ? memberId : null,
      title: finalTitle,
      kind,
      date: yearKnown ? date : `${UNKNOWN_YEAR}-${date.slice(5)}`,
      year_known: yearKnown,
      remind_days: [...remind].sort((a, b) => a - b),
    };
    if (seen) {
      const patch: Partial<Milestone> = {};
      if (row.group_id !== seen.group_id) patch.group_id = row.group_id;
      if (row.member_id !== seen.member_id) patch.member_id = row.member_id;
      if (row.title !== seen.title) patch.title = row.title;
      if (row.kind !== seen.kind) patch.kind = row.kind;
      if (row.date !== seen.date) patch.date = row.date;
      if (row.year_known !== seen.year_known) patch.year_known = row.year_known;
      if (row.remind_days.join(",") !== [...seen.remind_days].sort((a, b) => a - b).join(",")) patch.remind_days = row.remind_days;
      if (Object.keys(patch).length === 0) return onClose();
      setBusy(true);
      const ok = await run((r) => r.update("milestones", seen, patch), "Milestone saved");
      if (!ok) markStale();
      setBusy(false);
      if (ok) onClose();
      return;
    }
    setBusy(true);
    const ok = await run((r) => r.insert("milestones", { id: newId(), ...row }), "Milestone added");
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!seen) return;
    if (!confirm(`Delete "${seen.title}" for everyone in ${group?.name ?? "the group"}?`)) return;
    setBusy(true);
    const ok = await run((r) => r.remove("milestones", seen.id), "Milestone deleted");
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={seen ? "Edit milestone" : "New milestone"}
      footer={
        <Button type="submit" form={formId} disabled={!canSave} className="w-full">
          {seen ? "Save" : "Add milestone"}
        </Button>
      }
    >
      <form id={formId} onSubmit={save} className="space-y-4 px-5 pt-1 pb-5">
        <Field label="Group" hint={full ? <span className="text-danger">This group has {LIMITS.milestonesPerGroup} milestones, the most allowed.</span> : undefined}>
          <Select value={groupId} onChange={(e) => pickGroup(e.target.value)}>
            {data.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.emoji ? `${g.emoji} ` : ""}
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Kind</legend>
          <div className="flex flex-wrap gap-2">
            {MILESTONE_KINDS.map((k) => (
              <Chip key={k.value} active={kind === k.value} onClick={() => setKind(k.value)} className="min-h-11">
                {k.label}
              </Chip>
            ))}
          </div>
        </fieldset>
        {kind === "birthday" && (
          <fieldset>
            <legend className="mb-1.5 block text-sm font-bold">Whose birthday</legend>
            <div className="flex flex-wrap gap-2">
              {members.map((m) => (
                <Chip key={m.id} active={memberId === m.id} color={m.color} onClick={() => setMemberId(m.id)} className="min-h-11">
                  <span aria-hidden>
                    <Avatar member={m} size={22} />
                  </span>
                  {m.display_name}
                </Chip>
              ))}
              <Chip active={memberId === null} onClick={() => setMemberId(null)} className="min-h-11">
                Someone else
              </Chip>
            </div>
          </fieldset>
        )}
        <Field label="Title" hint={member ? "Leave empty to use the name." : undefined}>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            required={!member}
            placeholder={autoTitle || (kind === "anniversary" ? "Our anniversary" : kind === "birthday" ? "Grandma's birthday" : "Moved into the flat")}
            autoComplete="off"
          />
        </Field>
        <Field label="Date" hint={yearKnown ? undefined : "Only the day and month are kept."}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        {date && !dateOk && <p className="-mt-2 text-xs text-danger">Pick a valid date{yearKnown ? " (year 1900 or later)" : ""}.</p>}
        <Toggle
          checked={yearKnown}
          onChange={setYearKnown}
          label="I know the year"
          hint={kind === "birthday" ? "Shows the age they turn." : kind === "anniversary" ? "Shows how many years it's been." : "Counts the years since."}
        />
        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Remind me</legend>
          <div className="flex flex-wrap gap-2">
            {REMIND_DAY_CHOICES.map((d) => {
              const on = remind.includes(d);
              return (
                <Chip key={d} active={on} disabled={!on && remind.length >= MAX_REMINDERS} onClick={() => toggleRemind(d)} className="min-h-11 disabled:opacity-40">
                  {remindDayLabel(d)}
                </Chip>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-muted">Up to {MAX_REMINDERS}, at 9 am. Everyone in the group with reminders on gets them.</p>
        </fieldset>
        {seen && (
          <div className="border-t border-line pt-4">
            <Button variant="danger" onClick={remove} disabled={busy} className="w-full">
              Delete milestone
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
