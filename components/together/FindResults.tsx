"use client";

import { CalendarPlus, Check, Sparkles } from "lucide-react";
import { useId, useMemo } from "react";
import { AvatarStack } from "@/components/Avatars";
import { plural } from "@/components/lists/shared";
import { Button, cx } from "@/components/ui";
import { fmtDate, fmtDay, fmtRange, MONTHS_LONG, parseYmd, WEEKDAYS_LONG, ymd } from "@/lib/dates";
import type { FreeSlot } from "@/lib/freetime";
import type { Member, Settings } from "@/lib/types";

/** "Asha", "Asha and Dev", "Asha, Dev and you". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export interface SlotContext {
  /** The people searched for (free + busy of every slot), in group order. */
  people: Member[];
  meId: string;
  tf: Settings["time_format"];
  /** Today, "YYYY-MM-DD". */
  today: string;
}

/** Heading text: "Tomorrow · Wed 16 Dec", or "Fri 18 Dec" (with the year when not this year). */
export function dayHeading(day: string, today: string): string {
  const rel = fmtDay(day, today);
  return rel === "Today" || rel === "Tomorrow" ? `${rel} · ${fmtDate(day)}` : rel;
}

/** Spoken day: "Tomorrow, Wednesday 16 December", "Friday 18 December". */
function spokenDay(day: string, today: string): string {
  const d = parseYmd(day);
  const year = day.slice(0, 4) !== today.slice(0, 4) ? ` ${d.getFullYear()}` : "";
  const full = `${WEEKDAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}${year}`;
  const rel = fmtDay(day, today);
  return rel === "Today" || rel === "Tomorrow" ? `${rel}, ${full}` : full;
}

const rangeOf = (s: FreeSlot, tf: Settings["time_format"]) => fmtRange({ all_day: false, start: s.start, end: s.end }, tf);
/** "6–7 pm" → "6 to 7 pm"; "11 am – 1 pm" → "11 am to 1 pm". */
const spokenRange = (range: string) => range.replace(/\s*–\s*/g, " to ");

function membersFor(ids: string[], people: Member[]): Member[] {
  return ids.map((id) => people.find((m) => m.id === id)).filter((m): m is Member => !!m);
}

/** Names for a sentence: "You" first, "you" later. */
function namesFor(ids: string[], ctx: SlotContext): string[] {
  return membersFor(ids, ctx.people).map((m, i) => (m.user_id === ctx.meId ? (i === 0 ? "You" : "you") : m.display_name));
}

/** "Dev is busy", "You're busy", "Dev and Ira are busy". */
function busyText(s: FreeSlot, ctx: SlotContext): string {
  const names = namesFor(s.busy, ctx);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0] === "You" ? "You're busy" : `${names[0]} is busy`;
  return `${joinNames(names)} are busy`;
}

interface Who {
  everyone: boolean;
  free: number;
  total: number;
  /** "Everyone free", "5 of 6 free", "You're free", "Asha is free". */
  label: string;
  /** Lower-case form for the middle of a sentence. */
  spoken: string;
  busy: string;
}

function whoOf(s: FreeSlot, ctx: SlotContext): Who {
  const free = s.free.length;
  const total = s.free.length + s.busy.length;
  const everyone = s.busy.length === 0;
  const busy = busyText(s, ctx);
  if (total === 1) {
    const solo = membersFor(s.free, ctx.people)[0];
    const label = !solo || solo.user_id === ctx.meId ? "You're free" : `${solo.display_name} is free`;
    return { everyone, free, total, label, spoken: label === "You're free" ? "you're free" : label, busy };
  }
  if (everyone) return { everyone, free, total, label: "Everyone free", spoken: "everyone free", busy };
  const busyMid = busy.startsWith("You're") ? `you're${busy.slice(6)}` : busy;
  return { everyone, free, total, label: `${free} of ${total} free`, spoken: `${free} of ${total} free, ${busyMid}`, busy };
}

/** "Wednesday 16 December, 6 to 7 pm, everyone free". Used for chip labels and the screen-reader summary. */
export function slotSpeech(s: FreeSlot, ctx: SlotContext): string {
  return `${spokenDay(ymd(s.start), ctx.today)}, ${spokenRange(rangeOf(s, ctx.tf))}, ${whoOf(s, ctx).spoken}`;
}

/**
 * Find a time results: the best slot as a large card (findTimes ranks best first: most people free, then
 * earliest), then every other slot as compact time chips grouped by day. Every slot opens the same plan draft.
 */
