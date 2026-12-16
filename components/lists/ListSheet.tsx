"use client";

import { useSeenRow } from "@/components/useSeenRow";
import { useId, useState, type FormEvent } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Chip, Field, Input, Select } from "@/components/ui";
import { groupById } from "@/lib/people";
import { useData } from "@/lib/store";
import type { List, ListKind } from "@/lib/types";
import { EmojiPicker, LIST_EMOJIS } from "./EmojiPicker";
import { DEFAULT_LIST_EMOJI, defaultGroupId, kindLabel, LIMITS, LIST_KINDS, newId, plural } from "./shared";

/**
 * New list (group, name, emoji, kind) or the list menu for an existing one (rename, change emoji, delete).
 * Mount it only while open so the form starts fresh each time.
 */
export function ListSheet({ list, onClose, onCreated, onDeleted }: { list?: List; onClose: () => void; onCreated?: (id: string) => void; onDeleted?: () => void }) {
  const { data, scope, run } = useData();
  const formId = useId();
  // The row as it was when the sheet opened: a save is refused if someone changed it since.
  const { seen, markStale } = useSeenRow(list, data.lists);
  const [groupId, setGroupId] = useState(() => list?.group_id ?? defaultGroupId(data, scope));
  const [name, setName] = useState(list?.name ?? "");
  const [kind, setKind] = useState<ListKind>(list?.kind ?? "todo");
  const [emoji, setEmoji] = useState(list?.emoji ?? DEFAULT_LIST_EMOJI.todo);
  const [busy, setBusy] = useState(false);

  const group = groupById(data, groupId);
  const listsInGroup = data.lists.filter((l) => l.group_id === groupId).length;
  const full = !seen && listsInGroup >= LIMITS.listsPerGroup;
  const trimmed = name.trim();
  const canSave = !!group && trimmed.length > 0 && !full && !busy;

  const pickKind = (k: ListKind) => {
    // Keep a chosen emoji; swap only the default one so it matches the new kind.
    if (emoji === DEFAULT_LIST_EMOJI[kind]) setEmoji(DEFAULT_LIST_EMOJI[k]);
    setKind(k);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave || !group) return;
    setBusy(true);
    if (seen) {
      const patch: Partial<List> = {};
      if (trimmed !== seen.name) patch.name = trimmed;
      if (emoji !== seen.emoji) patch.emoji = emoji;
      if (Object.keys(patch).length === 0) return onClose();
      const ok = await run((r) => r.update("lists", seen, patch), "List saved");
      if (!ok) markStale();
      setBusy(false);
      if (ok) onClose();
      return;
    }
    const id = newId();
    const sort = data.lists.filter((l) => l.group_id === group.id).reduce((m, l) => Math.max(m, l.sort), 0) + 1;
    const ok = await run((r) => r.insert("lists", { id, group_id: group.id, name: trimmed, emoji, kind, sort }), "List created");
    setBusy(false);
    if (ok) {
      onClose();
      onCreated?.(id);
    }
  };

  const remove = async () => {
    if (!seen) return;
    const itemIds = data.items.filter((i) => i.list_id === seen.id).map((i) => i.id);
    const where = group ? ` for everyone in ${group.name}` : "";
    const what = itemIds.length ? ` and its ${plural(itemIds.length, "item")}` : "";
    if (!confirm(`Delete "${seen.name}"${what}${where}? This cannot be undone.`)) return;
    setBusy(true);
    const ok = await run(async (r) => {
      // Both repos remove a list's items with it (the database by on delete cascade, the demo repo itself).
      await r.remove("lists", seen.id);
    }, "List deleted");
    setBusy(false);
    if (ok) {
      onClose();
      onDeleted?.();
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={seen ? "Edit list" : "New list"}
      footer={
        <Button type="submit" form={formId} disabled={!canSave} className="w-full">
          {seen ? "Save" : "Create list"}
        </Button>
      }
    >
      <form id={formId} onSubmit={save} className="space-y-4 px-5 pt-1 pb-5">
        {seen ? (
          <p className="text-sm text-muted">
            {group ? `${group.emoji ? `${group.emoji} ` : ""}${group.name}` : "Group"} · {kindLabel(seen.kind)}
          </p>
        ) : (
          <Field label="Group" hint={full ? <span className="text-danger">This group has {LIMITS.listsPerGroup} lists, the most allowed. Delete one first.</span> : undefined}>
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
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder={kind === "grocery" ? "Groceries" : "Chores"} autoComplete="off" />
        </Field>
        {!seen && (
          <fieldset>
            <legend className="mb-1.5 block text-sm font-bold">Kind</legend>
            <div className="flex flex-wrap gap-2">
              {LIST_KINDS.map((k) => (
                <Chip key={k.value} active={kind === k.value} onClick={() => pickKind(k.value)} className="min-h-11">
                  {k.label}
                </Chip>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">{kind === "grocery" ? "Grocery items have a quantity." : kind === "todo" ? "Tick things off; everyone sees who did what." : "Any other list: ideas, packing, gifts."}</p>
          </fieldset>
        )}
        <EmojiPicker label="Emoji" value={emoji} onChange={setEmoji} options={LIST_EMOJIS} />
        {seen && (
          <div className="border-t border-line pt-4">
            <Button variant="danger" onClick={remove} disabled={busy} className="w-full">
              Delete list
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
