"use client";

import { ArrowLeft, Check, ChevronDown, Ellipsis, Eraser, ListTodo, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { buttonClass, cx, EmptyState, IconButton, inputClass } from "@/components/ui";
import { ymd } from "@/lib/dates";
import { groupById, memberById, myMember } from "@/lib/people";
import { useData } from "@/lib/store";
import type { List, ListItem } from "@/lib/types";
import { ItemRow } from "./ItemRow";
import { ItemSheet } from "./ItemSheet";
import { ListSheet } from "./ListSheet";
import { kindLabel, LIMITS, newId, plural, removeRows } from "./shared";

const backLinkClass =
  "inline-grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent";

/** /lists/?id=LIST_ID */
export function ListDetail({ id }: { id: string }) {
  const { data } = useData();
  const list = data.lists.find((l) => l.id === id);
  if (!list) {
    return (
      <>
        <div className="mb-2">
          <Link href="/lists/" aria-label="Back to lists" title="Back to lists" className={backLinkClass}>
            <ArrowLeft size={20} aria-hidden />
          </Link>
        </div>
        <EmptyState
          icon={<ListTodo />}
          title="This list isn't here"
          asPageTitle
          body="It may have been deleted, or it belongs to a group you're no longer in."
          action={
            <Link href="/lists/" className={buttonClass("secondary")}>
              All lists
            </Link>
          }
        />
      </>
    );
  }
  return <ListView key={list.id} list={list} />;
}

function ListView({ list }: { list: List }) {
  const { data, run, toast, now } = useData();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [qty, setQty] = useState("");
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  /** Ticks still saving: item id -> the done state the person asked for. Shown straight away. */
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const today = ymd(now);
  const group = groupById(data, list.group_id);
  const me = myMember(data, list.group_id);
  const grocery = list.kind === "grocery";

  const items = useMemo(() => data.items.filter((i) => i.list_id === list.id), [data.items, list.id]);
  const isDone = (i: ListItem) => pending[i.id] ?? i.done;
  const open = items.filter((i) => !isDone(i)).sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
  const done = items.filter(isDone).sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "") || b.sort - a.sort);
  const clearable = items.filter((i) => i.done && pending[i.id] === undefined);
  const full = items.length >= LIMITS.itemsPerList;
  const editingItem = editing ? items.find((i) => i.id === editing) : undefined;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || adding) return;
    if (full) return toast(`This list has ${LIMITS.itemsPerList} items, the most allowed. Clear done items first.`, "error");
    const q = grocery ? qty.trim() : "";
    const sort = items.reduce((m, i) => Math.max(m, i.sort), 0) + 1;
    setAdding(true);
    // Clear the field at once so the next item can be typed; put the text back if the save fails.
    setText("");
    setQty("");
    const ok = await run((r) =>
      r.insert("list_items", {
        id: newId(),
        list_id: list.id,
        group_id: list.group_id,
        text: t,
        qty: q,
        done: false,
        done_by: null,
        done_at: null,
        assignee: null,
        due_date: null,
        sort,
        created_by: data.me.user_id,
      }),
    );
    setAdding(false);
    if (!ok) {
      setText((cur) => cur || t);
      setQty((cur) => cur || q);
    }
    input.current?.focus();
  };

  const toggle = async (item: ListItem) => {
    if (pending[item.id] !== undefined) return;
    const next = !item.done;
    setPending((p) => ({ ...p, [item.id]: next }));
    await run((r) =>
      r.update("list_items", item, next ? { done: true, done_by: me?.id ?? null, done_at: new Date().toISOString() } : { done: false, done_by: null, done_at: null }),
    );
    setPending((p) => {
      const rest = { ...p };
      delete rest[item.id];
      return rest;
    });
  };

  const clearDone = async () => {
    const n = clearable.length;
    if (n === 0) return;
    if (n > 5 && !confirm(`Clear ${n} done items from "${list.name}" for everyone?`)) return;
    await run(
      (r) =>
        removeRows(
          r,
          "list_items",
          clearable.map((i) => i.id),
        ),
      `Cleared ${plural(n, "item")}`,
    );
  };

  const rowProps = (i: ListItem) => ({
    item: i,
    done: isDone(i),
    pending: pending[i.id] !== undefined,
    grocery,
    assignee: memberById(data, i.assignee),
    doneBy: memberById(data, i.done_by),
    meId: me?.id,
    today,
    now,
    onToggle: () => void toggle(i),
    onEdit: () => setEditing(i.id),
  });

  return (
    <>
      <header className="mb-4 flex items-start gap-1">
        <Link href="/lists/" aria-label="Back to lists" title="Back to lists" className={cx(backLinkClass, "-ml-2")}>
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <div className="min-w-0 flex-1 pt-1">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            {list.emoji && <span aria-hidden>{list.emoji}</span>}
            <span className="truncate">{list.name}</span>
          </h1>
          <p className="mt-0.5 truncate text-sm text-muted">
            {group ? `${group.emoji ? `${group.emoji} ` : ""}${group.name} · ` : ""}
            {kindLabel(list.kind)} · {open.length} open
          </p>
        </div>
        <IconButton label="List options" onClick={() => setMenu(true)}>
          <Ellipsis size={20} />
        </IconButton>
      </header>

      <form onSubmit={add} className="mb-4 flex gap-2">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          placeholder={grocery ? "Add an item, like Milk" : "Add an item"}
          aria-label="New item"
          autoComplete="off"
          enterKeyHint="done"
          disabled={full}
          className={cx(inputClass, "min-w-0 flex-1")}
        />
        {grocery && (
          <input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            maxLength={40}
            placeholder="Qty"
            aria-label="Quantity"
            autoComplete="off"
            disabled={full}
            className={cx(inputClass, "w-20 shrink-0 sm:w-28")}
          />
        )}
        <button type="submit" aria-label="Add item" title="Add item" disabled={!text.trim() || adding || full} className={buttonClass("primary", "w-11 shrink-0 px-0")}>
          <Plus size={20} aria-hidden />
        </button>
      </form>
      {full && <p className="-mt-2 mb-4 text-sm text-danger">This list has {LIMITS.itemsPerList} items, the most allowed. Clear done items to add more.</p>}

      {open.length > 0 ? (
        <ul className="space-y-2" aria-label="To do">
          {open.map((i) => (
            <ItemRow key={i.id} {...rowProps(i)} />
          ))}
        </ul>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">Nothing here yet. Add the first item above.</p>
      ) : (
        <p className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-card px-4 py-6 text-sm font-bold text-ok">
          <Check size={18} aria-hidden />
          All done
        </p>
      )}

      {done.length > 0 && (
        <section className="mt-6" aria-label="Done items">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={showDone}
              onClick={() => setShowDone((s) => !s)}
              className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-bold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ChevronDown size={18} aria-hidden className={cx("transition-transform", !showDone && "-rotate-90")} />
              Done ({done.length})
            </button>
            <button type="button" onClick={clearDone} disabled={clearable.length === 0} className={buttonClass("ghost", "px-3 text-muted")}>
              <Eraser size={16} aria-hidden />
              Clear done
            </button>
          </div>
          {showDone && (
            <ul className="mt-2 space-y-2">
              {done.map((i) => (
                <ItemRow key={i.id} {...rowProps(i)} />
              ))}
            </ul>
          )}
        </section>
      )}

      {editingItem && <ItemSheet key={editingItem.id} item={editingItem} list={list} today={today} onClose={() => setEditing(null)} />}
      {menu && <ListSheet list={list} onClose={() => setMenu(false)} onDeleted={() => router.replace("/lists/")} />}
    </>
  );
}
