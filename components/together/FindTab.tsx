"use client";

import { CalendarPlus, CalendarSearch, Check, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/Avatars";
import { plural, settingsOf } from "@/components/lists/shared";
import { buttonClass, Button, Card, Chip, cx, EmptyState, Input, SectionLabel } from "@/components/ui";
import { addDays, at, fmtDate, fmtDay, fmtRange, fmtTime, parseYmd, ymd } from "@/lib/dates";
import { findTimes, type FreeSlot } from "@/lib/freetime";
import { groupById, membersOf } from "@/lib/people";
import { useBusy, useData } from "@/lib/store";
import type { Member } from "@/lib/types";
import { busyByMember } from "./busy";

/** label: the chip; long: in sentences ("shorter than 2 hours"); slot: before a noun ("no 2-hour slot"). */
const DURATIONS: readonly { min: number; label: string; long: string; slot: string }[] = [
  { min: 30, label: "30 min", long: "30 minutes", slot: "30-minute" },
  { min: 60, label: "1 h", long: "1 hour", slot: "1-hour" },
  { min: 90, label: "1.5 h", long: "1.5 hours", slot: "90-minute" },
  { min: 120, label: "2 h", long: "2 hours", slot: "2-hour" },
  { min: 180, label: "3 h", long: "3 hours", slot: "3-hour" },
  { min: 240, label: "All evening (4 h)", long: "4 hours", slot: "4-hour" },
];
const RANGES = [7, 14, 30] as const;
/** Busy blocks are fetched for the longest range once, so switching the range needs no new request. */
const MAX_RANGE = 30;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** A time input can't show 24:00; the closest it can is 23:59. */
const forTimeInput = (s: string) => (s === "24:00" ? "23:59" : s.slice(0, 5));

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Together > Find a time: slots when the chosen members of one group are free (or all but one). */
export function FindTab() {
  const { data, scope, now, setEditor } = useData();
  const settings = settingsOf(data);
  const tf = settings.time_format;
  const [picked, setPicked] = useState(() => data.groups[0]?.id ?? "");
  const [chosen, setChosen] = useState<{ groupId: string; ids: string[] } | null>(null);
  const [duration, setDuration] = useState(60);
  const [days, setDays] = useState<number>(14);
  const [dayStart, setDayStart] = useState(() => forTimeInput(settings.day_start));
  const [dayEnd, setDayEnd] = useState(() => forTimeInput(settings.day_end));
  const [allButOne, setAllButOne] = useState(false);

  const scoped = scope !== "all" && data.groups.some((g) => g.id === scope);
  const groupId = scoped ? scope : data.groups.some((g) => g.id === picked) ? picked : (data.groups[0]?.id ?? "");
  const group = groupById(data, groupId);
  const members = useMemo(() => (groupId ? membersOf(data, groupId) : []), [data, groupId]);
  const meId = data.me.user_id;

  // Default: everyone with an account. Managed members (no account) are optional.
  const selectedIds = chosen && chosen.groupId === groupId ? new Set(chosen.ids) : new Set(members.filter((m) => m.user_id !== null).map((m) => m.id));
  const selected = members.filter((m) => selectedIds.has(m.id));
  const selectedKey = selected.map((m) => m.id).join(",");
  const toggleMember = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen({ groupId, ids: [...next] });
  };

  const fromDay = ymd(now);
  const fromDate = useMemo(() => parseYmd(fromDay), [fromDay]);
  const fetchTo = useMemo(() => parseYmd(addDays(fromDay, MAX_RANGE)), [fromDay]);
  const blocks = useBusy(fromDate, fetchTo);

  const windowOk = HHMM.test(dayStart) && HHMM.test(dayEnd) && toMinutes(dayEnd) > toMinutes(dayStart);
  const windowFits = windowOk && toMinutes(dayEnd) - toMinutes(dayStart) >= duration;
  const canAllButOne = selected.length >= 3;
  const minFree = allButOne && canAllButOne ? selected.length - 1 : selected.length;

  const slots = useMemo(() => {
    const ids = selectedKey ? selectedKey.split(",") : [];
    if (!groupId || ids.length === 0 || !windowOk) return [];
    const to = parseYmd(addDays(fromDay, days));
    const busy = busyByMember(data, blocks, groupId, ids, fromDate, to);
    return findTimes({ from: fromDay, days, durationMin: duration, dayStart, dayEnd, members: ids, busyByMember: busy, now, minFree, limit: 12 });
  }, [data, blocks, groupId, selectedKey, fromDay, fromDate, days, duration, dayStart, dayEnd, now, minFree, windowOk]);

  const byDay = useMemo(() => {
    const map = new Map<string, FreeSlot[]>();
    for (const s of [...slots].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const d = ymd(s.start);
      const list = map.get(d);
      if (list) list.push(s);
      else map.set(d, [s]);
    }
    return [...map.entries()];
  }, [slots]);

  if (!group) {
    return (
      <EmptyState
        icon={<Users />}
        title="No groups yet"
        body="Find a time works within a group. Create a group or join one with a link first."
        action={
          <Link href="/groups/" className={buttonClass("primary")}>
            Go to Groups
          </Link>
        }
      />
    );
  }

  const nameOf = (m: Member) => (m.user_id === meId ? "You" : m.display_name);
  const names = (ids: string[]) =>
    ids
      .map((id) => members.find((m) => m.id === id))
      .filter((m): m is Member => !!m)
      .map((m, i) => (i > 0 && m.user_id === meId ? "you" : nameOf(m)));
  const hidden = selected.filter((m) => m.user_id !== null && m.user_id !== meId && m.share_mode === "none");
  const managed = selected.filter((m) => m.user_id === null);

  const plan = (s: FreeSlot) => {
    const everyoneInGroup = members.every((m) => s.free.includes(m.id));
    setEditor({
      kind: "event",
      draft: { group_id: group.id, kind: "plan", title: "", all_day: false, start_at: s.start.toISOString(), end_at: s.end.toISOString(), attendees: everyoneInGroup ? [] : s.free },
    });
  };

  const length = DURATIONS.find((d) => d.min === duration) ?? { min: duration, label: `${duration} min`, long: `${duration} minutes`, slot: `${duration}-minute` };
  const whenFree =
    selected.length === 1
      ? selected[0].user_id === meId
        ? "you're free"
        : `${selected[0].display_name} is free`
      : minFree === selected.length
        ? "everyone is free"
        : `${minFree} of ${selected.length} are free`;
  const longer = RANGES.find((r) => r > days);
  const shorter = [...DURATIONS].reverse().find((d) => d.min < duration);
  const windowText = windowOk ? `${fmtTime(at(fromDay, dayStart), tf)} and ${fmtTime(at(fromDay, dayEnd), tf)}` : "";

  return (
    <div className="grid items-start gap-4 md:grid-cols-2 md:gap-6">
      <Card className="space-y-5 p-4">
        <SectionLabel className="mb-0">Find a time</SectionLabel>

        {scoped ? (
          <p className="text-sm text-muted">
            In{" "}
            <span className="font-bold text-ink">
              {group.emoji ? `${group.emoji} ` : ""}
              {group.name}
            </span>
            . Pick “All groups” above to choose another group.
          </p>
        ) : (
          <fieldset>
            <legend className="mb-1.5 block text-sm font-bold">Group</legend>
            <div className="flex flex-wrap gap-2">
              {data.groups.map((g) => (
                <Chip key={g.id} active={g.id === groupId} color={g.color} onClick={() => setPicked(g.id)} className="min-h-11">
                  <span aria-hidden>{g.emoji || "👥"}</span>
                  {g.name}
                </Chip>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Who</legend>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => (
              <Chip key={m.id} active={selectedIds.has(m.id)} color={m.color} onClick={() => toggleMember(m.id)} className="min-h-11">
                <span aria-hidden>
                  <Avatar member={m} size={22} />
                </span>
                {nameOf(m)}
                {m.user_id === null && <span className="text-xs font-normal text-muted">(no account)</span>}
              </Chip>
            ))}
          </div>
          {(hidden.length > 0 || managed.length > 0) && (
            <p className="mt-2 text-xs text-muted">
              {hidden.length > 0 && `Only group events count for ${joinNames(hidden.map(nameOf))}: ${hidden.length === 1 ? "their calendar is" : "their calendars are"} hidden from this group. `}
              {managed.length > 0 && `Only group events count for ${joinNames(managed.map(nameOf))} (no account).`}
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">How long</legend>
          <div className="flex flex-wrap gap-2">
            {DURATIONS.map((d) => (
              <Chip key={d.min} active={duration === d.min} onClick={() => setDuration(d.min)} className="min-h-11">
                {d.label}
              </Chip>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">When</legend>
          <div className="flex flex-wrap gap-2">
            {RANGES.map((r) => (
              <Chip key={r} active={days === r} onClick={() => setDays(r)} className="min-h-11">
                Next {r} days
              </Chip>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-muted">Between</span>
              <Input type="time" value={dayStart} onChange={(e) => setDayStart(e.target.value.slice(0, 5))} step={900} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-muted">And</span>
              <Input type="time" value={dayEnd} onChange={(e) => setDayEnd(e.target.value.slice(0, 5))} step={900} />
            </label>
          </div>
          {!windowOk && <p className="mt-1 text-xs text-danger">The day has to end after it starts.</p>}
          {windowOk && !windowFits && <p className="mt-1 text-xs text-warn">This window is shorter than {length.long}.</p>}
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-bold">Free</legend>
          <div className="flex flex-wrap gap-2">
            <Chip active={!allButOne || !canAllButOne} onClick={() => setAllButOne(false)} className="min-h-11">
              Everyone
            </Chip>
            <Chip active={allButOne && canAllButOne} disabled={!canAllButOne} onClick={() => setAllButOne(true)} className="min-h-11 disabled:opacity-40">
              All but one
            </Chip>
          </div>
          {!canAllButOne && <p className="mt-1 text-xs text-muted">“All but one” needs 3 or more people.</p>}
        </fieldset>

        <p className="text-xs text-muted">Uses the busy times people share with this group, group events they take part in, and your own events and calendars.</p>
      </Card>

      <section aria-live="polite">
        <SectionLabel>Free times</SectionLabel>
        {selected.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">Pick at least one person.</p>
        ) : byDay.length === 0 ? (
          <Card className="p-4">
            <div className="flex items-start gap-3">
              <CalendarSearch size={22} aria-hidden className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0">
                <p className="font-bold">No times found</p>
                <p className="mt-1 text-sm text-muted">
                  {windowOk ? `No ${length.slot} slot between ${windowText} in the next ${days} days when ${whenFree}.` : "Fix the daily window to search."}
                </p>
              </div>
            </div>
            {windowOk && (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {longer && (
                    <Button variant="secondary" onClick={() => setDays(longer)}>
                      Search {longer} days
                    </Button>
                  )}
                  {shorter && (
                    <Button variant="secondary" onClick={() => setDuration(shorter.min)}>
                      Try {shorter.label}
                    </Button>
                  )}
                  {canAllButOne && !allButOne && (
                    <Button variant="secondary" onClick={() => setAllButOne(true)}>
                      Try “All but one”
                    </Button>
                  )}
                </div>
                <p className="mt-2 text-xs text-muted">A wider daily window can help too.</p>
              </>
            )}
          </Card>
        ) : (
          <div className="space-y-4">
            {byDay.map(([day, list]) => {
              const rel = fmtDay(day, fromDay);
              const dayLabel = rel === "Today" || rel === "Tomorrow" ? `${rel} · ${fmtDate(day)}` : rel;
              return (
                <div key={day}>
                  <h3 className="mb-1.5 text-sm font-bold text-muted">{dayLabel}</h3>
                  <ul className="space-y-2">
                    {list.map((s) => {
                      const everyone = s.free.length === selected.length;
                      const range = fmtRange({ all_day: false, start: s.start, end: s.end }, tf);
                      const freeLabel = everyone ? "Everyone free" : `${s.free.length} of ${selected.length} free · ${joinNames(names(s.busy))} busy`;
                      return (
                        <li key={s.start.getTime()}>
                          <button
                            type="button"
                            onClick={() => plan(s)}
                            className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-card px-3 py-2.5 text-left transition-colors hover:border-muted/60 focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="sr-only">{dayLabel}, </span>
                              <span className="block font-bold">{range}</span>
                              <span className={cx("mt-0.5 flex items-center gap-1 text-sm", everyone ? "text-ok" : "text-muted")}>
                                {everyone && <Check size={14} aria-hidden />}
                                <span className="min-w-0">{freeLabel}</span>
                              </span>
                              <span className="sr-only">. Start a plan at this time.</span>
                            </span>
                            <CalendarPlus size={20} aria-hidden className="shrink-0 text-accent" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            <p className="text-xs text-muted">
              Showing {plural(slots.length, "time")}. Tap one to start a plan with the people who are free.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
