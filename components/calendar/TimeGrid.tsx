"use client";

import { memo, useLayoutEffect, useMemo, useRef, type CSSProperties, type MouseEvent } from "react";
import { layoutDay, MIN_BLOCK_MINUTES } from "@/lib/agenda";
import { fmtDate, fmtRange, parseYmd, WEEKDAYS, WEEKDAYS_LONG } from "@/lib/dates";
import type { Data, Member, Occurrence, Settings } from "@/lib/types";
import { Avatar } from "@/components/Avatars";
import { cx } from "@/components/ui";
import { compactRange, firstName, laneBlocks, rangesFrom, type DayRange, type LaneBlock } from "./lanes";
import { blockClass, blockStyle, HOUR_PX, hourLabel, occContext, occLabel } from "./shared";

const GRID_HEIGHT = 24 * HOUR_PX;
/** The grid opens scrolled to about this hour. */
const SCROLL_TO_HOUR = 7;
/** All-day items shown per day in the week view before "+N". */
const WEEK_ALL_DAY_MAX = 3;
const HOURS = Array.from({ length: 23 }, (_, i) => i + 1);
const NO_RANGES: DayRange[] = [];

type Placed = ReturnType<typeof layoutDay>[number];

/**
 * Width of one busy lane: --lane-w (5px on phones, 9px from md up, set on the grid), but never so wide that the
 * lanes take more than half of a narrow day column. Percentages resolve against the day column.
 */
function laneWidth(n: number): string {
  return `max(1px, min(var(--lane-w), (50% - ${1 + 2 * n}px) / ${n}))`;
}

/**
 * Hour grid for one day (day view) or seven (week view): all-day row on top, overlapping items side by side
 * (agenda.layoutDay), a line at the current time, and tap-an-empty-slot to start a new event there.
 * With one group in scope, other people's busy time shows as thin striped lanes on the right edge of each day
 * (one lane per person in `lanes`) and the time everyone is free gets a faint green tint (`free`).
 */
