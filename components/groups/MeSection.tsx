"use client";

import { useId, useState, type FormEvent } from "react";
import { Button, Card, cx, Input, SectionLabel } from "@/components/ui";
import { useData } from "@/lib/store";
import { MEMBER_COLORS, type Group, type Member, type ShareMode } from "@/lib/types";
import { ColorPicker } from "./bits";
import { nameTakenIn, sameColor, SHARE_OPTIONS } from "./helpers";

type MemberPatch = { display_name?: string; color?: string; share_mode?: ShareMode };

/** My name, colour and share mode in this group. */
export function MeSection({ group, me, members }: { group: Group; me: Member; members: Member[] }) {
  const { run } = useData();
  const [busy, setBusy] = useState(false);
  // Shown while a change saves, so the control doesn't jump back until the reload arrives.
  const [pendingColor, setPendingColor] = useState<string | null>(null);
  const [pendingShare, setPendingShare] = useState<ShareMode | null>(null);

  const others = members.filter((m) => m.id !== me.id);
  const free = MEMBER_COLORS.filter((c) => sameColor(c, me.color) || !others.some((o) => sameColor(o.color, c)));
  const colors: string[] = MEMBER_COLORS.some((c) => sameColor(c, me.color)) ? free : [me.color, ...free];
  const shareMode = pendingShare ?? me.share_mode;

  const save = async (patch: MemberPatch, success: string) => {
    setBusy(true);
    const ok = await run((r) => r.updateMember(me, patch), success);
    setBusy(false);
    return ok;
  };

  const chooseColor = async (c: string) => {
    if (busy || sameColor(c, me.color)) return;
    setPendingColor(c);
    await save({ color: c }, "Colour changed");
    setPendingColor(null);
  };

  const chooseShare = async (mode: ShareMode) => {
    if (busy || mode === me.share_mode) return;
    setPendingShare(mode);
    await save({ share_mode: mode }, "Sharing updated");
    setPendingShare(null);
  };

  return (
    <section aria-labelledby="me-heading">
      <SectionLabel>
        <span id="me-heading">Me in this group</span>
      </SectionLabel>
      <Card className="space-y-5 p-4">
        <MyName key={me.display_name} me={me} members={members} busy={busy} onSave={(name) => save({ display_name: name }, "Name saved")} />

        <ColorPicker
          label="Your colour"
          colors={colors}
          value={pendingColor ?? me.color}
          onChange={(c) => void chooseColor(c)}
          disabled={busy}
          hint={others.length ? "Only colours nobody else in this group uses. Your initials always show with it." : "Your initials always show with your colour."}
        />

        <fieldset disabled={busy} className="min-w-0">
          <legend className="block text-sm font-bold">What {group.name} sees from your other calendars</legend>
          <p className="mt-0.5 mb-2 text-xs text-muted">Your connected calendars and your Just-me events. Group events are always visible to everyone in the group.</p>
          <div className="space-y-2">
            {SHARE_OPTIONS.map((o) => {
              const on = shareMode === o.id;
              return (
                <label
                  key={o.id}
                  className={cx(
                    "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
                    on ? "border-accent bg-accent/10" : "border-line bg-raised hover:border-muted/60",
                  )}
                >
                  <input
                    type="radio"
                    name={`share-${group.id}`}
                    value={o.id}
                    checked={on}
                    onChange={() => void chooseShare(o.id)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{o.label}</span>
                    <span className="block text-xs text-muted">{o.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </Card>
    </section>
  );
}

function MyName({ me, members, busy, onSave }: { me: Member; members: Member[]; busy: boolean; onSave: (name: string) => Promise<boolean> }) {
  const id = useId();
  const [value, setValue] = useState(me.display_name);
  const [tried, setTried] = useState(false);
  const name = value.trim();
  const changed = name !== me.display_name;
  const problem = !name ? "Add your name." : nameTakenIn(members, name, me.id) ? "Someone in this group already uses that name." : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || !changed || busy) return;
    void onSave(name);
  };

  return (
    <form noValidate onSubmit={submit}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">
        Your name in this group
      </label>
      <div className="flex gap-2">
        <Input id={id} value={value} maxLength={40} onChange={(e) => setValue(e.target.value)} autoComplete="nickname" aria-describedby={`${id}-hint`} />
        <Button type="submit" variant="secondary" disabled={!changed || busy} className="shrink-0">
          Save
        </Button>
      </div>
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
        Everyone in this group sees this name.
      </p>
      {(tried || changed) && problem && (
        <p role="alert" className="mt-1 text-sm font-semibold text-danger">
          {problem}
        </p>
      )}
    </form>
  );
}
