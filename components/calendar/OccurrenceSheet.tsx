"use client";

import { CalendarClock, CalendarDays, Cake, Clock, EyeOff, Heart, Star, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { diffDays, fmtDate, fmtRange, ymd } from "@/lib/dates";
import { countdownLabel } from "@/lib/milestones";
import { groupById, memberById } from "@/lib/people";
import type { Data, Occurrence, Settings } from "@/lib/types";
import { Avatar } from "@/components/Avatars";
import { Sheet } from "@/components/Sheet";
import { buttonClass, Dot } from "@/components/ui";

/**
 * Read-only details for things that aren't group events: someone's busy time, an item from my connected
 * calendar, or a milestone (with its countdown and a link to the group).
 */
export function OccurrenceSheet({
  occ,
  data,
  todayStr,
  settings,
  onClose,
}: {
  occ: Occurrence | null;
  data: Data;
  todayStr: string;
  settings: Settings;
  onClose: () => void;
}) {
  const heading = !occ ? "" : occ.source === "busy" ? "Busy time" : occ.source === "milestone" ? "Milestone" : "From your calendar";
  return (
    <Sheet open={!!occ} onClose={onClose} title={heading}>
      {occ && <Details occ={occ} data={data} todayStr={todayStr} settings={settings} onClose={onClose} />}
    </Sheet>
  );
}

function Details({ occ, data, todayStr, settings, onClose }: { occ: Occurrence; data: Data; todayStr: string; settings: Settings; onClose: () => void }) {
  const f = settings.time_format;
  const group = groupById(data, occ.group_id);
  const firstDay = ymd(occ.start);
  const when = `${fmtDate(firstDay, { year: firstDay.slice(0, 4) !== todayStr.slice(0, 4) })} · ${fmtRange(occ, f)}`;

  if (occ.source === "busy" && occ.busy) {
    const member = memberById(data, occ.busy.member_id);
    const hidden = occ.busy.title === null;
    return (
      <div className="space-y-4 px-5 pb-6">
        <div className="flex items-center gap-3">
          {member ? <Avatar member={member} size={44} /> : <span aria-hidden className="h-11 w-11 shrink-0 rounded-full" style={{ background: occ.color }} />}
          <div className="min-w-0">
            <div className="truncate text-lg font-extrabold">{member?.display_name ?? "Someone"}</div>
            <div className="text-sm text-muted">{hidden ? "Busy" : occ.title}</div>
          </div>
        </div>
        <div className="busy-stripes h-3 rounded-full" style={{ ["--busy" as string]: occ.color }} aria-hidden />
        <dl className="space-y-3">
          <Row icon={<Clock size={18} />} label="When">
            {when}
          </Row>
          {group && (
            <Row icon={<Users size={18} />} label="Group">
              {group.emoji} {group.name}
            </Row>
          )}
          <Row icon={<CalendarDays size={18} />} label="Calendar">
            {occ.busy.source === "calendar" ? "From one of their connected calendars" : "From their own “Just me” plans"}
          </Row>
          {hidden && (
            <Row icon={<EyeOff size={18} />} label="Details">
              {member?.display_name ?? "This member"} shares only busy times with this group, so the title is hidden.
            </Row>
          )}
        </dl>
      </div>
    );
  }

  if (occ.source === "external" && occ.external) {
    const src = data.sources.find((s) => s.id === occ.external!.source_id);
    return (
      <div className="space-y-4 px-5 pb-6">
        <Title color={occ.color}>{occ.title || "Untitled"}</Title>
        <dl className="space-y-3">
          <Row icon={<Clock size={18} />} label="When">
            {when}
          </Row>
          <Row icon={<CalendarDays size={18} />} label="Calendar">
            <span className="inline-flex items-center gap-2">
              <Dot color={occ.color} />
              {src?.name ?? "Connected calendar"}
              {src && <span className="text-muted">· {src.kind === "url" ? "synced by link" : "imported file"}</span>}
            </span>
          </Row>
        </dl>
        <p className="text-sm text-muted">This comes from your connected calendar, so change it there. Each group sees it as you set in that group (details, busy only, or hidden).</p>
      </div>
    );
  }

  if (occ.source === "milestone" && occ.milestone) {
    const m = occ.milestone;
    const member = memberById(data, m.member_id);
    const days = diffDays(todayStr, occ.date);
    const Icon = m.kind === "birthday" ? Cake : m.kind === "anniversary" ? Heart : Star;
    const kindLabel = m.kind === "birthday" ? "Birthday" : m.kind === "anniversary" ? "Anniversary" : "Yearly date";
    return (
      <div className="space-y-4 px-5 pb-6">
        <Title color={occ.color}>{occ.title}</Title>
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-raised px-4 py-3">
          <CalendarClock size={22} className="shrink-0 text-accent" aria-hidden />
          <div>
            <div className="text-lg font-extrabold">{countdownLabel(days)}</div>
            <div className="text-sm text-muted">{fmtDate(occ.date, { year: true })}</div>
          </div>
        </div>
        <dl className="space-y-3">
          <Row icon={<Icon size={18} />} label="Kind">
            {kindLabel}
            {!m.year_known && <span className="text-muted"> · year not set</span>}
          </Row>
          {member && (
            <Row icon={<Avatar member={member} size={20} />} label="Whose">
              {member.display_name}
            </Row>
          )}
          {group && (
            <Row icon={<Users size={18} />} label="Group">
              {group.emoji} {group.name}
            </Row>
          )}
        </dl>
        {group && (
          <Link href={`/group/?id=${encodeURIComponent(group.id)}`} onClick={onClose} className={buttonClass("secondary", "w-full")}>
            Open {group.name}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 px-5 pb-6">
      <Title color={occ.color}>{occ.title}</Title>
      <p className="text-sm text-muted">{when}</p>
    </div>
  );
}

function Title({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden className="mt-1.5 h-5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <h2 className="min-w-0 text-xl font-extrabold break-words">{children}</h2>
    </div>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="mt-0.5 grid w-5 shrink-0 place-items-center text-muted">
        <span aria-hidden>{icon}</span>
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}
