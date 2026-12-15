"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, buttonClass, Field, Input } from "@/components/ui";
import { displayName } from "@/lib/people";
import type { InviteInfo } from "@/lib/repo";
import { useData } from "@/lib/store";
import { MAX_GROUPS_PER_USER, MAX_MEMBERS } from "@/lib/types";
import { GroupTile } from "./bits";
import { countLabel, errorText, forgetPendingJoin } from "./helpers";

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; info: InviteInfo | null };

const FORM_ID = "join-group-form";

/** Someone opened /groups/?join=TOKEN: show what the invitation is for, and join only when they confirm. */
export function InviteSheet({ token, onClose }: { token: string; onClose: () => void }) {
  const { data, repo, run } = useData();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState(() => displayName(data).trim().slice(0, 40));
  const [tried, setTried] = useState(false);
  const [joining, setJoining] = useState(false);
  const demo = repo.mode === "demo";

  // The invitation is on screen while signed in, so a token kept through sign-in has done its job.
  useEffect(() => forgetPendingJoin(), []);

  useEffect(() => {
    let live = true;
    setState({ kind: "loading" });
    repo.inviteInfo(token).then(
      (info) => live && setState({ kind: "ready", info }),
      (e) => live && setState({ kind: "error", message: errorText(e) }),
    );
    return () => {
      live = false;
    };
  }, [repo, token, attempt]);

  const close = () => {
    if (joining) return;
    forgetPendingJoin();
    onClose();
  };

  const info = state.kind === "ready" ? state.info : null;
  // Members can read their groups' invite tokens, so an invitation to one of my groups is recognised locally too.
  const mine = data.groups.find((g) => g.invite_token === token);
  const already = !joining && (!!mine || !!info?.already_member);
  // Not while joining: the reload after a successful join already counts the new group.
  const atLimit = !joining && data.groups.length >= MAX_GROUPS_PER_USER;
  const full = !!info && info.member_count >= MAX_MEMBERS;
  const canJoin = !!info && !already && info.can_join && !atLimit;

  const join = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (!info || !canJoin || joining || !name.trim()) return;
    setJoining(true);
    let id = "";
    const ok = await run(async (r) => {
      id = await r.joinGroup(token, name.trim());
    }, `You joined ${info.group_name}`);
    if (!ok) return setJoining(false);
    forgetPendingJoin();
    // replace: also takes the token out of the address bar and the back stack.
    router.replace(`/group/?id=${encodeURIComponent(id)}`);
  };

  let body: ReactNode;
  let footer: ReactNode = (
    <Button variant="secondary" className="w-full" onClick={close}>
      Close
    </Button>
  );

  if (state.kind === "loading" && !mine) {
    body = (
      <div className="grid h-40 place-items-center" role="status" aria-label="Opening the invitation">
        <LoaderCircle className="animate-spin text-muted" aria-hidden />
      </div>
    );
  } else if (state.kind === "error" && !mine) {
    body = (
      <div className="py-4 text-center">
        <p className="font-bold">Couldn&apos;t open this invitation</p>
        <p className="mt-1 text-sm text-muted">{state.message}</p>
      </div>
    );
    footer = (
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={close}>
          Close
        </Button>
        <Button className="flex-1" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  } else if (!info && !mine) {
    body = (
      <div className="py-4 text-center">
        <p className="font-bold">This invite link doesn&apos;t work</p>
        <p className="mt-1 text-sm text-muted">
          The owner may have made a new link (old ones stop working), or the group was deleted. Ask the person who sent it for a new one.
        </p>
        {demo && <p className="mt-3 text-sm text-muted">In this demo only the sample invitation works. Real invite links need the connected version, with accounts.</p>}
      </div>
    );
  } else {
    const groupName = info?.group_name ?? mine?.name ?? "";
    const emoji = info?.emoji ?? mine?.emoji ?? "";
    const memberCount = info?.member_count ?? (mine ? data.members.filter((m) => m.group_id === mine.id).length : 0);
    body = (
      <div className="space-y-4">
        <div className="flex flex-col items-center pt-2 text-center">
          <GroupTile emoji={emoji} color={mine?.color ?? "var(--color-accent)"} size={64} />
          <p className="mt-3 text-sm text-muted">{already ? "Invitation to" : "You're invited to"}</p>
          <p className="text-xl font-extrabold break-words">{groupName}</p>
          <p className="mt-0.5 text-sm text-muted">{countLabel(memberCount)} people</p>
        </div>

        {already ? (
          <p className="rounded-xl border border-line bg-raised px-4 py-3 text-center text-sm font-semibold">You&apos;re already in this group.</p>
        ) : !info?.can_join ? (
          <p className="rounded-xl border border-line bg-raised px-4 py-3 text-sm">
            {full ? (
              <>
                <b>This group is full ({countLabel(MAX_MEMBERS)}).</b> Ask the owner to make room, then open the link again.
              </>
            ) : (
              <>
                <b>This invite link is turned off.</b> Ask the group&apos;s owner to turn it back on or to send you a new link.
              </>
            )}
          </p>
        ) : atLimit ? (
          <p className="rounded-xl border border-line bg-raised px-4 py-3 text-sm">
            <b>You&apos;re in {MAX_GROUPS_PER_USER} groups</b>, the most one account can have. Leave a group, then open this link again.
          </p>
        ) : (
          <form id={FORM_ID} noValidate onSubmit={(e) => void join(e)} className="space-y-3">
            <Field label="Your name in this group" hint="Everyone in the group sees this name. If someone there already uses it, a number is added.">
              <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoComplete="nickname" required />
            </Field>
            {tried && !name.trim() && (
              <p role="alert" className="text-sm font-semibold text-danger">
                Add your name, as this group will see it.
              </p>
            )}
            <p className="text-xs text-muted">
              The group will see your name and the group events you take part in. After joining, choose in the group&apos;s page how much of your other calendars it sees.
            </p>
          </form>
        )}
      </div>
    );

    if (already) {
      footer = (
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={close}>
            Close
          </Button>
          <Link
            href={mine ? `/group/?id=${encodeURIComponent(mine.id)}` : "/groups/"}
            className={buttonClass("primary", "flex-1")}
            onClick={() => forgetPendingJoin()}
          >
            Open
          </Link>
        </div>
      );
    } else if (canJoin) {
      footer = (
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" disabled={joining} onClick={close}>
            Not now
          </Button>
          <Button type="submit" form={FORM_ID} className="flex-1" disabled={joining}>
            {joining && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            Join
          </Button>
        </div>
      );
    }
  }

  return (
    <Sheet open onClose={close} title="Invitation" footer={footer}>
      <div className="px-5 pb-5">{body}</div>
    </Sheet>
  );
}
