"use client";

import { memo, useMemo } from "react";
import { fmtDate, fmtTime, parseYmd, weekdayHeaders } from "@/lib/dates";
import type { Data, Occurrence, Settings } from "@/lib/types";
import { cx } from "@/components/ui";
import { blockClass, blockStyle, blockText, busyOwner, bySourcePriority } from "./shared";

const MAX_BARS = 3;

interface Cell {
  day: string;
  shown: Occurrence[];
  total: number;
}

/** Six-week month grid. Each day shows up to 3 bars plus "+N"; tapping a day opens it in the day view. */
export const MonthView = memo(function MonthView({
  days,
  month,
  map,
  data,
  todayStr,
  selected,
  settings,
  onPickDay,
}: {
  /** 42 days from monthGrid. */
  days: string[];
  /** "YYYY-MM" of the month being shown. */
  month: string;
  map: Map<string, Occurrence[]>;
  data: Data;
  todayStr: string;
  selected: string;
  settings: Settings;
  onPickDay: (day: string) => void;
}) {
  const cells = useMemo<Cell[]>(
    () =>
      days.map((day) => {
        const list = map.get(day) ?? [];
        return { day, shown: bySourcePriority(list).slice(0, MAX_BARS), total: list.length };
      }),
    [days, map],
  );
  const headers = weekdayHeaders(settings.week_starts);

  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <div className="grid grid-cols-7 border-b border-line bg-card" aria-hidden>
        {headers.map((h) => (
          <div key={h} className="py-2 text-center text-xs font-bold text-muted">
            {h}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px bg-line">
        {cells.map((c) => (
          <DayCell
            key={c.day}
            cell={c}
            data={data}
            inMonth={c.day.startsWith(month)}
            isToday={c.day === todayStr}
            isSelected={c.day === selected}
            timeFormat={settings.time_format}
            onPickDay={onPickDay}
          />
        ))}
      </div>
    </div>
  );
});

const DayCell = memo(function DayCell({
  cell,
  data,
  inMonth,
  isToday,
  isSelected,
  timeFormat,
  onPickDay,
}: {
  cell: Cell;
  data: Data;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  timeFormat: Settings["time_format"];
  onPickDay: (day: string) => void;
}) {
  const { day, shown, total } = cell;
  const extra = total - shown.length;
  const label = `${fmtDate(day, { year: true })}${isToday ? ", today" : ""}: ${total === 0 ? "nothing planned" : `${total} item${total === 1 ? "" : "s"}`}. Open day.`;
  return (
    <button
      type="button"
      onClick={() => onPickDay(day)}
      aria-label={label}
      aria-current={isToday ? "date" : undefined}
      className={cx(
        "flex min-h-[86px] min-w-0 flex-col items-stretch gap-0.5 bg-paper px-0.5 pt-1 pb-1 text-left transition-colors hover:bg-raised focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:min-h-[116px] md:px-1",
        isSelected && !isToday && "ring-1 ring-accent/60 ring-inset",
      )}
    >
      <span className="flex justify-center md:justify-start md:pl-0.5">
        <span
          className={cx(
            "grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs font-bold",
            isToday ? "bg-accent text-on-accent" : inMonth ? "text-ink" : "text-faint",
          )}
        >
          {parseYmd(day).getDate()}
        </span>
      </span>
      <span aria-hidden className={cx("flex min-w-0 flex-col gap-0.5", !inMonth && "opacity-60")}>
        {shown.map((o) => (
          <span key={o.key} className={blockClass(o, "block truncate rounded-[4px] px-1 text-[10px] leading-4 font-semibold md:text-[11px]")} style={blockStyle(o)}>
            {o.source === "busy" ? (
              <>
                <span className="md:hidden">{busyOwner(o, data)}</span>
                <span className="hidden md:inline">{blockText(o, data)}</span>
              </>
            ) : (
              <>
                {!o.all_day && o.date === day && <span className="mr-1 hidden font-medium text-muted md:inline">{fmtTime(o.start, timeFormat)}</span>}
                {o.title}
              </>
            )}
          </span>
        ))}
        {extra > 0 && <span className="px-1 text-[10px] leading-4 font-bold text-muted md:text-[11px]">+{extra}</span>}
      </span>
    </button>
  );
});
