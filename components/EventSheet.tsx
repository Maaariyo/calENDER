"use client";

import { AlertTriangle, Bell, CalendarPlus, Clock, Lock, MapPin, Pencil, Repeat as RepeatIcon, StickyNote, Target, Trash2, UserRound, Users } from "lucide-react";
import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { buildIcs } from "@/lib/ics";
import { isNative } from "@/lib/native";
import { firstInstance, instances, repeatLabel, type Instance } from "@/lib/recur";
import {
  addDays,
  at,
  diffDays,
  fmtDay,
  fmtRange,
  isoToLocalInput,
  isYmd,
  localInputToIso,
  minutesLabel,
  parseYmd,
  REMINDER_CHOICES,
  ymd,
} from "@/lib/dates";
import { attendeesOf, eventColor, groupById, membersOf } from "@/lib/people";
import { useData, useStore, type Editor } from "@/lib/store";
import { DEFAULT_SETTINGS, type Data, type EventKind, type GEvent, type Repeat, type Settings } from "@/lib/types";
import { Avatar } from "./Avatars";
import { Sheet } from "./Sheet";
import { Button, Chip, cx, Dot, Field, Input, Select, Textarea, Toggle } from "./ui";

type EventEditor = Extract<NonNullable<Editor>, { kind: "event" }>;

const FORM_ID = "groupy-event-form";
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_REMINDERS = 5;
const MAX_REMINDER_MINUTES = 40_320;
const LIMITS = { title: 120, notes: 2000, location: 200 } as const;

const REPEAT_OPTIONS: { value: Repeat; label: string }[] = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];
const REPEATS = new Set<Repeat>(REPEAT_OPTIONS.map((o) => o.value));

// Each opening of the sheet (each editor object) gets its own form state.
const editorIds = new WeakMap<object, number>();
let lastEditorId = 0;
function editorKey(e: EventEditor): number {
  let id = editorIds.get(e);
  if (id === undefined) {
    id = ++lastEditorId;
    editorIds.set(e, id);
  }
  return id;
}

/** Global event viewer/editor, driven by store.editor. Mounted once by AppShell; renders nothing when closed. */
export function EventSheet() {
  const { editor, data } = useStore();
  if (!editor || editor.kind !== "event" || !data) return null;
  return <EventSheetBody key={editorKey(editor)} editor={editor} />;
}

