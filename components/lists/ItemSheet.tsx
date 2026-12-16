"use client";

import { useSeenRow } from "@/components/useSeenRow";
import { useId, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatars";
import { Sheet } from "@/components/Sheet";
import { Button, Chip, Field, Input } from "@/components/ui";
import { addDays, isYmd, relative } from "@/lib/dates";
import { memberById, membersOf, myMember } from "@/lib/people";
import { useData } from "@/lib/store";
import type { List, ListItem } from "@/lib/types";

/** Edit one item: text, quantity (grocery), assignee (the group's members), due date; delete with Undo. */
export function ItemSheet({ item, list, today, onClose }: { item: ListItem; list: List; today: string; onClose: () => void }) {
  const { data, run, toast, now } = useData();
  const formId = useId();
  // The row as it was when the sheet opened: a save is refused if someone changed it since.
  const { seen, markStale } = useSeenRow(item, data.items);
  const [text, setText] = useState(item.text);
  const [qty, setQty] = useState(item.qty);
  const [assignee, setAssignee] = useState<string | null>(item.assignee);
  const [due, setDue] = useState(item.due_date ?? "");
  const [busy, setBusy] = useState(false);

  const grocery = list.kind === "grocery";
  const members = membersOf(data, list.group_id);
  const me = myMember(data, list.group_id);
  const trimmed = text.trim();
  const dueOk = due === "" || isYmd(due);
  const canSave = trimmed.length > 0 && dueOk && !busy;
  const doneBy = memberById(data, seen.done_by);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    const patch: Partial<ListItem> = {};
    if (trimmed !== seen.text) patch.text = trimmed;
    const q = grocery ? qty.trim() : seen.qty;
    if (q !== seen.qty) patch.qty = q;
    if (assignee !== seen.assignee) patch.assignee = assignee;
    const dueDate = due === "" ? null : due;
    if (dueDate !== seen.due_date) patch.due_date = dueDate;
    if (Object.keys(patch).length === 0) return onClose();
    setBusy(true);
    const ok = await run((r) => r.update("list_items", seen, patch), "Saved");
      if (!ok) markStale();
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    setBusy(true);
    const ok = await run((r) => r.remove("list_items", seen.id));
    setBusy(false);
    if (!ok) return;
    onClose();
    const { created_at: _c, updated_at: _u, ...row } = seen;
    toast(`Deleted "${seen.text}"`, "info", { label: "Undo", run: () => void run((r) => r.insert("list_items", row), "Item restored") });
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit item"
      footer={
        <Button type="submit" form={formId} disabled={!canSave} className="w-full">
          Save
        </Button>
      }
    >
      <form id={formId} onSubmit={save} className="space-y-4 px-5 pt-1 pb-5">
        <Field label="Item">
          <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} required autoComplete="off" />
        </Field>
        {grocery && (
          <Field label="Quantity" hint="Optional, like 2 kg or 6">
            <Input value={qty} onChange={(e) => setQty(e.target.value)} maxLength={40} autoComplete="off" />
          </Field>
        )}
        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Assigned to</legend>
          <div className="flex flex-wrap gap-2">
            <Chip active={assignee === null} onClick={() => setAssignee(null)} className="min-h-11">
              Nobody
            </Chip>
            {members.map((m) => (
              <Chip key={m.id} active={assignee === m.id} color={m.color} onClick={() => setAssignee(m.id)} className="min-h-11">
                <span aria-hidden>
                  <Avatar member={m} size={22} />
                </span>
                {m.display_name}
                {m.id === me?.id && <span className="text-xs font-normal text-muted">(you)</span>}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Due date</legend>
          <div className="mb-2 flex flex-wrap gap-2">
            <Chip active={due === ""} onClick={() => setDue("")} className="min-h-11">
              No date
            </Chip>
            <Chip active={due === today} onClick={() => setDue(today)} className="min-h-11">
              Today
            </Chip>
            <Chip active={due === addDays(today, 1)} onClick={() => setDue(addDays(today, 1))} className="min-h-11">
              Tomorrow
            </Chip>
            <Chip active={due === addDays(today, 7)} onClick={() => setDue(addDays(today, 7))} className="min-h-11">
              In a week
            </Chip>
          </div>
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
          {!dueOk && <p className="mt-1 text-xs text-danger">Pick a valid date.</p>}
        </fieldset>
        {seen.done && (
          <p className="text-sm text-muted">
            Done by {doneBy ? (doneBy.id === me?.id ? "you" : doneBy.display_name) : "someone"}
            {seen.done_at ? ` · ${relative(now, new Date(seen.done_at))}` : ""}
          </p>
        )}
        <div className="border-t border-line pt-4">
          <Button variant="danger" onClick={remove} disabled={busy} className="w-full">
            Delete item
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
