"use client";

import { ArrowLeft, Crown, Ellipsis, HeartHandshake, ListChecks, LogOut, Trash, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/Avatars";
import { Button, buttonClass, Card, EmptyState, IconButton, SectionLabel } from "@/components/ui";
import { groupById, memberById, membersOf, myMember } from "@/lib/people";
import { useData } from "@/lib/store";
import type { Group, Member } from "@/lib/types";
import { Badge, ConfirmSheet, GroupTile, Loader, OfflineNote, type Confirm } from "./bits";
import { DeleteGroupSheet, GroupSettings } from "./GroupSettings";
import { countLabel, SHARE_LABEL } from "./helpers";
import { InviteCard } from "./InviteCard";
import { ManagedSection } from "./ManagedSection";
import { MemberSheet } from "./MemberSheet";
import { MeSection } from "./MeSection";

type Open = { kind: "member"; memberId: string } | { kind: "confirm"; confirm: Confirm } | { kind: "delete" } | null;

/** /group/?id=: one group's people, my settings in it, invites, management, leave and delete. */
export function GroupView({ id }: { id: string }) {
  const { data, run, setScope } = useData();
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  // Set while leaving or deleting, so the page doesn't flash "not found" between the reload and the navigation.
  const [exiting, setExiting] = useState(false);

  const group = groupById(data, id);
  const me = group ? myMember(data, group.id) : undefined;
  if (!group || !me) return exiting ? <Loader /> : <NotFound />;

  const members = membersOf(data, group.id);
  const owner = me.role === "owner";
  const ownerRow = members.find((m) => m.role === "owner");
  const accounts = members.filter((m) => m.user_id !== null);
  const onlyAccount = accounts.length === 1 && accounts[0].id === me.id;
  const mustHandOver = owner && !onlyAccount;
  const close = () => setOpen(null);
  const ask = (confirm: Confirm) => setOpen({ kind: "confirm", confirm });
  const sheetMember = open?.kind === "member" ? memberById(data, open.memberId) : undefined;

  const exit = async (fn: () => Promise<boolean>) => {
    setExiting(true);
    const ok = await fn();
    if (!ok) {
      setExiting(false);
      return false;
    }
    router.replace("/groups/");
    return true;
  };

  const askLeave = () =>
    ask(
      onlyAccount
        ? {
            title: `Leave and delete ${group.name}?`,
            body: (
              <>
                <p>
                  You&apos;re the only person in {group.name} with an account, so leaving <b className="text-ink">deletes the group</b> with all its events, lists, goals
                  and milestones
                  {members.length > 1 ? ", and the people without an account in it" : ""}. This can&apos;t be undone.
                </p>
                <p>Your Just-me events and connected calendars stay.</p>
              </>
            ),
            confirmLabel: "Leave and delete",
            danger: true,
            action: () => exit(() => run((r) => r.leaveGroup(group.id), `${group.name} deleted`)),
          }
        : {
            title: `Leave ${group.name}?`,
            body: (
              <>
                <p>You&apos;ll stop seeing its events, lists, goals and milestones, and the group stops seeing your calendars.</p>
                <p>Events you made for the group stay with it. To come back you&apos;ll need a new invite link from the owner.</p>
              </>
            ),
            confirmLabel: "Leave group",
            danger: true,
            action: () => exit(() => run((r) => r.leaveGroup(group.id), `You left ${group.name}`)),
          },
    );

  const shortcut = (path: "/lists/" | "/together/") => {
    setScope(group.id);
    router.push(path);
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-4 pb-8 md:px-8 md:pt-8">
      <header className="mb-5 flex items-center gap-3">
        <Link
          href="/groups/"
          aria-label="All groups"
          title="All groups"
          className="-ml-2 inline-grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <GroupTile emoji={group.emoji} color={group.color} size={52} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold tracking-tight">{group.name}</h1>
          <p className="truncate text-sm text-muted">
            {countLabel(members.length)} people · {owner ? "You're the owner" : ownerRow ? `Owner: ${ownerRow.display_name}` : "No owner"}
          </p>
        </div>
      </header>

      <div className="space-y-6">
        <OfflineNote since={data.offlineSince} />

        <MembersSection group={group} members={members} me={me} owner={owner} onManage={(m) => setOpen({ kind: "member", memberId: m.id })} />

        <MeSection group={group} me={me} members={members} />

        <InviteCard group={group} members={members} owner={owner} onAsk={ask} />

        {owner && <ManagedSection group={group} members={members} onEdit={(m) => setOpen({ kind: "member", memberId: m.id })} />}

        <section aria-labelledby="shortcuts-h">
          <SectionLabel>
            <span id="shortcuts-h">Shortcuts</span>
          </SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => shortcut("/lists/")} aria-label={`Lists for ${group.name}`}>
              <ListChecks size={18} aria-hidden /> Lists
            </Button>
            <Button variant="secondary" onClick={() => shortcut("/together/")} aria-label={`Together for ${group.name}`}>
              <HeartHandshake size={18} aria-hidden /> Together
            </Button>
          </div>
          <p className="mt-1.5 text-xs text-muted">Opens with only {group.name} shown.</p>
        </section>

        {owner && <GroupSettings key={`${group.name}|${group.emoji}|${group.color}`} group={group} />}

        <section aria-labelledby="leave-h">
          <SectionLabel>
            <span id="leave-h">{owner ? "Leave or delete" : "Leave"}</span>
          </SectionLabel>
          <Card className="space-y-4 p-4">
            <div>
              <Button variant="danger" onClick={askLeave} disabled={mustHandOver} aria-describedby="leave-hint">
                <LogOut size={16} aria-hidden /> Leave group
              </Button>
              <p id="leave-hint" className="mt-1.5 text-xs text-muted">
                {mustHandOver
                  ? "You're the owner. Make someone else with an account the owner first (use … next to their name in People), then you can leave."
                  : owner
                    ? "You're the only person here with an account, so leaving deletes the group."
                    : "You can rejoin later only with an invite link."}
              </p>
            </div>
            {owner && (
              <div className="border-t border-line pt-4">
                <Button variant="danger" onClick={() => setOpen({ kind: "delete" })}>
                  <Trash size={16} aria-hidden /> Delete group
                </Button>
                <p className="mt-1.5 text-xs text-muted">Deletes the group for everyone, with everything in it. You&apos;ll be asked to type its name.</p>
              </div>
            )}
          </Card>
        </section>
      </div>

      {open?.kind === "member" && sheetMember && owner && sheetMember.id !== me.id && (
        <MemberSheet group={group} member={sheetMember} members={members} onClose={close} onAsk={ask} />
      )}
      {open?.kind === "confirm" && (
        <ConfirmSheet
          title={open.confirm.title}
          body={open.confirm.body}
          confirmLabel={open.confirm.confirmLabel}
          danger={open.confirm.danger}
          onConfirm={open.confirm.action}
          onClose={close}
        />
      )}
      {open?.kind === "delete" && owner && (
        <DeleteGroupSheet group={group} onClose={close} onDelete={() => exit(() => run((r) => r.deleteGroup(group.id), `${group.name} deleted`))} />
      )}
    </div>
  );
}

