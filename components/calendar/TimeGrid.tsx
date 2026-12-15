"use client";

import { memo, useLayoutEffect, useMemo, useRef, type MouseEvent } from "react";
import { layoutDay, MIN_BLOCK_MINUTES } from "@/lib/agenda";
import { fmtDate, fmtRange, parseYmd, WEEKDAYS, WEEKDAYS_LONG } from "@/lib/dates";
import type { Data, Occurrence, Settings } from "@/lib/types";
import { cx } from "@/components/ui";
import { blockClass, blockStyle, busyOwner, HOUR_PX, hourLabel, occContext, occLabel } from "./shared";

const GRID_HEIGHT = 24 * HOUR_PX;
/** The grid opens scrolled to about this hour. */
const SCROLL_TO_HOUR = 7;
/** All-day items shown per day in the week view before "+N". */
const WEEK_ALL_DAY_MAX = 3;
const HOURS = Array.from({ length: 23 }, (_, i) => i + 1);

type Placed = ReturnType<typeof layoutDay>[number];

/**
 * Hour grid for one day (day view) or seven (week view): all-day row on top, overlapping items side by side
 * (agenda.layoutDay), a line at the current time, and tap-an-empty-slot to start a new event there.
 */
export const TimeGrid = memo(function TimeGrid({
  days,
  map,
  data,
  todayStr,
  now,
  settings,
  onOpen,
  onSlot,
  onPickDay,
}: {
  days: string[];
  map: Map<string, Occurrence[]>;
  data: Data;
  todayStr: string;
  now: Date;
  settings: Settings;
  onOpen: (o: Occurrence) => void;
  /** Empty slot tapped: day and minutes from midnight (multiple of 30). */
  onSlot: (day: string, minutes: number) => void;
  /** Week view: a day heading or "+N" tapped. */
  onPickDay: (day: string) => void;
}) {
  const single = days.length === 1;
  const scroller = useRef<HTMLDivElement>(null);
  const f = settings.time_format;

  const columns = useMemo(
    () =>
      days.map((day) => {
        const list = map.get(day) ?? [];
        return { day, allDay: list.filter((o) => o.all_day), placed: layoutDay(list, day) };
      }),
    [days, map],
  );

  // Open at about 7 am (the sticky header sits on top of the scrolled content, so 7 am lands just below it).
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = SCROLL_TO_HOUR * HOUR_PX - 8;
  }, []);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return (
    <div
      ref={scroller}
      className="relative overflow-y-auto overscroll-contain rounded-2xl border border-line bg-paper"
      style={{ height: "max(420px, calc(100dvh - 330px))" }}
    >
      <div className="sticky top-0 z-20 border-b border-line bg-card">
        <div className="flex">
          <div className="w-11 shrink-0" />
          {columns.map(({ day }) => (
            <DayHeading key={day} day={day} single={single} isToday={day === todayStr} onPickDay={onPickDay} />
          ))}
        </div>
        <div className="flex border-t border-line">
          <div className="flex w-11 shrink-0 items-start justify-end py-1 pr-1.5 text-[10px] leading-4 font-semibold text-muted">All day</div>
          {columns.map(({ day, allDay }) => (
            <AllDayCell key={day} day={day} items={allDay} single={single} data={data} timeFormat={f} onOpen={onOpen} onPickDay={onPickDay} />
          ))}
        </div>
      </div>

      <div className="relative flex" style={{ height: GRID_HEIGHT }}>
        <div className="relative w-11 shrink-0" aria-hidden>
          {HOURS.map((h) => (
            <span key={h} className="absolute right-1.5 text-[10px] leading-none font-semibold text-muted" style={{ top: h * HOUR_PX - 5 }}>
              {hourLabel(h, f)}
            </span>
          ))}
        </div>
        {columns.map(({ day, placed }) => (
          <DayColumn
            key={day}
            day={day}
            placed={placed}
            single={single}
            data={data}
            timeFormat={f}
            nowMinutes={day === todayStr ? nowMinutes : null}
            onOpen={onOpen}
            onSlot={onSlot}
          />
        ))}
      </div>
    </div>
  );
});

function DayHeading({ day, single, isToday, onPickDay }: { day: string; single: boolean; isToday: boolean; onPickDay: (d: string) => void }) {
  const d = parseYmd(day);
  const content = (
    <>
      <span className={cx("text-[11px] font-bold uppercase", isToday ? "text-accent" : "text-muted")}>{single ? WEEKDAYS_LONG[d.getDay()] : WEEKDAYS[d.getDay()]}</span>
      <span className={cx("grid h-7 min-w-7 place-items-center rounded-full px-1 text-sm font-extrabold", isToday ? "bg-accent text-on-accent" : "text-ink")}>{d.getDate()}</span>
    </>
  );
  if (single) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2 border-l border-line px-2 py-1.5" aria-current={isToday ? "date" : undefined}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onPickDay(day)}
      aria-label={`${fmtDate(day, { year: true })}${isToday ? ", today" : ""}. Open day.`}
      aria-current={isToday ? "date" : undefined}
      className="flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center border-l border-line py-1 hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {content}
    </button>
  );
}

