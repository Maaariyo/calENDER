"use client";

import { ChevronRight, Crown, Link as LinkIcon, Plus, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AvatarStack } from "@/components/Avatars";
import { Button, buttonClass, Card, EmptyState, PageHeader } from "@/components/ui";
import { isOwner, membersOf } from "@/lib/people";
import { DEMO_TOKENS } from "@/lib/repo/seed";
import { useData } from "@/lib/store";
import { MAX_GROUPS_PER_USER, MAX_MEMBERS, type Group } from "@/lib/types";
import { Badge, GroupTile, OfflineNote } from "./bits";
import { countLabel } from "./helpers";
import { InviteSheet } from "./InviteSheet";
import { JoinLinkSheet } from "./JoinLinkSheet";
import { NewGroupSheet } from "./NewGroupSheet";

/** /groups/: my groups, make one, join one. `joinToken` comes from ?join= and opens the invitation. */
export function GroupList({ joinToken }: { joinToken: string | null }) {
  const { data, repo } = useData();
  const router = useRouter();
  const [sheet, setSheet] = useState<"new" | "join" | null>(null);
  const demo = repo.mode === "demo";
  const atLimit = data.groups.length >= MAX_GROUPS_PER_USER;
  const inSampleGroup = data.groups.some((g) => g.invite_token === DEMO_TOKENS.bookClub);

  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setSheet("new")} disabled={atLimit} aria-describedby={atLimit ? "group-limit" : undefined}>
        <Plus size={18} aria-hidden /> New group
      </Button>
      <Button variant="secondary" onClick={() => setSheet("join")}>
        <LinkIcon size={16} aria-hidden /> Join with a link
      </Button>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-8 md:px-8 md:pt-8">
      <PageHeader
        title="Groups"
        subtitle={
          data.groups.length
            ? `${data.groups.length} ${data.groups.length === 1 ? "group" : "groups"} · up to ${MAX_MEMBERS} people each`
            : `Couples, flatmates, family, friends: up to ${MAX_MEMBERS} people each`
        }
      />

      <div className="space-y-5">
        <OfflineNote since={data.offlineSince} />

        {data.groups.length > 0 && (
          <>
            {actions}
            {atLimit && (
              <p id="group-limit" className="text-sm text-muted">
                You&apos;re in {MAX_GROUPS_PER_USER} groups, the most one account can have. Leave a group you no longer use to make or join another.
              </p>
            )}
            <ul className="grid gap-3 sm:grid-cols-2" aria-label="My groups">
              {data.groups.map((g) => (
                <li key={g.id}>
                  <GroupCard group={g} />
                </li>
              ))}
            </ul>
          </>
        )}

        {data.groups.length === 0 && (
          <Card>
            <EmptyState
              icon={<Users aria-hidden />}
              title="No groups yet"
              body={`Make a group for your partner, flatmates, family or friends (up to ${MAX_MEMBERS} people), or join one with an invite link.`}
              action={actions}
            />
          </Card>
        )}

        {demo && (
          <Card className="flex items-start gap-3 p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-raised text-accent" aria-hidden>
              <Sparkles size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold">{inSampleGroup ? "Invite links in the demo" : "Try the join flow"}</h2>
              <p className="mt-0.5 text-sm text-muted">
                This demo runs on this device only, so there are no other accounts to invite. Real invite links need the connected version.
                {inSampleGroup ? " You've already joined the sample Book Club." : " A sample Book Club invitation shows how joining works."}
              </p>
              {!inSampleGroup && (
                <Link href={`/groups/?join=${DEMO_TOKENS.bookClub}`} className={buttonClass("secondary", "mt-3")}>
                  Try the join flow
                </Link>
              )}
            </div>
          </Card>
        )}
      </div>

      {sheet === "new" && <NewGroupSheet onClose={() => setSheet(null)} />}
      {sheet === "join" && <JoinLinkSheet demo={demo} onClose={() => setSheet(null)} />}
      {joinToken && sheet === null && <InviteSheet key={joinToken} token={joinToken} onClose={() => router.replace("/groups/")} />}
    </div>
  );
}

function GroupCard({ group }: { group: Group }) {
  const { data } = useData();
  const members = membersOf(data, group.id);
  const owner = isOwner(data, group.id);
  const full = members.length >= MAX_MEMBERS;
  return (
    <Link
      href={`/group/?id=${encodeURIComponent(group.id)}`}
      className="flex h-full items-center gap-3 rounded-2xl border border-line bg-card p-4 transition-colors hover:border-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      style={{ borderLeftColor: group.color, borderLeftWidth: 4 }}
    >
      <GroupTile emoji={group.emoji} color={group.color} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-base font-bold">{group.name}</span>
          {owner && (
            <Badge tone="accent">
              <Crown size={12} aria-hidden /> Owner
            </Badge>
          )}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <AvatarStack members={members} size={26} />
          <span className="text-sm text-muted">
            <span className="sr-only">Members: </span>
            {countLabel(members.length)}
            {full ? " · full" : ""}
          </span>
        </span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