function MembersSection({ group, members, me, owner, onManage }: { group: Group; members: Member[]; me: Member; owner: boolean; onManage: (m: Member) => void }) {
  return (
    <section aria-labelledby="people-h">
      <SectionLabel>
        <span id="people-h">People · {countLabel(members.length)}</span>
      </SectionLabel>
      <Card>
        <ul className="divide-y divide-line">
          {members.map((m) => {
            const isMe = m.id === me.id;
            const managed = m.user_id === null;
            return (
              <li key={m.id} className="flex min-h-14 items-center gap-3 py-2 pr-2 pl-4">
                <Avatar member={m} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="truncate font-bold">{m.display_name}</span>
                    {isMe && <Badge>You</Badge>}
                    {m.role === "owner" && (
                      <Badge tone="accent">
                        <Crown size={12} aria-hidden /> Owner
                      </Badge>
                    )}
                    {managed && <Badge>No account</Badge>}
                  </div>
                  {!managed && <p className="text-xs text-muted">{SHARE_LABEL[m.share_mode]}</p>}
                </div>
                {owner && !isMe && (
                  <IconButton label={`Manage ${m.display_name}`} onClick={() => onManage(m)}>
                    <Ellipsis size={20} aria-hidden />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      {members.length < 2 && (
        <p className="mt-1.5 text-xs text-muted">
          {group.name} is just you so far. {owner ? "Share the invite link below, or add someone without an account." : ""}
        </p>
      )}
    </section>
  );
}

function NotFound() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-4 pb-8 md:px-8 md:pt-8">
      <Card>
        <EmptyState
          icon={<Users aria-hidden />}
          title="This group isn't available"
          asPageTitle
          body="It may have been deleted, you may have left it, or the link is wrong."
          action={
            <Link href="/groups/" className={buttonClass("secondary")}>
              Back to my groups
            </Link>
          }
        />
      </Card>
    </div>
  );
}
