"use client";

import { CalendarClock, Check, ChevronRight, Link2, MapPin, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AvatarStack } from "@/components/Avatars";
import { GroupSwitcher } from "@/components/GroupSwitcher";
import { QuickAdd } from "@/components/QuickAdd";
import { Sheet } from "@/components/Sheet";
import { joinHref, tokenFromInput } from "@/components/shell/pendingJoin";
import { Button, buttonClass, Card, cx, Dot, Input, PageHeader, Ring, SectionLabel } from "@/components/ui";
import { buildOccurrences, byDay, type AgendaOptions } from "@/lib/agenda";
import { addDays, diffDays, fmtDate, fmtDay, fmtRange, fmtTime, MONTHS_LONG, parseYmd, relative, WEEKDAYS_LONG, ymd } from "@/lib/dates";
import { goalProgress } from "@/lib/goals";
import { countdownLabel, milestoneLabel, nextOccurrence } from "@/lib/milestones";
import { attendeesOf, displayName, groupById, isMine } from "@/lib/people";
import { useData } from "@/lib/store";
import type { Data, Goal, GEvent, ListItem, Milestone, Occurrence } from "@/lib/types";

const MILESTONE_EMOJI: Record<Milestone["kind"], string> = { birthday: "🎂", anniversary: "💞", other: "⭐" };

function greeting(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 22) return "Good evening";
  return "Hi";
}

/** Things on Home that are mine: my own and group events I take part in, and my connected calendars. */
function mine(data: Data, o: Occurrence): boolean {
  if (o.source === "external") return true;
  return o.source === "event" && !!o.event && isMine(data, o.event);
}

/** Where an occurrence comes from, in words: "💜 Us", "Just me", or the connected calendar's name. */
function originLabel(data: Data, o: Occurrence): string {
  if (o.source === "external") {
    const src = data.sources.find((s) => s.id === o.external?.source_id);
    return src ? src.name : "Connected calendar";
  }
  const g = groupById(data, o.group_id);
  return g ? `${g.emoji || "👥"} ${g.name}` : "Just me";
}

