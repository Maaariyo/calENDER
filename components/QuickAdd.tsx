"use client";

import { CornerDownLeft, Plus, WandSparkles } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { ymd } from "@/lib/dates";
import { membersOf, myMember } from "@/lib/people";
import { parseQuickAdd, type QuickAddResult } from "@/lib/quickadd";
import { useData } from "@/lib/store";
import type { Data, GEvent } from "@/lib/types";
import { cx } from "./ui";

const MAX_TEXT = 500;

/** The event draft quick add hands to the event sheet, in the lib/types.ts time conventions. */
function toDraft(r: QuickAddResult, groupId: string | null, data: Data): Partial<GEvent> {
  let attendees: string[] = [];
  if (groupId && r.attendees.length > 0) {
    // "Dinner with Asha" means me and Asha. Everyone in the group is stored as the empty list.
    const me = myMember(data, groupId);
    const ids = new Set([...(me ? [me.id] : []), ...r.attendees]);
    const all = membersOf(data, groupId);
    attendees = all.every((m) => ids.has(m.id)) ? [] : all.filter((m) => ids.has(m.id)).map((m) => m.id);
  }
  const firstDay = ymd(r.start);
  const lastDay = ymd(new Date(r.end.getTime() - 1)); // end is exclusive: midnight after the last day
  return {
    group_id: groupId,
    title: r.title.slice(0, 120),
    notes: "",
    location: r.location.slice(0, 200),
    all_day: r.all_day,
    start_at: r.all_day ? firstDay : r.start.toISOString(),
    end_at: r.all_day ? (lastDay < firstDay ? firstDay : lastDay) : r.end.toISOString(),
    repeat: r.repeat,
    repeat_until: null,
    skip_dates: [],
    attendees,
    kind: "event",
    goal_id: null,
    reminders: [...data.me.profile.settings.default_reminders].slice(0, 5),
  };
}

/** A blank new event (empty quick add): today, the next whole hour, one hour long. */
function blankDraft(groupId: string | null, data: Data, now: Date): Partial<GEvent> {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60_000);
  return {
    group_id: groupId,
    title: "",
    notes: "",
    location: "",
    all_day: false,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    repeat: "none",
    repeat_until: null,
    skip_dates: [],
    attendees: [],
    kind: "event",
    goal_id: null,
    reminders: [...data.me.profile.settings.default_reminders].slice(0, 5),
  };
}

/**
 * Natural-language quick add bar. Props: groupId = the group new events go to (null = "Just me"; undefined = the
 * current scope, or "Just me" when scope is "all").
 */
export function QuickAdd({ groupId, autoFocus }: { groupId?: string | null; autoFocus?: boolean }) {
  const { data, scope, setEditor, now } = useData();
  const [text, setText] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const inputId = useId();
  const chipsId = useId();

  const wanted = groupId !== undefined ? groupId : scope !== "all" ? scope : null;
  const group = wanted ? data.groups.find((g) => g.id === wanted) : undefined;
  const target = group ? group.id : null;
  const members = useMemo(() => (target ? membersOf(data, target).map((m) => ({ id: m.id, display_name: m.display_name })) : []), [data, target]);

  const result = useMemo(() => (text.trim() ? parseQuickAdd(text, now, members) : null), [text, now, members]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const at = new Date();
    if (!text.trim()) {
      setEditor({ kind: "event", draft: blankDraft(target, data, at) });
      return;
    }
    // Parse again with the current time, so "in 2 hours" means two hours from the tap.
    const r = parseQuickAdd(text, at, members);
    if (!r) {
      setHint('Say what it is too, for example "Dinner tomorrow 8pm".');
      return;
    }
    setHint(null);
    setEditor({ kind: "event", draft: toDraft(r, target, data) });
    setText("");
  };

  const where = group ? `${group.emoji || "👥"} ${group.name}` : "Just me";

  return (
    <form onSubmit={submit} className="rounded-2xl border border-line bg-card p-2" aria-label="Quick add an event">
      <div className="flex items-center gap-2">
        <WandSparkles size={18} aria-hidden className="ml-2 shrink-0 text-accent" />
        <label htmlFor={inputId} className="sr-only">
          Quick add: type a plan in your own words
        </label>
        <input
          id={inputId}
          type="text"
          value={text}
          maxLength={MAX_TEXT}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="done"
          aria-describedby={chipsId}
          placeholder="Try: Dinner Fri 7pm at Toit with Asha"
          onChange={(e) => {
            setText(e.target.value);
            if (hint) setHint(null);
          }}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-base text-ink outline-none placeholder:text-faint"
        />
        <button
          type="submit"
          aria-label={text.trim() ? "Add this event" : "New event"}
          title={text.trim() ? "Add" : "New event"}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-bold text-on-accent hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {text.trim() ? <CornerDownLeft size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
          Add
        </button>
      </div>
      <div id={chipsId} aria-live="polite" className={cx("flex flex-wrap items-center gap-1.5 px-2", (result || hint || text.trim()) && "pt-2 pb-1")}>
        {result && (
          <>
            <span className="sr-only">Understood:</span>
            <Chip strong>{result.title}</Chip>
            {result.understood.map((u, i) => (
              <Chip key={`${i}-${u}`}>{u}</Chip>
            ))}
            <Chip>{where}</Chip>
          </>
        )}
        {!result && text.trim() && !hint && <span className="text-xs text-muted">Add a day, a time, &quot;at&quot; a place or &quot;with&quot; someone.</span>}
        {hint && <span className="text-xs font-semibold text-warn">{hint}</span>}
      </div>
    </form>
  );
}

function Chip({ children, strong }: { children: string; strong?: boolean }) {
  return (
    <span className={cx("max-w-full truncate rounded-full border px-2.5 py-1 text-xs font-semibold", strong ? "border-accent/50 bg-accent/10 text-ink" : "border-line bg-raised text-muted")}>{children}</span>
  );
}
