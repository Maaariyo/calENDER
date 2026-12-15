"use client";

import { LoaderCircle, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Field, IconButton, Input } from "@/components/ui";
import { displayName, pickColor } from "@/lib/people";
import { useData } from "@/lib/store";
import { GROUP_COLORS, MAX_MEMBERS } from "@/lib/types";
import { ColorPicker, EmojiPicker } from "./bits";
import { countLabel, firstDuplicate, GROUP_EMOJIS } from "./helpers";

const FORM_ID = "new-group-form";

/** Make a group: name, emoji, colour, my name in it, and up to 5 people without an account. */
export function NewGroupSheet({ onClose }: { onClose: () => void }) {
  const { data, run } = useData();
  const router = useRouter();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState(GROUP_EMOJIS[0].emoji);
  // A colour none of my groups use yet, so groups are easy to tell apart (by name too, never colour alone).
  const [color, setColor] = useState(() => pickColor(data.groups.map((g) => g.color)));
  const [myName, setMyName] = useState(() => displayName(data).trim().slice(0, 40));
  const [people, setPeople] = useState<string[]>([]);
  const [focusLast, setFocusLast] = useState(false);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  const managed = people.map((p) => p.trim()).filter(Boolean);
  const count = 1 + managed.length;
  const dup = firstDuplicate([myName, ...managed]);
  const problem = !name.trim()
    ? "Give the group a name."
    : !myName.trim()
      ? "Add your name, as this group will see it."
      : dup
        ? `"${dup}" is in the list twice. Everyone in a group needs a different name.`
        : count > MAX_MEMBERS
          ? `A group can have up to ${MAX_MEMBERS} people.`
          : null;

  const addRow = () => {
    if (people.length >= MAX_MEMBERS - 1) return;
    setFocusLast(true);
    setPeople([...people, ""]);
  };

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (problem || saving) return;
    setSaving(true);
    let id = "";
    const ok = await run(async (r) => {
      id = await r.createGroup({ name: name.trim(), emoji, color, my_name: myName.trim(), managed });
    }, "Group created");
    if (!ok) return setSaving(false);
    onClose();
    router.push(`/group/?id=${encodeURIComponent(id)}`);
  };

  return (
    <Sheet
      open
      onClose={saving ? () => undefined : onClose}
      title="New group"
      footer={
        <Button type="submit" form={FORM_ID} className="w-full" disabled={saving}>
          {saving && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
          Create group
        </Button>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={(e) => void save(e)} className="space-y-5 px-5 pb-5">
        <Field label="Group name" hint="Up to 40 characters.">
          <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Flat 4B, Us, Weekend crew" autoFocus required />
        </Field>

        <EmojiPicker value={emoji} onChange={setEmoji} />

        <ColorPicker colors={GROUP_COLORS} value={color} onChange={setColor} label="Colour" hint="Used for this group's events when they aren't one person's." />

        <Field label="Your name in this group" hint="Everyone in the group sees this name. It can differ between groups.">
          <Input value={myName} maxLength={40} onChange={(e) => setMyName(e.target.value)} placeholder="e.g. Riya" autoComplete="nickname" required />
        </Field>

        <fieldset className="min-w-0">
          <legend className="block text-sm font-bold">
            People without an account <span className="font-normal text-muted">(optional)</span>
          </legend>
          <p className="mt-0.5 mb-2 text-xs text-muted">
            For someone who won&apos;t use the app, like a child or a grandparent: the group keeps their plans. People with an account join with the invite link once the
            group exists.
          </p>
          {people.length > 0 && (
            <ul className="mb-2 space-y-2">
              {people.map((p, i) => (
                <li key={i} className="flex items-center gap-1">
                  <Input
                    value={p}
                    maxLength={40}
                    aria-label={`Person ${i + 1} name`}
                    placeholder="Name"
                    autoFocus={focusLast && i === people.length - 1}
                    onChange={(e) => setPeople(people.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                  <IconButton label={`Remove person ${i + 1}${p.trim() ? ` (${p.trim()})` : ""}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}>
                    <X size={18} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <Button variant="secondary" onClick={addRow} disabled={people.length >= MAX_MEMBERS - 1}>
            <UserPlus size={16} aria-hidden /> Add a person
          </Button>
          {people.length >= MAX_MEMBERS - 1 && <p className="mt-1.5 text-xs text-muted">That&apos;s everyone a group can hold: you plus {MAX_MEMBERS - 1} more.</p>}
        </fieldset>

        <p className="text-sm font-bold" aria-live="polite">
          {countLabel(count)} people
          <span className="font-normal text-muted">{count >= MAX_MEMBERS ? " · the group is full" : ` · room for ${MAX_MEMBERS - count} more`}</span>
        </p>

        {tried && problem && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {problem}
          </p>
        )}
      </form>
    </Sheet>
  );
}