function EventSheetBody({ editor }: { editor: EventEditor }) {
  const { data, run, setEditor, now } = useData();
  // Always show and save against the latest loaded copy of the event.
  const live = editor.event ? data.events.find((e) => e.id === editor.event!.id) : undefined;
  const [mode, setMode] = useState<"view" | "edit">(editor.event && !editor.edit ? "view" : "edit");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const close = () => setEditor(null);

  if (editor.event && !live) {
    if (deleting) return null;
    return (
      <Sheet open onClose={close} title="Event">
        <p className="px-5 pb-6 text-sm text-muted">This event was deleted, or you can no longer see it.</p>
      </Sheet>
    );
  }

  const repeating = !!live && live.repeat !== "none";
  const tapped = live ? tappedInstance(live, editor.date) : null;

  const remove = async () => {
    if (!live) return;
    setBusy(true);
    setDeleting(true);
    const ok = await run((r) => r.remove("events", live.id), repeating ? "Deleted every date" : "Event deleted");
    setBusy(false);
    if (ok) close();
    else setDeleting(false);
  };

  const skip = async () => {
    if (!live || !tapped) return;
    setBusy(true);
    const skip_dates = [...new Set([...live.skip_dates, tapped.date])].sort();
    const ok = await run((r) => r.update("events", live, { skip_dates }), `Skipped ${fmtDay(tapped.date, ymd(now))}`);
    setBusy(false);
    if (ok) close();
  };

  if (mode === "view" && live) {
    const group = groupById(data, live.group_id);
    const footer = confirmDelete ? (
      <div>
        <p className="mb-2 text-sm">
          <span className="font-bold">{repeating ? `Delete every date of “${live.title}”?` : `Delete “${live.title}”?`}</span>{" "}
          <span className="text-muted">
            {group ? `It's removed for everyone in ${group.name}.` : "This can't be undone."}
            {repeating && tapped ? " To drop only this date, use Skip this date." : ""}
          </span>
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>
            Keep it
          </Button>
          <Button variant="danger" className="flex-1" onClick={() => void remove()} disabled={busy}>
            <Trash2 size={16} aria-hidden />
            {repeating ? "Delete every date" : "Delete"}
          </Button>
        </div>
      </div>
    ) : (
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => setMode("edit")} disabled={busy}>
          <Pencil size={16} aria-hidden />
          Edit
        </Button>
        <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
          <Trash2 size={16} aria-hidden />
          {repeating ? "Delete every date" : "Delete"}
        </Button>
      </div>
    );
    return (
      <Sheet open onClose={close} title={live.kind === "plan" ? "Plan" : "Event"} footer={footer}>
        <EventDetails event={live} tapped={tapped} busy={busy} onSkip={() => void skip()} />
      </Sheet>
    );
  }

  const leaveEdit = () => {
    if (live && !editor.edit) setMode("view");
    else close();
  };
  return (
    <Sheet
      open
      onClose={close}
      title={live ? "Edit event" : "New event"}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={leaveEdit} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} className="flex-1" disabled={busy}>
            {busy ? "Saving…" : live ? "Save" : "Add event"}
          </Button>
        </div>
      }
    >
      <EventForm event={live} draft={editor.draft} date={editor.date} onBusy={setBusy} onSaved={leaveEdit} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------
// View mode

/** The instance the user tapped (for "Skip this date"), if `date` is one of the event's dates. */
function tappedInstance(e: GEvent, date: string | undefined): Instance | null {
  if (!date || !isYmd(date)) return null;
  return instances(e, parseYmd(date), parseYmd(addDays(date, 1)), 50).find((i) => i.date === date) ?? null;
}

/** What to show as "when": the tapped date, else the next upcoming date of a repeating event, else the first. */
function shownInstance(e: GEvent, tapped: Instance | null, now: Date): Instance {
  if (tapped) return tapped;
  if (e.repeat !== "none") {
    const next = instances(e, now, new Date(now.getTime() + 400 * DAY_MS), 1)[0];
    if (next) return next;
  }
  return firstInstance(e);
}

