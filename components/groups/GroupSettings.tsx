"use client";

import { LoaderCircle } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Card, Field, Input, SectionLabel } from "@/components/ui";
import { useData } from "@/lib/store";
import { GROUP_COLORS, type Group } from "@/lib/types";
import { ColorPicker, EmojiPicker } from "./bits";
import { sameColor } from "./helpers";

/** Owner: the group's name, emoji and colour. Keyed by those values so a saved change resets the form. */
export function GroupSettings({ group }: { group: Group }) {
  const { run } = useData();
  const id = useId();
  const [name, setName] = useState(group.name);
  const [emoji, setEmoji] = useState(group.emoji);
  const [color, setColor] = useState(group.color);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  const patch: { name?: string; emoji?: string; color?: string } = {};
  if (name.trim() !== group.name) patch.name = name.trim();
  if (emoji !== group.emoji) patch.emoji = emoji;
  if (!sameColor(color, group.color)) patch.color = color;
  const changed = Object.keys(patch).length > 0;
  const problem = !name.trim() ? "Give the group a name." : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || !changed || saving) return;
    setSaving(true);
    await run((r) => r.updateGroup(group.id, patch), "Group saved");
    setSaving(false);
  };

  return (
    <section aria-labelledby={`${id}-h`}>
      <SectionLabel>
        <span id={`${id}-h`}>Group settings</span>
      </SectionLabel>
      <Card className="p-4">
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-5">
          <Field label="Group name" hint="Up to 40 characters.">
            <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </Field>
          <EmojiPicker value={emoji} onChange={setEmoji} disabled={saving} />
          <ColorPicker colors={GROUP_COLORS} value={color} onChange={setColor} label="Colour" disabled={saving} />
          {tried && problem && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!changed || saving}>
              {saving && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
              Save changes
            </Button>
            {changed && (
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  setName(group.name);
                  setEmoji(group.emoji);
                  setColor(group.color);
                  setTried(false);
                }}
              >
                Undo changes
              </Button>
            )}
          </div>
        </form>
      </Card>
    </section>
  );
}

/** Owner: delete the group for everyone, confirmed by typing its name. */
export function DeleteGroupSheet({ group, onDelete, onClose }: { group: Group; onDelete: () => Promise<boolean>; onClose: () => void }) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = typed.trim() === group.name.trim();

  const go = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    const ok = await onDelete();
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet
      open
      onClose={busy ? () => undefined : onClose}
      title="Delete group?"
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={`${id}-form`} variant="danger" className="flex-1" disabled={!matches || busy}>
            {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            Delete for everyone
          </Button>
        </div>
      }
    >
      <form id={`${id}-form`} noValidate onSubmit={(e) => void go(e)} className="space-y-4 px-5 pb-5">
        <p className="text-sm leading-relaxed text-muted">
          This deletes <b className="text-ink">{group.name}</b> for everyone in it, with all its events, lists, goals and milestones. It can&apos;t be undone. Everyone&apos;s
          Just-me events and connected calendars are not affected.
        </p>
        <Field label={`Type “${group.name}” to confirm`}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus />
        </Field>
      </form>
    </Sheet>
  );
}