export default function HomePage() {
  const { data, now, scope, setEditor } = useData();
  const settings = data.me.profile.settings;
  const today = ymd(now);
  const [info, setInfo] = useState<Occurrence | null>(null);

  const scopeIds = useMemo(() => (scope === "all" ? data.groups.map((g) => g.id) : data.groups.some((g) => g.id === scope) ? [scope] : []), [data.groups, scope]);

  // One pass over the next month feeds "Next up", today and the next 7 days.
  const occ = useMemo(() => {
    const opts: AgendaOptions = { groups: scope === "all" ? "all" : [scope], includePersonal: true, includeExternal: true, includeMilestones: false, includeBusy: false };
    return buildOccurrences(data, [], parseYmd(today), parseYmd(addDays(today, 31)), opts);
  }, [data, today, scope]);
  const days = useMemo(() => byDay(occ, today, addDays(today, 7)), [occ, today]);

  const nowMs = now.getTime();
  // A timed event today comes first; otherwise an all-day one covering today or tomorrow (a trip, rent due) beats
  // a timed event days away; otherwise whichever is next.
  const byStart = (a: Occurrence, b: Occurrence) => a.start.getTime() - b.start.getTime();
  const nextTimed = occ.filter((o) => mine(data, o) && !o.all_day && o.end.getTime() > nowMs).sort(byStart)[0];
  const nextAllDay = occ.filter((o) => mine(data, o) && o.all_day && o.end.getTime() > nowMs).sort(byStart)[0];
  const nextUp =
    nextTimed && ymd(nextTimed.start) <= today ? nextTimed : nextAllDay && nextAllDay.date <= addDays(today, 1) ? nextAllDay : (nextTimed ?? nextAllDay);

  const open = (o: Occurrence) => {
    if (o.source === "event" && o.event) setEditor({ kind: "event", event: o.event, date: o.date });
    else setInfo(o);
  };

  const first = displayName(data).split(/\s+/)[0];
  const dateLine = `${WEEKDAYS_LONG[now.getDay()]}, ${now.getDate()} ${MONTHS_LONG[now.getMonth()]}`;
  const noGroups = data.groups.length === 0;

  return (
    <>
      <PageHeader title={`${greeting(now)}, ${first}`} subtitle={dateLine} />
      <div className="space-y-4">
        {noGroups && <Welcome />}
        <GroupSwitcher />
        <QuickAdd />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <NextUp occ={nextUp} now={now} today={today} onOpen={open} />
          <TodayAgenda list={days.get(today) ?? []} now={now} onOpen={open} />
          <NextDays days={days} today={today} />
        </div>
        <div className="min-w-0 space-y-6">
          <MyItems scopeIds={scopeIds} today={today} />
          <Milestones scopeIds={scopeIds} today={today} />
          <Goals scopeIds={scopeIds} />
        </div>
      </div>

      <Sheet open={info !== null} onClose={() => setInfo(null)} title={info?.title ?? ""}>
        {info && (
          <div className="space-y-3 px-5 pb-6 text-sm">
            <p className="font-semibold">
              {fmtDay(info.date, today)} · {fmtRange(info, settings.time_format)}
            </p>
            <p className="text-muted">
              From your connected calendar <b className="text-ink">{originLabel(data, info)}</b>. Your groups see it as your share mode in each group allows
              (details, busy only, or hidden).
            </p>
            <Link href="/settings/" className="inline-flex min-h-11 items-center font-bold text-accent underline" onClick={() => setInfo(null)}>
              Manage connected calendars
            </Link>
          </div>
        )}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------

function Welcome() {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = tokenFromInput(link);
    if (!token) return setError("That doesn't look like a Groupy invite. Paste the whole link someone sent you.");
    setJoining(false);
    router.push(joinHref(token));
  };
  return (
    <Card className="overflow-hidden">
      <div className="bg-[radial-gradient(120%_100%_at_0%_0%,color-mix(in_srgb,var(--color-accent)_22%,transparent),transparent_60%)] p-5">
        <h2 className="text-lg font-extrabold">Welcome to Groupy</h2>
        <p className="mt-1 max-w-prose text-sm text-muted">
          One calendar for your people: 2 to 6 per group, and as many groups as you like. Plans, shared lists, hangout goals and birthdays, all in one place. Start a
          group and invite your people, or join one with the link someone sent you.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/groups/" className={buttonClass("primary")}>
            <Plus size={16} aria-hidden /> Create a group
          </Link>
          <Button variant="secondary" onClick={() => setJoining(true)}>
            <Link2 size={16} aria-hidden /> Join with a link
          </Button>
        </div>
      </div>
      <Sheet open={joining} onClose={() => setJoining(false)} title="Join with a link">
        <form onSubmit={submit} className="space-y-3 px-5 pb-6">
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold">Invite link or code</span>
            <Input
              autoFocus
              value={link}
              maxLength={500}
              placeholder="https://…/groups/?join=…"
              onChange={(e) => {
                setLink(e.target.value);
                setError(null);
              }}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={!link.trim()}>
            See the invite
          </Button>
        </form>
      </Sheet>
    </Card>
  );
}

function NextUp({ occ, now, today, onOpen }: { occ: Occurrence | undefined; now: Date; today: string; onOpen: (o: Occurrence) => void }) {
  const { data } = useData();
  const f = data.me.profile.settings.time_format;
  if (!occ) {
    return (
      <section aria-labelledby="next-up">
        <SectionLabel>
          <span id="next-up">Next up</span>
        </SectionLabel>
        <Card className="flex items-center gap-3 p-4 text-sm text-muted">
          <CalendarClock size={20} aria-hidden className="shrink-0" />
          Nothing coming up in the next month. Add a plan above.
        </Card>
      </section>
    );
  }
  const live = !occ.all_day && occ.start.getTime() <= now.getTime();
  const countdown = occ.all_day ? countdownLabel(diffDays(today, occ.date < today ? today : occ.date)) : live ? `Now · until ${fmtTime(occ.end, f)}` : relative(now, occ.start);
  const people = occ.event ? attendeesOf(data, occ.event) : [];
  const body = (
    <>
      <span className="w-1.5 self-stretch rounded-full" style={{ background: occ.color }} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className={cx("block text-xs font-extrabold tracking-wide uppercase", live ? "text-ok" : "text-accent")}>{countdown}</span>
        <span className="mt-0.5 block truncate text-lg font-extrabold">{occ.title}</span>
        <span className="block truncate text-sm text-muted">
          {fmtDay(occ.date, today)} · {fmtRange(occ, f)} · {originLabel(data, occ)}
        </span>
        {occ.event?.location && (
          <span className="mt-1 flex items-center gap-1 truncate text-sm text-muted">
            <MapPin size={14} aria-hidden className="shrink-0" /> {occ.event.location}
          </span>
        )}
      </span>
      {people.length > 0 && <AvatarStack members={people} size={26} max={4} />}
      <ChevronRight size={18} aria-hidden className="shrink-0 text-muted" />
    </>
  );
  return (
    <section aria-labelledby="next-up">
      <SectionLabel>
        <span id="next-up">Next up</span>
      </SectionLabel>
      <button
        type="button"
        onClick={() => onOpen(occ)}
        className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card p-4 text-left hover:border-muted/50 focus-visible:outline-2 focus-visible:outline-accent"
      >
        {body}
      </button>
    </section>
  );
}

function OccRow({ o, now, onOpen }: { o: Occurrence; now: Date; onOpen: (o: Occurrence) => void }) {
  const { data } = useData();
  const f = data.me.profile.settings.time_format;
  const ended = o.end.getTime() <= now.getTime();
  const people = o.event ? attendeesOf(data, o.event) : [];
  const allEveryone = o.event?.group_id && o.event.attendees.length === 0;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(o)}
        className={cx("flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-raised/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent", ended && "opacity-60")}
      >
        <span className={cx("w-1 self-stretch rounded-full", o.source === "external" && "opacity-70")} style={{ background: o.color }} aria-hidden />
        <span className="w-20 shrink-0 text-xs font-bold text-muted">{o.all_day ? "All day" : fmtRange(o, f)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">
            {o.title}
            {ended && <span className="sr-only"> (ended)</span>}
          </span>
          <span className="block truncate text-xs text-muted">
            {originLabel(data, o)}
            {o.event?.kind === "plan" && " · Plan"}
            {allEveryone && " · Everyone"}
          </span>
        </span>
        {people.length > 0 && !allEveryone && <AvatarStack members={people} size={22} max={3} />}
      </button>
    </li>
  );
}

