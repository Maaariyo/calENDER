"use client";

import { Crown, UserMinus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatars";
import { Sheet } from "@/components/Sheet";
import { Button, Input } from "@/components/ui";
import { useData } from "@/lib/store";
import { MEMBER_COLORS, type Group, type Member } from "@/lib/types";
import { ColorPicker, type Confirm } from "./bits";
import { nameTakenIn, sameColor, SHARE_LABEL } from "./helpers";

/**
 * Owner actions on someone else. Managed members (no account): rename, colour, remove.
 * People with an account choose their own name and colour: make owner, remove.
 */
export function MemberSheet({ group, member, members, onClose, onAsk }: { group: Group; member: Member; members: Member[]; onClose: () => void; onAsk: (c: Confirm) => void }) {
  const { run } = useData();
  const id = useId();
  const managed = member.user_id === null;
  const [name, setName] = useState(member.display_name);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingColor, setPendingColor] = useState<string | null>(null);

  const value = name.trim();
  const changed = value !== member.display_name;
  const problem = !value ? "Add a name." : nameTakenIn(members, value, member.id) ? "Someone in this group already uses that name." : null;
  const others = members.filter((m) => m.id !== member.id);
  const free = MEMBER_COLORS.filter((c) => sameColor(c, member.color) || !others.some((o) => sameColor(o.color, c)));
  const colors: string[] = MEMBER_COLORS.some((c) => sameColor(c, member.color)) ? free : [member.color, ...free];

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem || !changed || busy) return;
    setBusy(true);
    await run((r) => r.updateMember(member, { display_name: value }), "Name saved");
    setBusy(false);
  };

  const recolour = async (c: string) => {
    if (busy || sameColor(c, member.color)) return;
    setBusy(true);
    setPendingColor(c);
    await run((r) => r.updateMember(member, { color: c }), "Colour changed");
    setPendingColor(null);
    setBusy(false);
  };

  const askOwner = () =>
    onAsk({
      title: `Make ${member.display_name} the owner?`,
      body: (
        <>
          <p>
            {member.display_name} will manage invites, people and settings for {group.name}. You&apos;ll become a member, and only {member.display_name} can make you
            owner again.
          </p>
        </>
      ),
      confirmLabel: "Make owner",
      action: () => run((r) => r.updateMember(member, { role: "owner" }), `${member.display_name} is now the owner`),
    });

  const askRemove = () =>
    onAsk({
      title: `Remove ${member.display_name}?`,
      body: managed ? (
        <p>
          {member.display_name} will be taken out of {group.name}. Events stay, without {member.display_name} on them, and list items assigned to them become unassigned.
        </p>
      ) : (
        <p>
          {member.display_name} will stop seeing {group.name}. Events they made stay; they&apos;re taken off attendee lists and their list items become unassigned. They can
          come back only with an invite link.
        </p>
      ),
      confirmLabel: "Remove",
      danger: true,
      action: () => run((r) => r.removeMember(member.id), `${member.display_name} removed`),
    });

  return (
    <Sheet open onClose={onClose} title={member.display_name}>
      <div className="space-y-5 px-5 pb-5">
        <div className="flex items-center gap-3">
          <Avatar member={member} size={44} />
          <p className="text-sm text-muted">{managed ? "No account: the group keeps their plans." : `Has an account · ${SHARE_LABEL[member.share_mode]}`}</p>
        </div>

        {managed && (
          <>
            <form noValidate onSubmit={(e) => void rename(e)}>
              <label htmlFor={`${id}-name`} className="mb-1.5 block text-sm font-bold">
                Name
              </label>
              <div className="flex gap-2">
                <Input id={`${id}-name`} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={!changed || busy} className="shrink-0">
                  Save
                </Button>
              </div>
              {(tried || changed) && problem && (
                <p role="alert" className="mt-1 text-sm font-semibold text-danger">
                  {problem}
                </p>
              )}
            </form>
            <ColorPicker
              label="Colour"
              colors={colors}
              value={pendingColor ?? member.color}
              onChange={(c) => void recolour(c)}
              disabled={busy}
              hint="Only colours nobody else in this group uses."
            />
          </>
        )}

        {!managed && (
          <p className="text-sm text-muted">People with an account choose their own name, colour and what they share.</p>
        )}

        <div className="flex flex-col gap-2 border-t border-line pt-4">
          {!managed && (
            <Button variant="secondary" disabled={busy} onClick={askOwner}>
              <Crown size={16} aria-hidden /> Make owner
            </Button>
          )}
          <Button variant="danger" disabled={busy} onClick={askRemove}>
            <UserMinus size={16} aria-hidden /> Remove from group
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