export function FindResults({ slots, onPlan, ...ctx }: SlotContext & { slots: FreeSlot[]; onPlan: (s: FreeSlot) => void }) {
  const bestId = useId();
  const moreId = useId();
  const hintId = useId();
  const best = slots[0];

  // Every slot but the best one, by day in time order.
  const byDay = useMemo(() => {
    const map = new Map<string, FreeSlot[]>();
    for (const s of slots.slice(1).sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const d = ymd(s.start);
      const list = map.get(d);
      if (list) list.push(s);
      else map.set(d, [s]);
    }
    return [...map.entries()];
  }, [slots]);

  if (!best) return null;
  const who = whoOf(best, ctx);
  const freeMembers = membersFor(best.free, ctx.people);
  const freeNames = joinNames(namesFor(best.free, ctx));
  const why =
    who.total === 1 ? "The earliest free time." : who.everyone ? "The earliest time everyone is free." : `No time suits everyone. This is the earliest when ${who.free} of ${who.total} are free.`;
  const anyPartial = slots.some((s, i) => i > 0 && s.busy.length > 0);
  const total = who.total;

  return (
    <div className="space-y-5">
      <section aria-labelledby={bestId} className="rounded-2xl border border-accent/50 bg-card p-4">
        <h3 id={bestId} className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent">
          <Sparkles size={14} aria-hidden />
          Best time
        </h3>
        <p className="mt-3 text-sm font-bold text-muted">{dayHeading(ymd(best.start), ctx.today)}</p>
        <p className="text-3xl font-extrabold tracking-tight">{rangeOf(best, ctx.tf)}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span aria-hidden>
            <AvatarStack members={freeMembers} size={28} />
          </span>
          <span className={cx("flex items-center gap-1 text-sm font-bold", who.everyone ? "text-ok" : "text-warn")}>
            {who.everyone && <Check size={16} aria-hidden />}
            {who.label}
          </span>
        </div>
        {who.total > 1 && (
          <p className="mt-1.5 text-sm text-muted">
            {freeNames}
            {who.busy && ` · ${who.busy}`}
          </p>
        )}
        <p className="mt-1 text-xs text-muted">{why}</p>
        <Button onClick={() => onPlan(best)} aria-label={`Plan it: ${slotSpeech(best, ctx)}`} className="mt-4 w-full sm:w-auto">
          <CalendarPlus size={18} aria-hidden />
          Plan it
        </Button>
      </section>

      {byDay.length > 0 && (
        <section aria-labelledby={moreId}>
          <h3 id={moreId} className="mb-2 text-xs font-bold uppercase tracking-wider text-muted">
            More times
          </h3>
          <div className="space-y-3">
            {byDay.map(([day, list]) => (
              <div key={day}>
                <h4 className="mb-1.5 text-sm font-bold text-muted">{dayHeading(day, ctx.today)}</h4>
                <ul className="flex flex-wrap gap-1.5">
                  {list.map((s) => {
                    const w = whoOf(s, ctx);
                    return (
                      <li key={s.start.getTime()}>
                        <button
                          type="button"
                          onClick={() => onPlan(s)}
                          aria-label={slotSpeech(s, ctx)}
                          aria-describedby={hintId}
                          title={w.everyone ? w.label : `${w.label} · ${w.busy}`}
                          className={cx(
                            "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border bg-card px-2.5 py-2 text-sm font-bold whitespace-nowrap text-ink transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                            w.everyone ? "border-ok" : "border-warn",
                          )}
                        >
                          {w.everyone && <Check size={14} aria-hidden className="text-ok" />}
                          {w.everyone ? (
                            rangeOf(s, ctx.tf)
                          ) : (
                            // Partial: say who is busy on the chip itself (SPEC: "5 of 6 free · Dev busy"), not only in a tooltip.
                            <span aria-hidden className="flex flex-col items-start leading-tight">
                              <span>
                                {rangeOf(s, ctx.tf)} <span className="text-xs font-extrabold text-warn">{w.free}/{w.total}</span>
                              </span>
                              <span className="max-w-40 truncate text-xs font-semibold text-muted">{w.busy}</span>
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="space-y-1 text-xs text-muted">
        {anyPartial && (
          <p aria-hidden className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <Check size={12} className="text-ok" />
              everyone free
            </span>
            <span>
              <span className="font-extrabold text-warn">
                {total - 1}/{total}
              </span>{" "}
              = {total - 1} of {total} free
            </span>
          </p>
        )}
        <p>
          Showing {plural(slots.length, "time")}, best first. <span id={hintId}>Tap one to start a plan with the people who are free.</span>
        </p>
      </div>
    </div>
  );
}
