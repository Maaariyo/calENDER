"use client";

import { Cake, CalendarDays, ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { buildOccurrences, byDay, type AgendaOptions } from "@/lib/agenda";
import { addDays, addMonths, at, dow, fmtDay, fmtDate, fmtMonth, isYmd, monthGrid, parseYmd, startOfWeek, WEEKDAYS_LONG, ymd } from "@/lib/dates";
import { membersOf, myMember } from "@/lib/people";
import { useBusy, useStore } from "@/lib/store";
import type { GEvent, Occurrence } from "@/lib/types";
import { Avatar } from "@/components/Avatars";
import { GroupSwitcher } from "@/components/GroupSwitcher";
import { QuickAdd } from "@/components/QuickAdd";
import { Button, Chip, cx, IconButton } from "@/components/ui";
import { AgendaView } from "./AgendaView";
import { MonthView } from "./MonthView";
import { OccurrenceSheet } from "./OccurrenceSheet";
import { AGENDA_DAYS, CALENDAR_VIEWS, dedupeBusy, hhmm, isCalendarView, rangeTitle, settingsOf, type CalendarView } from "./shared";
import { TimeGrid } from "./TimeGrid";

type Layer = "busy" | "mine" | "milestones";
type Layers = Record<Layer, boolean>;

const LAYERS_KEY = "groupy.calendar.layers";
const DEFAULT_LAYERS: Layers = { busy: true, mine: true, milestones: true };
const LAYER_CHIPS: { id: Layer; label: string; icon: typeof Users }[] = [
  { id: "busy", label: "Busy times", icon: Users },
  { id: "mine", label: "My calendars", icon: CalendarDays },
  { id: "milestones", label: "Milestones", icon: Cake },
];
const HOUR_MS = 3_600_000;

/** Calendar screen: month, week, day and agenda views of everything in scope. URL: ?date=YYYY-MM-DD&view=… */
export function CalendarScreen() {
  const { data, scope, setEditor, now } = useStore();
  const params = useSearchParams();
  const todayStr = ymd(now);

  const dateParam = params.get("date");
  const date = isYmd(dateParam) ? dateParam : todayStr;
  const viewParam = params.get("view");

  // Default view depends on the screen: month on phones, week from md up. Decided once, on mount, so the
  // prerendered page and the first client render agree.
  const [defaultView, setDefaultView] = useState<CalendarView | null>(null);
  useLayoutEffect(() => {
    setDefaultView(window.matchMedia("(min-width: 768px)").matches ? "week" : "month");
  }, []);
  const view: CalendarView | null = isCalendarView(viewParam) ? viewParam : defaultView;

  // Layer toggles, remembered on this device.
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "null") as Partial<Layers> | null;
      if (saved && typeof saved === "object") {
        setLayers({
          busy: saved.busy !== false,
          mine: saved.mine !== false,
          milestones: saved.milestones !== false,
        });
      }
    } catch {
      // Storage blocked or unreadable: keep the defaults.
    }
  }, []);
  const toggleLayer = (id: Layer) => {
    setLayers((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(next));
      } catch {
        // Not remembered, still applied.
      }
      return next;
    });
  };

  // Member filter chips belong to the group in scope; switching scope drops the filter.
  const [filter, setFilter] = useState<{ scope: string; ids: string[] }>({ scope: "all", ids: [] });
  const scopeGroup = data && scope !== "all" && data.groups.some((g) => g.id === scope) ? scope : null;
  const groupMembers = useMemo(() => (data && scopeGroup ? membersOf(data, scopeGroup) : []), [data, scopeGroup]);
  const filterKey = filter.scope === scope ? filter.ids.filter((id) => groupMembers.some((m) => m.id === id)).join(",") : "";
  const me = data && scopeGroup ? myMember(data, scopeGroup) : undefined;
  const toggleMember = (id: string) => {
    const current = filterKey ? filterKey.split(",") : [];
    const ids = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setFilter({ scope, ids: ids.length === groupMembers.length ? [] : ids });
  };

  const settings = useMemo(() => (data ? settingsOf(data) : null), [data]);
  const weekStarts = settings?.week_starts ?? 1;
  const current: CalendarView = view ?? "month";

  // Days the current view covers.
  const range = useMemo(() => {
    if (current === "month") {
      const d = parseYmd(date);
      const days = monthGrid(d.getFullYear(), d.getMonth(), weekStarts);
      return { days, first: days[0], last: days[days.length - 1] };
    }
    if (current === "week") {
      const first = startOfWeek(date, weekStarts);
      const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
      return { days, first, last: days[6] };
    }
    if (current === "day") return { days: [date], first: date, last: date };
    return { days: [] as string[], first: date, last: addDays(date, AGENDA_DAYS - 1) };
  }, [current, date, weekStarts]);

  const from = useMemo(() => parseYmd(range.first), [range.first]);
  const to = useMemo(() => parseYmd(addDays(range.last, 1)), [range.last]);
  const busy = useBusy(from, to);

  const opts = useMemo<AgendaOptions>(() => {
    const members = filterKey ? filterKey.split(",") : [];
    // With a member filter, my own items (Just me, my calendars) show only when I'm one of the chosen people.
    const meIncluded = members.length === 0 || (!!me && members.includes(me.id));
    return {
      groups: scopeGroup ? [scopeGroup] : "all",
      includePersonal: meIncluded,
      includeExternal: layers.mine && meIncluded,
      includeMilestones: layers.milestones,
      includeBusy: layers.busy,
      members: members.length ? members : undefined,
    };
  }, [scopeGroup, filterKey, me, layers]);

  const occurrences = useMemo(() => {
    if (!data) return [];
    const list = buildOccurrences(data, busy, from, to, opts);
    return opts.groups === "all" && opts.includeBusy ? dedupeBusy(list, data) : list;
  }, [data, busy, from, to, opts]);
  const map = useMemo(() => byDay(occurrences, range.first, range.last), [occurrences, range.first, range.last]);

  // URL state. history.replaceState is integrated with the Next.js router (useSearchParams updates) and needs no
  // network round trip, so moving between periods is instant and works offline and inside the apps.
  const go = useCallback(
    (next: { date?: string; view?: CalendarView }) => {
      const q = new URLSearchParams(window.location.search);
      q.set("date", next.date ?? date);
      q.set("view", next.view ?? current);
      // Pass null: Next.js copies its own history state in and syncs useSearchParams (passing its state would skip that).
      window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
    },
    [date, current],
  );

  const step = useCallback(
    (n: number) => {
      const next =
        current === "month" ? addMonths(date, n) : addDays(date, n * (current === "week" ? 7 : current === "day" ? 1 : AGENDA_DAYS));
      go({ date: next });
    },
    [current, date, go],
  );

  // Swipe left/right on phones moves to the next/previous period.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) {
      touch.current = null;
      return;
    }
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!s || !t) return;
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy) && Date.now() - s.t < 800) step(dx < 0 ? 1 : -1);
  };

  const [info, setInfo] = useState<Occurrence | null>(null);
  const onOpen = useCallback(
    (o: Occurrence) => {
      if (o.source === "event" && o.event) setEditor({ kind: "event", event: o.event, date: o.date });
      else setInfo(o);
    },
    [setEditor],
  );
  const onSlot = useCallback(
    (day: string, minutes: number) => {
      const start = at(day, hhmm(minutes));
      const end = new Date(start.getTime() + HOUR_MS);
      setEditor({ kind: "event", draft: { all_day: false, start_at: start.toISOString(), end_at: end.toISOString(), group_id: scopeGroup } });
    },
    [setEditor, scopeGroup],
  );
  const onPickDay = useCallback((day: string) => go({ date: day, view: "day" }), [go]);

  const newEvent = () => {
    const draft: Partial<GEvent> = { all_day: false, group_id: scopeGroup };
    let start: Date;
    if (date === todayStr) {
      start = new Date(now);
      start.setMinutes(0, 0, 0);
      start = new Date(start.getTime() + HOUR_MS);
    } else {
      start = at(date, "09:00");
    }
    draft.start_at = start.toISOString();
    draft.end_at = new Date(start.getTime() + HOUR_MS).toISOString();
    setEditor({ kind: "event", draft });
  };

  const title = useMemo(() => {
    if (current === "month") {
      const d = parseYmd(date);
      return fmtMonth(d.getFullYear(), d.getMonth());
    }
    if (current === "week") return rangeTitle(range.first, range.last);
    if (current === "day") return `${WEEKDAYS_LONG[dow(date)]} ${fmtDate(date, { weekday: false, year: date.slice(0, 4) !== todayStr.slice(0, 4) })}`;
    return date === todayStr ? `Next ${AGENDA_DAYS} days` : rangeTitle(range.first, range.last);
  }, [current, date, range.first, range.last, todayStr]);

  const subtitle = useMemo(() => {
    if (current === "day") {
      const rel = fmtDay(date, todayStr);
      return rel === "Today" || rel === "Tomorrow" || rel === "Yesterday" ? rel : "Calendar";
    }
    if (current === "agenda" && date === todayStr) return rangeTitle(range.first, range.last);
    return "Calendar";
  }, [current, date, todayStr, range.first, range.last]);

  const periodName = current === "month" ? "month" : current === "week" ? "week" : current === "day" ? "day" : `${AGENDA_DAYS} days`;

  if (!data || !settings) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 pt-4 md:px-8 md:pt-8" aria-busy="true">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-raised" />
        <div className="mt-4 h-[60dvh] animate-pulse rounded-2xl border border-line bg-card" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 pb-28 md:px-8 md:pt-8 md:pb-10">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold tracking-wider text-muted uppercase">{subtitle}</p>
          <h1 className="truncate text-xl font-extrabold tracking-tight md:text-2xl" aria-live="polite">
            {title}
          </h1>
        </div>
        <div className="flex shrink-0 items-center">
          <IconButton label={`Previous ${periodName}`} onClick={() => step(-1)}>
            <ChevronLeft size={22} />
          </IconButton>
          <Button variant="ghost" className="px-3" onClick={() => go({ date: todayStr })} disabled={date === todayStr}>
            Today
          </Button>
          <IconButton label={`Next ${periodName}`} onClick={() => step(1)}>
            <ChevronRight size={22} />
          </IconButton>
        </div>
      </header>

      <div className="mb-3 hidden md:block">
        <QuickAdd />
      </div>

      <div className="mb-3 grid grid-cols-4 gap-1 rounded-xl border border-line bg-card p-1 md:inline-grid md:w-auto" role="group" aria-label="Calendar view">
        {CALENDAR_VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={current === v.id}
            onClick={() => go({ view: v.id })}
            className={cx(
              "min-h-10 rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-accent md:min-w-20",
              current === v.id ? "bg-accent text-on-accent" : "text-muted hover:text-ink",
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      <GroupSwitcher className="mb-2" />

      <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Show on the calendar">
        {LAYER_CHIPS.map(({ id, label, icon: Icon }) => (
          <Chip key={id} active={layers[id]} onClick={() => toggleLayer(id)}>
            <Icon size={15} aria-hidden />
            {label}
          </Chip>
        ))}
      </div>

      {scopeGroup && groupMembers.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Show people">
          <Chip active={!filterKey} onClick={() => setFilter({ scope, ids: [] })}>
            Everyone
          </Chip>
          {groupMembers.map((m) => (
            <Chip key={m.id} active={filterKey.split(",").includes(m.id)} color={m.color} onClick={() => toggleMember(m.id)} className="pl-1.5">
              <Avatar member={m} size={22} />
              {m.display_name}
              {m.id === me?.id && <span className="text-xs text-muted">(you)</span>}
            </Chip>
          ))}
        </div>
      )}

      <div className="mt-2" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {view === null ? null : current === "month" ? (
          <MonthView days={range.days} month={date.slice(0, 7)} map={map} data={data} todayStr={todayStr} selected={date} settings={settings} onPickDay={onPickDay} />
        ) : current === "agenda" ? (
          <AgendaView map={map} data={data} todayStr={todayStr} settings={settings} onOpen={onOpen} />
        ) : (
          <TimeGrid days={range.days} map={map} data={data} todayStr={todayStr} now={now} settings={settings} onOpen={onOpen} onSlot={onSlot} onPickDay={onPickDay} />
        )}
      </div>

      <button
        type="button"
        aria-label="New event"
        title="New event"
        onClick={newEvent}
        className="fixed right-4 bottom-[calc(88px+env(safe-area-inset-bottom))] z-[800] grid h-14 w-14 place-items-center rounded-2xl bg-accent text-on-accent shadow-lg shadow-black transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-95 md:right-8 md:bottom-8"
      >
        <Plus size={26} strokeWidth={2.5} aria-hidden />
      </button>

      <OccurrenceSheet occ={info} data={data} todayStr={todayStr} settings={settings} onClose={() => setInfo(null)} />
    </div>
  );
}
