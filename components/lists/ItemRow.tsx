"use client";

import { CalendarClock, Check, ClockExclamationPoint } from "lucide-react";
import { Avatar } from "@/components/Avatars";
import { cx } from "@/components/ui";
import { fmtDay, relative } from "@/lib/dates";
import type { ListItem, Member } from "@/lib/types";

/** "Due today", "Overdue · Fri 11 Dec". Overdue shows an icon and the word, not only the danger colour. */
export function DueChip({ due, today, done }: { due: string; today: string; done: boolean }) {
  const day = fmtDay(due, today);
  const overdue = !done && due < today;
  const soon = !done && due === today;
  const label = overdue ? `Overdue · ${day}` : `Due ${day === "Today" || day === "Tomorrow" ? day.toLowerCase() : day}`;
  return (
    <span className={cx("inline-flex items-center gap-1 text-xs font-semibold", overdue ? "text-danger" : soon ? "text-warn" : "text-muted")}>
      {overdue ? <ClockExclamationPoint size={12} aria-hidden /> : <CalendarClock size={12} aria-hidden />}
      {label}
    </span>
  );
}

/** One list item: tick box, text (tap to edit), quantity, due chip, assignee avatar; done items say who did them. */
export function ItemRow({
  item,
  done,
  pending,
  grocery,
  assignee,
  doneBy,
  meId,
  today,
  now,
  onToggle,
  onEdit,
}: {
  item: ListItem;
  /** Shown state (may run ahead of the saved row while a tick is saving). */
  done: boolean;
  pending: boolean;
  grocery: boolean;
  assignee?: Member;
  doneBy?: Member;
  meId?: string;
  today: string;
  now: Date;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const doneLine =
    done && item.done && item.done_at
      ? `Done by ${doneBy ? (doneBy.id === meId ? "you" : doneBy.display_name) : "someone"} · ${relative(now, new Date(item.done_at))}`
      : done
        ? "Done"
        : "";
  return (
    <li className="flex items-center rounded-xl border border-line bg-card pr-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${item.text}${grocery && item.qty ? `, ${item.qty}` : ""}`}
        aria-busy={pending || undefined}
        onClick={onToggle}
        className="grid h-12 w-12 shrink-0 place-items-center rounded-xl focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className={cx("grid h-6 w-6 place-items-center rounded-md border-2 transition-colors", done ? "border-ok bg-ok text-on-accent" : "border-muted/70")}>
          {done && <Check size={14} strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <button type="button" onClick={onEdit} className="min-h-12 min-w-0 flex-1 py-2 pr-2 text-left focus-visible:outline-2 focus-visible:outline-accent">
        <span className="sr-only">Edit: </span>
        <span className={cx("block break-words", done ? "text-muted line-through" : "font-semibold")}>
          {item.text}
          {grocery && item.qty && <span className={cx("ml-1.5 text-sm font-normal", done ? "" : "text-muted")}>· {item.qty}</span>}
        </span>
        {(doneLine || item.due_date) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {doneLine && <span className="text-xs text-muted">{doneLine}</span>}
            {!done && item.due_date && <DueChip due={item.due_date} today={today} done={done} />}
          </span>
        )}
      </button>
      {assignee && (
        <span className="shrink-0">
          <span className="sr-only">Assigned to {assignee.id === meId ? "you" : assignee.display_name}</span>
          <span aria-hidden>
            <Avatar member={assignee} size={28} />
          </span>
        </span>
      )}
    </li>
  );
}