function TodayAgenda({ list, now, onOpen }: { list: Occurrence[]; now: Date; onOpen: (o: Occurrence) => void }) {
  const today = ymd(now);
  return (
    <section aria-labelledby="today">
      <div className="mb-2 flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">
          <span id="today">Today</span>
        </SectionLabel>
        <Link href={`/calendar/?date=${today}&view=day`} className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-accent">
          Open day <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      <Card className="overflow-hidden">
        {list.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted">Nothing planned today.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((o) => (
              <OccRow key={o.key} o={o} now={now} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function NextDays({ days, today }: { days: Map<string, Occurrence[]>; today: string }) {
  const { data } = useData();
  const f = data.me.profile.settings.time_format;
  const list = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  return (
    <section aria-labelledby="next-days">
      <div className="mb-2 flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">
          <span id="next-days">Next 7 days</span>
        </SectionLabel>
        <Link href={`/calendar/?date=${addDays(today, 1)}&view=agenda`} className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-accent">
          Agenda <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {list.map((d) => {
            const items = days.get(d) ?? [];
            const shown = items.slice(0, 3);
            return (
              <li key={d}>
                <Link
                  href={`/calendar/?date=${d}&view=day`}
                  className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-raised/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="w-24 shrink-0 text-sm font-bold">{fmtDay(d, today)}</span>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                    {items.length === 0 && <span className="text-xs text-muted">Free</span>}
                    {shown.map((o) => (
                      <span key={o.key} className="flex min-w-0 max-w-full items-center gap-1.5 text-xs">
                        <Dot color={o.color} />
                        <span className="shrink-0 text-muted">{o.all_day ? "All day" : fmtTime(o.start, f)}</span>
                        <span className="truncate font-semibold">{o.title}</span>
                      </span>
                    ))}
                    {items.length > shown.length && <span className="text-xs font-bold text-muted">+{items.length - shown.length} more</span>}
                  </span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-muted" />
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

function SideSection({ id, title, href, linkLabel, children }: { id: string; title: string; href: string; linkLabel: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <SectionLabel className="mb-0">
          <span id={id}>{title}</span>
        </SectionLabel>
        <Link href={href} className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-accent">
          {linkLabel} <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      {children}
    </section>
  );
}

function MyItems({ scopeIds, today }: { scopeIds: string[]; today: string }) {
  const { data, run, toast } = useData();
  const latest = useRef(data);
  latest.current = data;
  const myIds = new Set(data.members.filter((m) => m.user_id === data.me.user_id).map((m) => m.id));
  const until = addDays(today, 7);
  const items = data.items
    .filter((i) => !i.done && i.assignee && myIds.has(i.assignee) && i.due_date && i.due_date <= until && scopeIds.includes(i.group_id))
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.text.localeCompare(b.text));
  if (items.length === 0) return null;

  const tick = async (item: ListItem) => {
    const ok = await run((r) => r.update("list_items", item, { done: true, done_by: item.assignee, done_at: new Date().toISOString() }));
    if (!ok) return;
    toast(`Done: ${item.text}`, "info", {
      label: "Undo",
      run: () => {
        const fresh = latest.current.items.find((x) => x.id === item.id);
        if (fresh?.done) void run((r) => r.update("list_items", fresh, { done: false, done_by: null, done_at: null }));
      },
    });
  };

  return (
    <SideSection id="my-items" title="On your plate" href="/lists/" linkLabel="Lists">
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {items.map((item) => {
            const list = data.lists.find((l) => l.id === item.list_id);
            const due = item.due_date as string;
            const late = due < today;
            const dueText = late ? `Overdue · ${fmtDate(due)}` : due === today ? "Due today" : `Due ${fmtDay(due, today)}`;
            return (
              <li key={item.id} className="flex items-center gap-2 pr-2">
                <button
                  type="button"
                  onClick={() => void tick(item)}
                  aria-label={`Mark "${item.text}" done`}
                  className="grid h-12 w-12 shrink-0 place-items-center rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-md border-2 border-muted text-transparent hover:border-accent hover:text-accent">
                    <Check size={14} strokeWidth={3} aria-hidden />
                  </span>
                </button>
                <Link href={`/lists/?id=${encodeURIComponent(item.list_id)}`} className="flex min-h-12 min-w-0 flex-1 flex-col justify-center py-1.5">
                  <span className="truncate text-sm font-bold">
                    {item.text}
                    {item.qty && <span className="font-semibold text-muted"> · {item.qty}</span>}
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-xs">
                    <span className={cx("shrink-0 font-bold", late ? "text-danger" : due === today ? "text-warn" : "text-muted")}>{dueText}</span>
                    {list && (
                      <span className="truncate text-muted">
                        {list.emoji} {list.name}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </SideSection>
  );
}

function Milestones({ scopeIds, today }: { scopeIds: string[]; today: string }) {
  const { data } = useData();
  const upcoming = data.milestones
    .filter((m) => scopeIds.includes(m.group_id))
    .map((m) => ({ m, next: nextOccurrence(m, today) }))
    .filter((x) => x.next.date !== "")
    .sort((a, b) => a.next.daysAway - b.next.daysAway || a.m.title.localeCompare(b.m.title))
    .slice(0, 3);
  if (upcoming.length === 0) return null;
  return (
    <SideSection id="milestones" title="Coming up" href="/together/?tab=milestones" linkLabel="Milestones">
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {upcoming.map(({ m, next }) => {
            const g = groupById(data, m.group_id);
            return (
              <li key={m.id} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-raised text-xl" aria-hidden>
                  {MILESTONE_EMOJI[m.kind]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{milestoneLabel(m, data, next.years)}</span>
                  <span className="block truncate text-xs text-muted">
                    {fmtDate(next.date)}
                    {g && ` · ${g.emoji || "👥"} ${g.name}`}
                  </span>
                </span>
                <span className={cx("shrink-0 text-xs font-extrabold", next.daysAway <= 1 ? "text-accent" : "text-muted")}>{countdownLabel(next.daysAway)}</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </SideSection>
  );
}

/** A Plan for a goal: this evening at 7 (tomorrow if it's already late), two hours. */
function planDraft(goal: Goal, data: Data, now: Date): Partial<GEvent> {
  const day = now.getHours() < 18 ? ymd(now) : addDays(ymd(now), 1);
  const start = parseYmd(day);
  start.setHours(19, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60_000);
  return {
    group_id: goal.group_id,
    title: goal.title,
    notes: "",
    location: "",
    all_day: false,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    repeat: "none",
    repeat_until: null,
    skip_dates: [],
    attendees: [],
    kind: "plan",
    goal_id: goal.id,
    reminders: [...data.me.profile.settings.default_reminders].slice(0, 5),
  };
}

function Goals({ scopeIds }: { scopeIds: string[] }) {
  const { data, now, setEditor } = useData();
  const goals = data.goals.filter((g) => g.active && scopeIds.includes(g.group_id));
  if (goals.length === 0) return null;
  return (
    <SideSection id="goals" title="Hangout goals" href="/together/?tab=goals" linkLabel="Goals">
      <div className="space-y-2">
        {goals.map((goal) => {
          const p = goalProgress(goal, data, now);
          const g = groupById(data, goal.group_id);
          return (
            <Card key={goal.id} className="flex items-center gap-3 p-3">
              <Ring value={p.ratio} size={48} color={g?.color}>
                {p.planned}/{p.target}
              </Ring>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">
                  {goal.emoji && <span aria-hidden>{goal.emoji} </span>}
                  {goal.title}
                </div>
                <div className={cx("truncate text-xs", p.planned >= p.target ? "font-bold text-ok" : "text-muted")}>{p.label}</div>
                <div className="truncate text-xs text-muted">
                  {p.range.label}
                  {g && ` · ${g.name}`}
                </div>
              </div>
              <Button variant="secondary" className="shrink-0 px-3" onClick={() => setEditor({ kind: "event", draft: planDraft(goal, data, new Date()) })}>
                Plan one
              </Button>
            </Card>
          );
        })}
      </div>
    </SideSection>
  );
}
