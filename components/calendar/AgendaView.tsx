"use client";

import { CalendarDays } from "lucide-react";
import { memo, useMemo, type CSSProperties } from "react";
import { fmtDate, fmtDay, fmtRange } from "@/lib/dates";
import { attendeesOf } from "@/lib/people";
import type { Data, Occurrence, Settings } from "@/lib/types";
import { AvatarStack } from "@/components/Avatars";
import { Card, cx, EmptyState } from "@/components/ui";
import { busyOwner, occContext, occLabel, occTime } from "./shared";

/** The next 60 days from the chosen date, grouped by day. Days with nothing are skipped. */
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
  const days = useMemo(() => [...map.entries()].filter(([, list]) => list.length > 0), [map]);

  if (days.length === 0) {
    return <EmptyState icon={<CalendarDays size={24} />} title="Nothing planned" body="No events in these 60 days. Tap + to add one." />;
  }

  return (
    <div className="space-y-5">
      {days.map(([day, list]) => {
        const rel = fmtDay(day, todayStr);
        const full = fmtDate(day, { year: day.slice(0, 4) !== todayStr.slice(0, 4) });
        return (
          <section key={day} aria-labelledby={`agenda-${day}`}>
            <h2 id={`agenda-${day}`} className={cx("mb-2 text-xs font-bold tracking-wider uppercase", day === todayStr ? "text-accent" : "text-muted")}>
              {rel === full ? full : `${rel} · ${full}`}
            </h2>
            <Card className="divide-y divide-line overflow-hidden">
              {list.map((o) => (
                <AgendaRow key={o.key} o={o} day={day} data={data} timeFormat={settings.time_format} onOpen={onOpen} />
              ))}
            </Card>
          </section>
        );
      })}
    </div>
  );
});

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
      <span
        aria-hidden
        className={cx("w-1.5 shrink-0 self-stretch rounded-full", o.source === "busy" && "busy-stripes")}
        style={o.source === "busy" ? ({ ["--busy" as string]: o.color, boxShadow: `inset 0 0 0 1px ${o.color}` } as CSSProperties) : { background: o.color }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">
          {o.source === "busy" ? `${busyOwner(o, data)} · ${o.title}` : o.title}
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