export const TimeGrid = memo(function TimeGrid({
  days,
  map,
  lanes,
  free,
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
  /** People who get a busy lane, left to right. Busy blocks of anyone else are not drawn. */
  lanes: Member[];
  /** "Free together" stretches per day (minutes from midnight), or null when not shown. */
  free: Map<string, DayRange[]> | null;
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

  const laneOf = useMemo(() => new Map(lanes.map((m, i) => [m.id, i])), [lanes]);
  const columns = useMemo(
    () =>
      days.map((day) => {
        const list = map.get(day) ?? [];
        const items = list.some((o) => o.source === "busy") ? list.filter((o) => o.source !== "busy") : list;
        return { day, allDay: items.filter((o) => o.all_day), placed: layoutDay(items, day), busy: laneBlocks(list, day, laneOf) };
      }),
    [days, map, laneOf],
  );

  // Lane geometry, shared by every column: lane width and the room events leave free on the right.
  const geometry = useMemo(() => {
    const n = lanes.length;
    if (n === 0) return null;
    const w = laneWidth(n);
    return { n, w, avail: `(100% - (1px + ${n} * (${w} + 2px)))` };
  }, [lanes.length]);

  // Open at about 7 am (the sticky header sits on top of the scrolled content, so 7 am lands just below it).
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = SCROLL_TO_HOUR * HOUR_PX - 8;
  }, []);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  // Past time is never tinted: nothing on earlier days, and today only from now on. Other days keep the same array
  // so their (memoised) columns don't redraw every minute.
  const freeShown = useMemo(
    () =>
      days.map((day) => {
        const r = free?.get(day);
        if (!r || day < todayStr) return NO_RANGES;
        return day === todayStr ? rangesFrom(r, nowMinutes) : r;
      }),
    [days, free, todayStr, nowMinutes],
  );

  return (
    <>
      {(lanes.length > 0 || free) && <LaneLegend lanes={lanes} showFree={!!free} />}
      <div
        ref={scroller}
        className="relative overflow-y-auto overscroll-contain rounded-2xl border border-line bg-paper [--lane-w:5px] md:[--lane-w:9px]"
        style={{ height: "max(420px, calc(100dvh - 330px))" }}
      >
        <div className="sticky top-0 z-20 border-b border-line bg-card">
          <div className="flex">
            <div className="w-11 shrink-0" />
            {columns.map(({ day }, i) => (
              <DayHeading
                key={day}
                day={day}
                single={single}
                isToday={day === todayStr}
                freeText={freeShown[i].length ? `Free together ${freeShown[i].map((r) => compactRange(r.start, r.end, f)).join(", ")}` : ""}
                onPickDay={onPickDay}
              />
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
          {columns.map(({ day, placed, busy }, i) => (
            <DayColumn
              key={day}
              day={day}
              placed={placed}
              busy={busy}
              free={freeShown[i]}
              geometry={geometry}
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
    </>
  );
});

/** Key above the grid: whose lane is whose (left to right) and what the green tint means. */
function LaneLegend({ lanes, showFree }: { lanes: Member[]; showFree: boolean }) {
  return (
    <ul
      aria-label={lanes.length ? "Key: busy lanes from left to right" : "Key"}
      className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-semibold text-muted md:gap-x-3"
    >
      {lanes.length > 0 && (
        <li aria-hidden className="pr-0.5">
          Busy:
        </li>
      )}
      {lanes.map((m) => (
        <li key={m.id} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex">
            <Avatar member={m} size={20} />
          </span>
          <span className="text-ink">{firstName(m.display_name)}</span>
        </li>
      ))}
      {showFree && (
        <li className={cx("inline-flex items-center gap-1.5", lanes.length > 0 && "md:ml-2")}>
          <span aria-hidden className="h-4 w-6 rounded-[4px] border border-ok/45 bg-ok/15" />
          Free together
        </li>
      )}
    </ul>
  );
}

function DayHeading({
  day,
  single,
  isToday,
  freeText,
  onPickDay,
}: {
  day: string;
  single: boolean;
  isToday: boolean;
  /** "Free together 6–10 pm" for screen readers (the tint itself is only visual). */
  freeText: string;
  onPickDay: (d: string) => void;
}) {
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
        {freeText && <span className="sr-only">{freeText}</span>}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onPickDay(day)}
      aria-label={`${fmtDate(day, { year: true })}${isToday ? ", today" : ""}.${freeText ? ` ${freeText}.` : ""} Open day.`}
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
          {o.title}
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

type Geometry = { n: number; w: string; avail: string } | null;

const DayColumn = memo(function DayColumn({
  day,
  placed,
  busy,
  free,
  geometry,
  single,
  data,
  timeFormat,
  nowMinutes,
  onOpen,
  onSlot,
}: {
  day: string;
  placed: Placed[];
  busy: LaneBlock[];
  free: DayRange[];
  geometry: Geometry;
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
      {/* Behind everything: when everyone is free. */}
      {free.map((r) => (
        <div
          key={r.start}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bg-ok/10"
          style={{ top: (r.start / 60) * HOUR_PX, height: ((r.end - r.start) / 60) * HOUR_PX }}
        />
      ))}
      {geometry && busy.map((b) => <LaneBar key={b.occ.key} b={b} geometry={geometry} data={data} timeFormat={timeFormat} onOpen={onOpen} />)}
      {placed.map((p) => (
        <Block key={p.occ.key} p={p} avail={geometry?.avail ?? "100%"} single={single} data={data} timeFormat={timeFormat} onOpen={onOpen} />
      ))}
      {nowMinutes !== null && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-danger" style={{ top: (nowMinutes / 60) * HOUR_PX - 1 }}>
          <span className="absolute -top-[3px] -left-1 h-2 w-2 rounded-full bg-danger" />
        </div>
      )}
    </div>
  );
});

/**
 * One busy block as a thin striped bar in its owner's lane. The visible bar is a few pixels wide; a transparent
 * ::before widens the tap target to 24px towards the events. Bars are drawn rightmost lane first, so that widened
 * area never covers the bar of a lane further left, and events (z-1) stay on top of it.
 */
const LaneBar = memo(function LaneBar({
  b,
  geometry,
  data,
  timeFormat,
  onOpen,
}: {
  b: LaneBlock;
  geometry: NonNullable<Geometry>;
  data: Data;
  timeFormat: Settings["time_format"];
  onOpen: (o: Occurrence) => void;
}) {
  const o = b.occ;
  const top = (b.top / 60) * HOUR_PX;
  const height = Math.max(((b.bottom - b.top) / 60) * HOUR_PX, 14) - 1;
  const label = occLabel(o, data, timeFormat);
  const { n, w } = geometry;
  return (
    <button
      type="button"
      onClick={() => onOpen(o)}
      aria-label={label}
      title={label}
      className="busy-stripes absolute rounded-[3px] transition-[filter] before:absolute before:inset-y-0 before:-right-px before:w-6 before:content-[''] hover:brightness-150 focus-visible:z-[3] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
      style={
        {
          ["--busy" as string]: o.color,
          boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${o.color} 70%, transparent)`,
          top,
          height,
          width: w,
          right: `calc(1px + ${n - 1 - b.lane} * (${w} + 2px))`,
        } as CSSProperties
      }
    />
  );
});

const Block = memo(function Block({
  p,
  avail,
  single,
  data,
  timeFormat,
  onOpen,
}: {
  p: Placed;
  /** Width events may use: "100%", or less when busy lanes take the right edge. */
  avail: string;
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
        left: `calc(${avail} * ${p.col / p.cols} + 1px)`,
        width: `calc(${avail} / ${p.cols} - 2px)`,
      }}
    >
      <span className={cx("block truncate font-bold", single ? "text-xs" : "text-[10px]")}>{o.title}</span>
      {roomy && <span className={cx("block truncate text-muted", single ? "text-xs" : "text-[10px]")}>{fmtRange(o, timeFormat)}</span>}
      {single && height >= 52 && <span className="block truncate text-xs text-muted">{occContext(o, data)}</span>}
    </button>
  );
});
