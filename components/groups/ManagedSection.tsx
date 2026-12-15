"use client";

import { Pencil, UserPlus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatars";
import { Button, Card, Input, SectionLabel } from "@/components/ui";
import { useData } from "@/lib/store";
import { MAX_MEMBERS, type Group, type Member } from "@/lib/types";
import { countLabel, nameTakenIn } from "./helpers";

/** Owner: people without an account. Add by name; tap one to rename, recolour or remove. */
export function ManagedSection({ group, members, onEdit }: { group: Group; members: Member[]; onEdit: (m: Member) => void }) {
  const { run } = useData();
  const id = useId();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const managed = members.filter((m) => m.user_id === null);
  const full = members.length >= MAX_MEMBERS;
  const value = name.trim();
  const problem = !value ? "Type their name first." : nameTakenIn(members, value) ? "Someone in this group already uses that name." : null;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || full || busy) return;
    setBusy(true);
    const ok = await run((r) => r.addManagedMember(group.id, value), `${value} added`);
    setBusy(false);
    if (ok) {
      setName("");
      setTried(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-h`}>
      <SectionLabel>
        <span id={`${id}-h`}>People without an account</span>
      </SectionLabel>
      <Card className="space-y-4 p-4">
        <p className="text-sm text-muted">
          For someone who won&apos;t use the app, like a child or a grandparent. The group keeps their plans: add them to events and assign them list items. They count toward
          the {MAX_MEMBERS}.
        </p>

        {managed.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {managed.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-1 pr-1 pl-3">
                <Avatar member={m} size={32} />
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{m.display_name}</span>
                <Button variant="ghost" onClick={() => onEdit(m)} aria-label={`Edit ${m.display_name}`}>
                  <Pencil size={16} aria-hidden /> Edit
                </Button>
              </li>
            ))}
          </ul>
        )}

        {full ? (
          <p className="text-sm text-muted">The group is full ({countLabel(MAX_MEMBERS)}), so nobody else can be added.</p>
        ) : (
          <form noValidate onSubmit={(e) => void add(e)}>
            <label htmlFor={`${id}-name`} className="mb-1.5 block text-sm font-bold">
              Add someone by name
            </label>
            <div className="flex gap-2">
              <Input id={`${id}-name`} value={name} maxLength={40} placeholder="e.g. Grandma" onChange={(e) => setName(e.target.value)} />
              <Button type="submit" variant="secondary" disabled={busy} className="shrink-0">
                <UserPlus size={16} aria-hidden /> Add
              </Button>
            </div>
            {tried && problem && (
              <p role="alert" className="mt-1 text-sm font-semibold text-danger">
                {problem}
              </p>
            )}
          </form>
        )}
      </Card>
    </section>
  );
}