function EventDetails({ event, tapped, busy, onSkip }: { event: GEvent; tapped: Instance | null; busy: boolean; onSkip: () => void }) {
  const { data, now } = useData();
  const settings = settingsOf(data);
  const f = settings.time_format;
  const todayStr = ymd(now);
  const [native] = useState(() => isNative());
  const group = groupById(data, event.group_id);
  const people = attendeesOf(data, event);
  const goal = event.goal_id ? data.goals.find((g) => g.id === event.goal_id) : undefined;
  const inst = shownInstance(event, tapped, now);
  const valid = !Number.isNaN(inst.start.getTime()) && !Number.isNaN(inst.end.getTime());
  const multiDayAllDay = event.all_day && valid && diffDays(ymd(inst.start), ymd(inst.end)) > 1;
  const when = !valid ? "Date not set" : multiDayAllDay ? fmtRange(inst, f) : `${fmtDay(inst.date, todayStr)} · ${fmtRange(inst, f)}`;
  const repeat = repeatLabel(event);
  const skipped = event.repeat !== "none" ? event.skip_dates.length : 0;
  const reminders = [...event.reminders].sort((a, b) => a - b);
  const creator =
    event.created_by === data.me.user_id
      ? "you"
      : event.group_id
        ? membersOf(data, event.group_id).find((m) => m.user_id === event.created_by)?.display_name
        : undefined;

  return (
    <div className="space-y-4 px-5 pb-6">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-1.5 h-6 w-1.5 shrink-0 rounded-full" style={{ background: eventColor(data, event) }} />
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold break-words">{event.title}</h2>
          {event.kind === "plan" && (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-bold text-accent">
              <Target size={13} aria-hidden />
              Plan{goal ? ` · counts toward ${goal.emoji ? `${goal.emoji} ` : ""}${goal.title}` : ""}
            </p>
          )}
        </div>
      </div>

      <dl className="space-y-3">
        <Detail icon={<Clock size={18} />} label="When">
          {when}
        </Detail>
        {repeat && (
          <Detail icon={<RepeatIcon size={18} />} label="Repeats">
            {repeat}
            {skipped > 0 && <span className="text-muted"> · {skipped} date{skipped === 1 ? "" : "s"} skipped</span>}
          </Detail>
        )}
        <Detail icon={group ? <Users size={18} /> : <Lock size={18} />} label="Group">
          {group ? (
            <span className="inline-flex items-center gap-2">
              <Dot color={group.color} />
              {group.emoji} {group.name}
            </span>
          ) : (
            <>
              Just me <span className="text-muted">· only you see the details; your groups see it as you set in each group</span>
            </>
          )}
        </Detail>
        {group && (
          <Detail icon={<UserRound size={18} />} label="Who's in">
            <span className="mb-1.5 block text-muted">{event.attendees.length === 0 ? "Everyone in the group" : `${people.length} of ${membersOf(data, group.id).length} people`}</span>
            <span className="flex flex-wrap gap-1.5">
              {people.map((m) => (
                <span key={m.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised py-0.5 pr-2.5 pl-0.5 text-xs font-semibold">
                  <Avatar member={m} size={22} />
                  {m.display_name}
                </span>
              ))}
            </span>
          </Detail>
        )}
        {event.location && (
          <Detail icon={<MapPin size={18} />} label="Location">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-accent underline underline-offset-2"
            >
              {event.location}
            </a>
          </Detail>
        )}
        {event.notes && (
          <Detail icon={<StickyNote size={18} />} label="Notes">
            <Linkified text={event.notes} />
          </Detail>
        )}
        <Detail icon={<Bell size={18} />} label="Reminders">
          {reminders.length === 0 ? <span className="text-muted">No reminders</span> : reminders.map(minutesLabel).join(", ")}
          {reminders.length > 0 && event.all_day && <span className="block text-xs text-muted">Counted back from 9 am on the first day.</span>}
        </Detail>
      </dl>

      {creator && <p className="text-xs text-muted">Added by {creator}</p>}

      {event.repeat !== "none" && tapped && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-raised px-4 py-3">
          <span className="text-sm">
            Not happening on <span className="font-bold">{fmtDay(tapped.date, todayStr)}</span>?
          </span>
          <Button variant="secondary" onClick={onSkip} disabled={busy}>
            Skip this date
          </Button>
        </div>
      )}

      {!native && (
        <div>
          <Button variant="secondary" className="w-full" onClick={() => downloadIcs(event)}>
            <CalendarPlus size={16} aria-hidden />
            Add to my calendar
          </Button>
          <p className="mt-1.5 text-center text-xs text-muted">Downloads an .ics file for Google, Apple or Outlook Calendar.</p>
        </div>
      )}
    </div>
  );
}