function AllDayCell({
  day,
  items,
  single,
  data,
  timeFormat,
  onOpen,
  onPickDay,
}: {
  day: string;
  items: Occurrence[];
  single: boolean;
  data: Data;
  timeFormat: Settings["time_format"];
  onOpen: (o: Occurrence) => void;
  onPickDay: (d: string) => void;
}) {
  const shown = single ? items : items.slice(0, WEEK_ALL_DAY_MAX);
  const extra = items.length - shown.length;
  return (
    <div className="flex min-h-7 min-w-0 flex-1 flex-col gap-0.5 border-l border-line p-0.5">
      {shown.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onOpen(o)}
          aria-label={occLabel(o, data, timeFormat)}
          title={occLabel(o, data, timeFormat)}
          className={blockClass(
            o,
            cx("block min-h-6 w-full truncate rounded-[4px] px-1 text-left font-semibold focus-visible:outline-2 focus-visible:outline-accent", single ? "py-1 text-xs" : "text-[10px] leading-5"),
          )}
          style={blockStyle(o)}
        >
          {o.source === "busy" ? `${busyOwner(o, data)} · ${o.title}` : o.title}
          {single && <span className="ml-1.5 font-medium text-muted">{occContext(o, data)}</span>}
        </button>
      ))}
      {extra > 0 && (
        <button
          type="button"
          onClick={() => onPickDay(day)}
          aria-label={`${extra} more all-day item${extra === 1 ? "" : "s"} on ${fmtDate(day)}. Open day.`}
          className="min-h-6 rounded-[4px] px-1 text-left text-[10px] font-bold text-muted hover:bg-raised"
        >
          +{extra}
        </button>
      )}
    </div>
  );
}

const DayColumn = memo(function DayColumn({
  day,
  placed,
  single,
  data,
  timeFormat,
  nowMinutes,
  onOpen,
  onSlot,
}: {
  day: string;
  placed: Placed[];
  single: boolean;
  data: Data;
  timeFormat: Settings["time_format"];
  nowMinutes: number | null;
  onOpen: (o: Occurrence) => void;
  onSlot: (day: string, minutes: number) => void;
}) {
  // A tap on the empty grid (not on an item) starts a new event at that half hour.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = Math.floor(((e.clientY - rect.top) / HOUR_PX) * 2) * 30;
    onSlot(day, Math.max(0, Math.min(23 * 60 + 30, minutes)));
  };
  return (
    <div
      onClick={onClick}
      className="relative min-w-0 flex-1 cursor-pointer border-l border-line"
      style={{
        backgroundImage: `linear-gradient(to bottom, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--color-line) 45%, transparent) 1px, transparent 1px)`,
        backgroundSize: `100% ${HOUR_PX}px, 100% ${HOUR_PX / 2}px`,
      }}
    >
      {placed.map((p) => (
        <Block key={p.occ.key} p={p} single={single} data={data} timeFormat={timeFormat} onOpen={onOpen} />
      ))}
      {nowMinutes !== null && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-danger" style={{ top: (nowMinutes / 60) * HOUR_PX - 1 }}>
          <span className="absolute -top-[3px] -left-1 h-2 w-2 rounded-full bg-danger" />
        </div>
      )}
    </div>
  );
});

const Block = memo(function Block({
  p,
  single,
  data,
  timeFormat,
  onOpen,
}: {
  p: Placed;
  single: boolean;
  data: Data;
  timeFormat: Settings["time_format"];
  onOpen: (o: Occurrence) => void;
}) {
  const o = p.occ;
  const top = (p.top / 60) * HOUR_PX;
  const height = Math.max((Math.max(p.height, MIN_BLOCK_MINUTES) / 60) * HOUR_PX, 14) - 1;
  const roomy = height >= 34;
  const label = occLabel(o, data, timeFormat);
  return (
    <button
      type="button"
      onClick={() => onOpen(o)}
      aria-label={label}
      title={label}
      className={blockClass(
        o,
        "absolute z-[1] overflow-hidden rounded-[5px] px-1 text-left leading-tight hover:z-[2] focus-visible:z-[3] focus-visible:outline-2 focus-visible:outline-accent",
      )}
      style={{
        ...blockStyle(o),
        top,
        height,
        left: `calc(${(p.col / p.cols) * 100}% + 1px)`,
        width: `calc(${100 / p.cols}% - 2px)`,
      }}
    >
      {o.source === "busy" ? (
        <>
          <span className={cx("block truncate font-bold", single ? "text-xs" : "text-[10px]")}>{busyOwner(o, data)}</span>
          {roomy && <span className={cx("block truncate", single ? "text-xs" : "text-[10px]")}>{o.title}</span>}
        </>
      ) : (
        <>
          <span className={cx("block truncate font-bold", single ? "text-xs" : "text-[10px]")}>{o.title}</span>
          {roomy && <span className={cx("block truncate text-muted", single ? "text-xs" : "text-[10px]")}>{fmtRange(o, timeFormat)}</span>}
          {single && height >= 52 && <span className="block truncate text-xs text-muted">{occContext(o, data)}</span>}
        </>
      )}
    </button>
  );
});
