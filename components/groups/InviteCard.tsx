"use client";

import { Copy, RefreshCw, Share2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button, Card, cx, inputClass, SectionLabel, Toggle } from "@/components/ui";
import { shareLink, siteUrl } from "@/lib/native";
import { useData } from "@/lib/store";
import { MAX_MEMBERS, type Group, type Member } from "@/lib/types";
import type { Confirm } from "./bits";
import { countLabel, errorText, inviteLink } from "./helpers";

/** Owner: the invite link with Copy/Share, on/off, and "New link". Others: who to ask. */
export function InviteCard({ group, members, owner, onAsk }: { group: Group; members: Member[]; owner: boolean; onAsk: (c: Confirm) => void }) {
  const { run, toast, repo } = useData();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const full = members.length >= MAX_MEMBERS;
  const demo = repo.mode === "demo";

  if (!owner) {
    const ownerRow = members.find((m) => m.role === "owner");
    return (
      <section aria-labelledby={`${id}-h`}>
        <SectionLabel>
          <span id={`${id}-h`}>Invite</span>
        </SectionLabel>
        <Card className="p-4 text-sm text-muted">
          {full ? (
            <>This group is full ({countLabel(MAX_MEMBERS)}).</>
          ) : (
            <>
              {countLabel(members.length)} people. Only the owner{ownerRow ? ` (${ownerRow.display_name})` : ""} can share the invite link: ask them to send it to whoever you&apos;d
              like to add.
            </>
          )}
        </Card>
      </section>
    );
  }

  // No public address (e.g. an app build without NEXT_PUBLIC_SITE_URL): share the code instead of a link.
  const link = inviteLink(publicBase(), group.invite_token);
  const shared = link || group.invite_token;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shared);
      toast(link ? "Invite link copied" : "Invite code copied");
    } catch {
      field.current?.focus();
      field.current?.select();
      toast("Couldn't copy automatically. It's selected above: copy it from there.", "error");
    }
  };

  const share = async () => {
    try {
      const how = await shareLink(`Join ${group.name} on Groupy`, `Join "${group.name}" on Groupy, our shared calendar.`, link);
      if (how === "copied") toast("Invite link copied");
    } catch (e) {
      // Closing the share sheet without picking anything is not an error.
      if (e instanceof Error && e.name === "AbortError") return;
      toast(`Couldn't share: ${errorText(e)}`, "error");
    }
  };

  const setEnabled = async (on: boolean) => {
    setBusy(true);
    await run((r) => r.setInviteEnabled(group.id, on), on ? "Invite link turned on" : "Invite link turned off");
    setBusy(false);
  };

  const askNewLink = () =>
    onAsk({
      title: "Make a new invite link?",
      body: <p>The current link stops working straight away. Anyone who hasn&apos;t joined yet will need the new one. People already in {group.name} stay in it.</p>,
      confirmLabel: "Make new link",
      action: () => run((r) => r.resetInvite(group.id), "New invite link ready"),
    });

  return (
    <section aria-labelledby={`${id}-h`}>
      <SectionLabel>
        <span id={`${id}-h`}>Invite</span>
      </SectionLabel>
      <Card className="space-y-4 p-4">
        <p className="text-sm">
          <b>{countLabel(members.length)} people</b>
          <span className="text-muted">{full ? "" : ` · room for ${MAX_MEMBERS - members.length} more`}</span>
        </p>

        {full ? (
          <p className="rounded-xl border border-line bg-raised px-3.5 py-3 text-sm">
            <b>This group is full ({countLabel(MAX_MEMBERS)}).</b> Remove someone to make room before inviting another person.
          </p>
        ) : !group.invite_enabled ? (
          <p className="rounded-xl border border-line bg-raised px-3.5 py-3 text-sm">
            <b>The invite link is off.</b> Nobody new can join until you turn it back on.
          </p>
        ) : (
          <div>
            <label htmlFor={`${id}-link`} className="mb-1.5 block text-sm font-bold">
              {link ? "Invite link" : "Invite code"}
            </label>
            <input
              ref={field}
              id={`${id}-link`}
              readOnly
              value={shared}
              onFocus={(e) => e.currentTarget.select()}
              className={cx(inputClass, "font-mono text-sm")}
              aria-describedby={`${id}-how`}
            />
            <p id={`${id}-how`} className="mt-1 text-xs text-muted">
              {link
                ? "Anyone with this link can join while it's on and there's room. If it reaches the wrong people, make a new link."
                : "Send this code. They open Groupy, go to Groups, tap “Join with a link” and paste it. Anyone with the code can join while it's on and there's room."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void copy()}>
                <Copy size={16} aria-hidden /> Copy
              </Button>
              {link && (
                <Button variant="secondary" onClick={() => void share()}>
                  <Share2 size={16} aria-hidden /> Share
                </Button>
              )}
            </div>
            {demo && (
              <p className="mt-3 text-xs text-muted">
                This is the demo, on this device only: there are no other accounts, so the link can&apos;t bring anyone in. In the connected version it works as described.
              </p>
            )}
          </div>
        )}

        <div className="border-t border-line pt-2">
          <Toggle
            label="Invite link on"
            hint="Turn off to stop new people joining. The link stays the same, so it works again when you turn it back on."
            checked={group.invite_enabled}
            disabled={busy}
            onChange={(v) => void setEnabled(v)}
          />
          <Button variant="ghost" className="mt-1 -ml-2" onClick={askNewLink}>
            <RefreshCw size={16} aria-hidden /> New link
          </Button>
          <p className="text-xs text-muted">Makes a new link; the old one stops working.</p>
        </div>
      </Card>
    </section>
  );
}

function publicBase(): string {
  try {
    return siteUrl();
  } catch {
    return "";
  }
}