function Detail({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="mt-0.5 grid w-5 shrink-0 place-items-center text-muted">
        <span aria-hidden>{icon}</span>
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 flex-1 text-sm break-words">{children}</dd>
    </div>
  );
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

/** Notes with http(s) links made clickable. Everything else stays plain text (React escapes it). */
function Linkified({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    // Trailing punctuation belongs to the sentence, except a ")" that closes a "(" inside the link.
    while (/[.,;:!?'")\]}]$/.test(url)) {
      if (url.endsWith(")") && count(url, "(") >= count(url, ")")) break;
      url = url.slice(0, -1);
    }
    const start = m.index ?? 0;
    if (start > last) parts.push(<Fragment key={`t${last}`}>{text.slice(last, start)}</Fragment>);
    parts.push(
      isHttpUrl(url) ? (
        <a key={`a${start}`} href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline underline-offset-2">
          {url}
        </a>
      ) : (
        <Fragment key={`a${start}`}>{url}</Fragment>
      ),
    );
    last = start + url.length;
  }
  if (last < text.length) parts.push(<Fragment key={`t${last}`}>{text.slice(last)}</Fragment>);
  return <span className="block whitespace-pre-wrap">{parts}</span>;
}

/** "Add to my calendar": a one-event .ics file the phone or computer opens in its calendar app. */
function downloadIcs(e: GEvent) {
  const text = buildIcs("Groupy", [
    {
      uid: `${e.id}@groupy`,
      title: e.title,
      description: e.notes || undefined,
      location: e.location || undefined,
      all_day: e.all_day,
      start_at: e.start_at,
      end_at: e.end_at,
      repeat: e.repeat,
      repeat_until: e.repeat_until,
      skip_dates: e.skip_dates,
      alarms: e.reminders,
      updated_at: e.updated_at,
    },
  ]);
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${fileName(e.title)}.ics`;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function fileName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return clean || "event";
}

// ---------------------------------------------------------------------------------------------------------
// Edit / new mode

interface FormState {
  title: string;
  groupId: string | null;
  allDay: boolean;
  /** All-day inputs, "YYYY-MM-DD"; endDay is the last day (inclusive). */
  startDay: string;
  endDay: string;
  /** Timed inputs, "YYYY-MM-DDTHH:MM" local; end is exclusive. */
  startAt: string;
  endAt: string;
  repeat: Repeat;
  until: string;
  /** Member ids; empty = everyone in the group. */
  attendees: string[];
  kind: EventKind;
  goalId: string | null;
  location: string;
  notes: string;
  reminders: number[];
}

function settingsOf(data: Data): Settings {
  return { ...DEFAULT_SETTINGS, ...(data.me.profile.settings ?? {}) };
}

/** Local ms for a datetime-local value, or null when it isn't a complete date and time. */
function localMs(v: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m || !isYmd(m[1]) || +m[2] > 23 || +m[3] > 59) return null;
  return at(m[1], `${m[2]}:${m[3]}`).getTime();
}

const toLocal = (ms: number) => isoToLocalInput(new Date(ms).toISOString());

/** Local day of a stored value: a date as is, an instant converted to the local day. */
function dayOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  if (isYmd(v)) return v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : ymd(new Date(t));
}

function validReminders(list: unknown): number[] {
  if (!Array.isArray(list)) return [];
  const ok = list.filter((m): m is number => Number.isInteger(m) && m >= 0 && m <= MAX_REMINDER_MINUTES);
  return [...new Set(ok)].sort((a, b) => a - b).slice(0, MAX_REMINDERS);
}

function initialForm(data: Data, scope: string, now: Date, event?: GEvent, draft?: Partial<GEvent>, date?: string): FormState {
  const src: Partial<GEvent> = event ?? draft ?? {};

  let groupId: string | null;
  if (event) groupId = event.group_id;
  else if (draft && draft.group_id !== undefined) groupId = draft.group_id;
  else groupId = scope !== "all" ? scope : null;
  if (groupId && !data.groups.some((g) => g.id === groupId)) groupId = null;
  const memberIds = groupId ? membersOf(data, groupId).map((m) => m.id) : [];

  const allDay = src.all_day ?? (typeof src.start_at === "string" && isYmd(src.start_at));
  const todayStr = ymd(now);
  let startDay: string;
  let endDay: string;
  let startAt: string;
  let endAt: string;
  const sMs = typeof src.start_at === "string" && !isYmd(src.start_at) ? Date.parse(src.start_at) : NaN;
  const eMs = typeof src.end_at === "string" && !isYmd(src.end_at) ? Date.parse(src.end_at) : NaN;

  if (allDay) {
    startDay = dayOf(src.start_at) ?? (date && isYmd(date) ? date : todayStr);
    endDay = dayOf(src.end_at) ?? startDay;
    if (endDay < startDay) endDay = startDay;
    startAt = `${startDay}T09:00`;
    endAt = `${startDay}T10:00`;
  } else {
    let s: number;
    if (!Number.isNaN(sMs)) {
      s = sMs;
    } else if (date && isYmd(date) && date !== todayStr) {
      s = at(date, "09:00").getTime();
    } else {
      // Next full hour from now.
      const d = new Date(now);
      d.setMinutes(0, 0, 0);
      s = d.getTime() + HOUR_MS;
    }
    const e = !Number.isNaN(eMs) && eMs > s ? eMs : s + HOUR_MS;
    startAt = toLocal(s);
    endAt = toLocal(e);
    startDay = startAt.slice(0, 10);
    endDay = ymd(new Date(e - 1));
    if (endDay < startDay) endDay = startDay;
  }

  const goalId =
    groupId && src.goal_id && data.goals.some((g) => g.id === src.goal_id && g.group_id === groupId) ? src.goal_id : null;
  const repeat = src.repeat && REPEATS.has(src.repeat) ? src.repeat : "none";

  return {
    title: (src.title ?? "").slice(0, LIMITS.title),
    groupId,
    allDay,
    startDay,
    endDay,
    startAt,
    endAt,
    repeat,
    until: repeat !== "none" && isYmd(src.repeat_until) ? src.repeat_until : "",
    attendees: groupId ? (src.attendees ?? []).filter((id) => memberIds.includes(id)) : [],
    kind: src.kind === "plan" ? "plan" : "event",
    goalId,
    location: (src.location ?? "").slice(0, LIMITS.location),
    notes: (src.notes ?? "").slice(0, LIMITS.notes),
    reminders: event ? validReminders(event.reminders) : validReminders(draft?.reminders ?? settingsOf(data).default_reminders),
  };
}

function validate(f: FormState, data: Data): string | null {
  const title = f.title.trim();
  if (!title) return "Add a title.";
  if (title.length > LIMITS.title) return `Keep the title to ${LIMITS.title} characters.`;
  if (f.groupId && !data.groups.some((g) => g.id === f.groupId)) return "Choose one of your groups, or Just me.";
  if (f.allDay) {
    if (!isYmd(f.startDay) || !isYmd(f.endDay)) return "Choose the first and last day.";
    if (f.endDay < f.startDay) return "The last day can't be before the first day.";
  } else {
    const s = localMs(f.startAt);
    const e = localMs(f.endAt);
    if (s === null || e === null) return "Choose when it starts and ends.";
    if (e <= s) return "The end must be after the start.";
  }
  const firstDay = f.allDay ? f.startDay : f.startAt.slice(0, 10);
  if (f.repeat !== "none" && f.until && (!isYmd(f.until) || f.until < firstDay)) return "“Until” can't be before the first date.";
  if (f.reminders.length > MAX_REMINDERS) return `Choose up to ${MAX_REMINDERS} reminders.`;
  if (f.location.length > LIMITS.location) return `Keep the location to ${LIMITS.location} characters.`;
  if (f.notes.length > LIMITS.notes) return `Keep the notes to ${LIMITS.notes} characters.`;
  return null;
}

function EventForm({
  event,
  draft,
  date,
  onBusy,
  onSaved,
}: {
  event?: GEvent;
  draft?: Partial<GEvent>;
  date?: string;
  onBusy: (busy: boolean) => void;
  onSaved: () => void;
}) {
  const { data, run, scope, now } = useData();
  const [f, setF] = useState<FormState>(() => initialForm(data, scope, now, event, draft, date));
  // The row this form was loaded from: saves are refused (ConflictError) if it changed meanwhile.
  const [base, setBase] = useState<GEvent | undefined>(event);
  const [error, setError] = useState("");
  const [reminderChoices] = useState(() => [...new Set<number>([...REMINDER_CHOICES, ...f.reminders])].sort((a, b) => a - b));
  const set = (patch: Partial<FormState>) => setF((p) => ({ ...p, ...patch }));

  const stale = !!event && !!base && event.updated_at !== base.updated_at;
  const members = useMemo(() => (f.groupId ? membersOf(data, f.groupId) : []), [data, f.groupId]);
  const goals = useMemo(
    () => (f.groupId ? data.goals.filter((g) => g.group_id === f.groupId && (g.active || g.id === f.goalId)) : []),
    [data.goals, f.groupId, f.goalId],
  );
  // Only the person who added an event can make it "Just me" (it would vanish for everyone else).
  const canBePersonal = !base || base.created_by === data.me.user_id;
  const firstDay = f.allDay ? f.startDay : f.startAt.slice(0, 10);
  const repeatPreview =
    f.repeat !== "none" && isYmd(firstDay)
      ? repeatLabel({
          all_day: f.allDay,
          start_at: f.allDay ? f.startDay : localMs(f.startAt) !== null ? localInputToIso(f.startAt) : "",
          end_at: f.allDay ? f.endDay : localMs(f.endAt) !== null ? localInputToIso(f.endAt) : "",
          repeat: f.repeat,
          repeat_until: isYmd(f.until) ? f.until : null,
          skip_dates: [],
        })
      : "";

  const onGroup = (v: string) => {
    const groupId = v || null;
    // A different group has different people and goals: start those over.
    const only = groupId && f.kind === "plan" ? data.goals.filter((g) => g.group_id === groupId && g.active) : [];
    set({ groupId, attendees: [], goalId: only.length === 1 ? only[0].id : null });
  };

  const onKind = (kind: EventKind) => {
    if (kind === "event") return set({ kind, goalId: null });
    const active = goals.filter((g) => g.active);
    set({ kind, goalId: f.goalId ?? (active.length === 1 ? active[0].id : null) });
  };

  const onAllDay = (allDay: boolean) =>
    setF((p) => {
      if (allDay === p.allDay) return p;
      if (allDay) {
        const s = localMs(p.startAt);
        const e = localMs(p.endAt);
        const startDay = s !== null ? ymd(new Date(s)) : isYmd(p.startDay) ? p.startDay : ymd(now);
        let endDay = s !== null && e !== null && e > s ? ymd(new Date(e - 1)) : startDay;
        if (endDay < startDay) endDay = startDay;
        return { ...p, allDay, startDay, endDay };
      }
      const time = (v: string, fallback: string) => /T(\d{2}:\d{2})/.exec(v)?.[1] ?? fallback;
      const sd = isYmd(p.startDay) ? p.startDay : ymd(now);
      const ed = isYmd(p.endDay) && p.endDay >= sd ? p.endDay : sd;
      const s = at(sd, time(p.startAt, "09:00")).getTime();
      let e = at(ed, time(p.endAt, "10:00")).getTime();
      if (!(e > s)) e = s + HOUR_MS;
      return { ...p, allDay, startAt: toLocal(s), endAt: toLocal(e) };
    });

  // Moving the start keeps the length, as calendar apps do.
  const onStartAt = (v: string) =>
    setF((p) => {
      const ns = localMs(v);
      const os = localMs(p.startAt);
      const oe = localMs(p.endAt);
      if (ns === null) return { ...p, startAt: v };
      const dur = os !== null && oe !== null && oe > os ? oe - os : HOUR_MS;
      return { ...p, startAt: v, endAt: toLocal(ns + dur) };
    });
  const onStartDay = (v: string) =>
    setF((p) => {
      if (!isYmd(v)) return { ...p, startDay: v };
      const span = isYmd(p.startDay) && isYmd(p.endDay) ? Math.max(0, diffDays(p.startDay, p.endDay)) : 0;
      return { ...p, startDay: v, endDay: addDays(v, span) };
    });

  const toggleAttendee = (id: string) => {
    const all = members.map((m) => m.id);
    const picked = f.attendees.includes(id) ? f.attendees.filter((x) => x !== id) : [...f.attendees, id];
    const ordered = all.filter((x) => picked.includes(x));
    // Picking every member is the same as "Everyone" (which also includes people who join later).
    set({ attendees: ordered.length === all.length ? [] : ordered });
  };

  const toggleReminder = (m: number) => {
    if (f.reminders.includes(m)) set({ reminders: f.reminders.filter((x) => x !== m) });
    else if (f.reminders.length < MAX_REMINDERS) set({ reminders: [...f.reminders, m].sort((a, b) => a - b) });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validate(f, data);
    if (problem) return setError(problem);
    if (stale) return setError("This event changed while you were editing. Choose which version to keep first.");
    setError("");
    const memberIds = members.map((m) => m.id);
    const fields = {
      group_id: f.groupId,
      title: f.title.trim(),
      notes: f.notes.trim(),
      location: f.location.trim(),
      all_day: f.allDay,
      start_at: f.allDay ? f.startDay : localInputToIso(f.startAt),
      end_at: f.allDay ? f.endDay : localInputToIso(f.endAt),
      repeat: f.repeat,
      repeat_until: f.repeat === "none" || !f.until ? null : f.until,
      attendees: f.groupId ? f.attendees.filter((id) => memberIds.includes(id)) : [],
      kind: f.kind,
      goal_id: f.kind === "plan" && f.groupId && goals.some((g) => g.id === f.goalId) ? f.goalId : null,
      reminders: validReminders(f.reminders),
    } satisfies Partial<GEvent>;
    onBusy(true);
    const ok = await run(
      (r) =>
        base
          ? r.update("events", base, fields.repeat === "none" && base.skip_dates.length > 0 ? { ...fields, skip_dates: [] } : fields)
          : r.insert("events", { id: crypto.randomUUID(), created_by: data.me.user_id, skip_dates: [], ...fields }),
      base ? "Event saved" : "Event added",
    );
    onBusy(false);
    if (ok) onSaved();
  };

  return (
    <form id={FORM_ID} noValidate className="space-y-4 px-5 pb-5" onSubmit={(e) => void submit(e)}>
      {stale && event && (
        <div role="status" className="rounded-2xl border border-warn/50 bg-raised p-3 text-sm">
          <p className="flex items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden />
            Someone changed this event while you were editing it.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setF(initialForm(data, scope, now, event));
                setBase(event);
                setError("");
              }}
            >
              Load their version
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setBase(event);
                setError("");
              }}
            >
              Keep my changes
            </Button>
          </div>
        </div>
      )}

      <Field label="Title">
        <Input
          value={f.title}
          maxLength={LIMITS.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="Dinner, movie night, rent due…"
          autoFocus={!event && !f.title}
          aria-required="true"
          enterKeyHint="done"
        />
      </Field>

      <Field label="Group" hint={!canBePersonal && f.groupId ? "Only the person who added this event can move it to Just me." : undefined}>
        <Select value={f.groupId ?? ""} onChange={(e) => onGroup(e.target.value)}>
          <option value="" disabled={!canBePersonal}>
            Just me
          </option>
          {data.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.emoji ? `${g.emoji} ` : ""}
              {g.name}
            </option>
          ))}
        </Select>
      </Field>

      <Toggle label="All day" checked={f.allDay} onChange={onAllDay} />

      <div className="grid gap-3 sm:grid-cols-2">
        {f.allDay ? (
          <>
            <Field label="First day">
              <Input type="date" value={f.startDay} onChange={(e) => onStartDay(e.target.value)} aria-required="true" />
            </Field>
            <Field label="Last day">
              <Input type="date" value={f.endDay} min={isYmd(f.startDay) ? f.startDay : undefined} onChange={(e) => set({ endDay: e.target.value })} aria-required="true" />
            </Field>
          </>
        ) : (
          <>
            <Field label="Starts">
              <Input type="datetime-local" value={f.startAt} onChange={(e) => onStartAt(e.target.value)} aria-required="true" />
            </Field>
            <Field label="Ends">
              <Input type="datetime-local" value={f.endAt} onChange={(e) => set({ endAt: e.target.value })} aria-required="true" />
            </Field>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Repeat">
          <Select value={f.repeat} onChange={(e) => set({ repeat: e.target.value as Repeat })}>
            {REPEAT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {f.repeat !== "none" && (
          <Field label="Until" hint="Empty = keeps going">
            <Input type="date" value={f.until} min={isYmd(firstDay) ? firstDay : undefined} onChange={(e) => set({ until: e.target.value })} />
          </Field>
        )}
      </div>
      {repeatPreview && <p className="-mt-2 text-xs text-muted">{repeatPreview}</p>}

      {f.groupId && members.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">Who&apos;s in</legend>
          <div className="flex flex-wrap gap-1.5">
            <Chip active={f.attendees.length === 0} onClick={() => set({ attendees: [] })}>
              <Users size={15} aria-hidden />
              Everyone
            </Chip>
            {members.map((m) => (
              <Chip key={m.id} active={f.attendees.includes(m.id)} color={m.color} onClick={() => toggleAttendee(m.id)} className="pl-1.5">
                <Avatar member={m} size={22} />
                {m.display_name}
                {m.user_id === data.me.user_id && <span className="text-xs text-muted">(you)</span>}
              </Chip>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">Everyone includes people who join the group later.</p>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">Kind</legend>
        <div className="flex flex-wrap gap-1.5">
          <Chip active={f.kind === "event"} onClick={() => onKind("event")}>
            Event
          </Chip>
          <Chip active={f.kind === "plan"} onClick={() => onKind("plan")}>
            <Target size={15} aria-hidden />
            Plan
          </Chip>
        </div>
        <p className="mt-1 text-xs text-muted">A plan is a hangout (date night, game night) that can count toward a group goal.</p>
      </fieldset>

      {f.kind === "plan" &&
        (f.groupId ? (
          goals.length > 0 ? (
            <Field label="Counts toward">
              <Select value={f.goalId ?? ""} onChange={(e) => set({ goalId: e.target.value || null })}>
                <option value="">No goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.emoji ? `${g.emoji} ` : ""}
                    {g.title}
                    {g.active ? "" : " (paused)"}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <p className="-mt-2 text-xs text-muted">This group has no hangout goals yet. Add one in Together.</p>
          )
        ) : (
          <p className="-mt-2 text-xs text-muted">Only plans in a group count toward that group&apos;s goals.</p>
        ))}

      <Field label="Location">
        <Input value={f.location} maxLength={LIMITS.location} onChange={(e) => set({ location: e.target.value })} placeholder="Optional" />
      </Field>

      <Field label="Notes" hint={f.notes.length > LIMITS.notes - 200 ? `${f.notes.length} / ${LIMITS.notes}` : "Links become clickable."}>
        <Textarea value={f.notes} maxLength={LIMITS.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional" />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-bold">Reminders</legend>
        <div className="flex flex-wrap gap-1.5">
          {reminderChoices.map((m) => {
            const on = f.reminders.includes(m);
            return (
              <Chip key={m} active={on} disabled={!on && f.reminders.length >= MAX_REMINDERS} onClick={() => toggleReminder(m)} className="disabled:opacity-40">
                <Bell size={14} aria-hidden />
                {minutesLabel(m)}
              </Chip>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-muted">
          Up to {MAX_REMINDERS}.{f.allDay ? " For all-day events they count back from 9 am on the first day." : ""}
        </p>
      </fieldset>

      {error && (
        <p role="alert" className={cx("rounded-xl border border-danger/40 bg-raised px-3 py-2 text-sm font-semibold text-danger")}>
          {error}
        </p>
      )}
    </form>
  );
}
