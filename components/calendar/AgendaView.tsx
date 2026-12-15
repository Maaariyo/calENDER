"use client";

import { CalendarDays } from "lucide-react";
import { Fragment, memo, useMemo, type CSSProperties } from "react";
import { fmtDate, fmtDay, fmtRange } from "@/lib/dates";
import { attendeesOf } from "@/lib/people";
import type { Data, Member, Occurrence, Settings } from "@/lib/types";
import { AvatarStack } from "@/components/Avatars";
import { Card, cx, Dot, EmptyState } from "@/components/ui";
import { busySummary, type BusySummaryEntry } from "./lanes";
import { occContext, occLabel, occTime } from "./shared";

/**
 * The next 60 days from the chosen date, grouped by day. Days with nothing are skipped. Other people's busy time
 * (only there when one group is in scope) is folded into one line per day: "Busy: Kabir 10 am–6 pm · Asha 2–4 pm".
 */
export const AgendaView = memo(function AgendaView({
  map,
  data,
  todayStr,
  settings,
  onOpen,
}: {
  map: Map<string, Occurrence[]>;
  data: Data;
  todayStr: string;
  settings: Settings;
  onOpen: (o: Occurrence) => void;
}) {
  const f = settings.time_format;
  // Member order (as in the group's member list) for the busy line.
  const members = useMemo<Member[]>(() => [...data.members].sort((a, b) => a.joined_at.localeCompare(b.joined_at) || (a.id < b.id ? -1 : 1)), [data.members]);
  const days = useMemo(() => {
    const out: { day: string; items: Occurrence[]; busy: BusySummaryEntry[] }[] = [];
    for (const [day, list] of map) {
      if (list.length === 0) continue;
      const hasBusy = list.some((o) => o.source === "busy");
      const items = hasBusy ? list.filter((o) => o.source !== "busy") : list;
      const busy = hasBusy ? busySummary(list, day, members, f) : [];
      if (items.length || busy.length) out.push({ day, items, busy });
    }
    return out;
  }, [map, members, f]);

  if (days.length === 0) {
    return <EmptyState icon={<CalendarDays size={24} />} title="Nothing planned" body="No events in these 60 days. Tap + to add one." />;
  }

  return (
    <div className="space-y-5">
      {days.map(({ day, items, busy }) => {
        const rel = fmtDay(day, todayStr);
        const full = fmtDate(day, { year: day.slice(0, 4) !== todayStr.slice(0, 4) });
        return (
          <section key={day} aria-labelledby={`agenda-${day}`}>
            <h2 id={`agenda-${day}`} className={cx("mb-2 text-xs font-bold tracking-wider uppercase", day === todayStr ? "text-accent" : "text-muted")}>
              {rel === full ? full : `${rel} · ${full}`}
            </h2>
            <Card className="divide-y divide-line overflow-hidden">
              {items.map((o) => (
                <AgendaRow key={o.key} o={o} day={day} data={data} timeFormat={f} onOpen={onOpen} />
              ))}
              {busy.length > 0 && <BusyLine entries={busy} />}
            </Card>
          </section>
        );
      })}
    </div>
  );
});

/** Everyone's busy time on one day, in one compact, non-tappable line. */
function BusyLine({ entries }: { entries: BusySummaryEntry[] }) {
  return (
    <div className="flex min-h-11 items-center gap-3 px-3 py-2">
      <span className="w-16 shrink-0 text-xs font-semibold text-muted">
        Busy<span className="sr-only">:</span>
      </span>
      <span aria-hidden className="w-1.5 shrink-0 self-stretch rounded-full busy-stripes" style={{ ["--busy" as string]: "var(--color-muted)" } as CSSProperties} />
      <p className="min-w-0 flex-1 text-xs leading-5 text-muted">
        {entries.map((e, i) => (
          <Fragment key={e.member.id}>
            {i > 0 && <span aria-hidden> · </span>}
            <span className="whitespace-nowrap">
              <Dot color={e.member.color} className="mr-1 h-2 w-2 align-middle" />
              <span className="font-bold text-ink">{e.member.display_name}</span>
            </span>
            {e.ranges.map((r, j) => (
              <Fragment key={j}>
                {j > 0 && ","} <span className="whitespace-nowrap">{r}</span>
              </Fragment>
            ))}
            {i < entries.length - 1 && <span className="sr-only">;</span>}
          </Fragment>
        ))}
      </p>
    </div>
  );
}

const AgendaRow = memo(function AgendaRow({
  o,
  day,
  data,
  timeFormat,
  onOpen,
}: {
  o: Occurrence;
  day: string;
  data: Data;
  timeFormat: Settings["time_format"];
  onOpen: (o: Occurrence) => void;
}) {
  const people = o.source === "event" && o.event?.group_id ? attendeesOf(data, o.event) : [];
  return (
    <button
      type="button"
      onClick={() => onOpen(o)}
      aria-label={occLabel(o, data, timeFormat)}
      className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <span className="w-16 shrink-0 text-xs font-semibold text-muted">{occTime(o, day, timeFormat)}</span>
      <span aria-hidden className="w-1.5 shrink-0 self-stretch rounded-full" style={{ background: o.color }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">
          {o.title}
          {o.source === "event" && o.event?.kind === "plan" && <span className="ml-1.5 rounded-full border border-line px-1.5 py-px text-[10px] font-bold text-accent">Plan</span>}
        </span>
        <span className="block truncate text-xs text-muted">
          {o.all_day || o.source === "milestone" ? occContext(o, data) : `${fmtRange(o, timeFormat)} · ${occContext(o, data)}`}
        </span>
      </span>
      {people.length > 0 && (
        <span className="shrink-0" aria-hidden>
          <AvatarStack members={people} size={22} max={4} />
        </span>
      )}
    </button>
  );
});
