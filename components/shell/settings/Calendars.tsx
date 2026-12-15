"use client";

import { Check, ChevronDown, CircleAlert, FileUp, Link2, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Card, Field, IconButton, Input } from "@/components/ui";
import { fmtDate, relative, ymd } from "@/lib/dates";
import { pickColor } from "@/lib/people";
import { useData } from "@/lib/store";
import { MEMBER_COLORS, type CalendarSource } from "@/lib/types";

const MAX_FILE_BYTES = 2_000_000;
const MAX_SOURCES = 10;

/** Accepts https:// and webcal:// (Apple's name for the same link); returns the https address or null. */
function cleanUrl(raw: string): string | null {
  const s = raw.trim().replace(/^webcals?:\/\//i, "https://");
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}

function SourceRow({ s, events }: { s: CalendarSource; events: number }) {
  const { data, repo, run, now } = useData();
  const [syncing, setSyncing] = useState(false);
  const hosted = repo.mode === "supabase";
  const synced = s.last_synced_at ? relative(now, new Date(Math.min(Date.parse(s.last_synced_at), now.getTime()))) : null;
  const status =
    s.kind === "url"
      ? synced
        ? synced === "now"
          ? "Synced just now"
          : `Synced ${synced}`
        : "Waiting for the first sync"
      : `Imported ${fmtDate(ymd(new Date(s.created_at)), { year: true })}`;

  const remove = () => {
    if (!confirm(`Remove "${s.name}" from Groupy? Its events disappear here and from your groups. The calendar itself isn't changed.`)) return;
    const own = data.external.filter((x) => x.source_id === s.id).map((x) => x.id);
    void run(async (r) => {
      // The hosted database removes a calendar's events with it (on delete cascade); this device's demo copy is tidied here.
      if (r.mode === "demo") for (const id of own) await r.remove("external_events", id);
      await r.remove("calendar_sources", s.id);
    }, "Calendar removed");
  };

  const sync = async () => {
    setSyncing(true);
    await run((r) => r.syncCalendars(s.id), `${s.name} is up to date`);
    setSyncing(false);
  };

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{s.name}</div>
        <div className="text-xs text-muted">
          {s.kind === "url" ? "Linked · refreshes every 30 min" : "Imported file"} · {events} {events === 1 ? "event" : "events"}
        </div>
        <div className="text-xs text-muted">{status}</div>
        {s.last_error && (
          <p className="mt-1 flex items-start gap-1 text-xs font-semibold text-danger">
            <CircleAlert size={14} aria-hidden className="mt-px shrink-0" />
            <span>
              <span className="sr-only">Error: </span>
              {s.last_error}
            </span>
          </p>
        )}
      </div>
      <label className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center" title={s.enabled ? "Shown" : "Hidden"}>
        <input
          type="checkbox"
          role="switch"
          aria-label={`Show ${s.name}`}
          className="h-5 w-5 accent-accent"
          checked={s.enabled}
          onChange={(e) => {
            const enabled = e.target.checked;
            void run((r) => r.update("calendar_sources", s, { enabled }), enabled ? `${s.name} shown` : `${s.name} hidden`);
          }}
        />
      </label>
      {hosted && s.kind === "url" && (
        <IconButton label={`Sync ${s.name} now`} disabled={syncing} onClick={() => void sync()}>
          <RefreshCw size={18} aria-hidden className={syncing ? "animate-spin" : undefined} />
        </IconButton>
      )}
      <IconButton label={`Remove ${s.name}`} onClick={remove} className="text-danger">
        <Trash2 size={18} aria-hidden />
      </IconButton>
    </li>
  );
}

function Help({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-line bg-raised">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-bold">
        {title}
        <ChevronDown size={16} aria-hidden className="shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-3 pb-3 text-sm text-muted">{children}</div>
    </details>
  );
}

function AddByLink({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, run } = useData();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [color, setColor] = useState(() => pickColor(data.sources.map((s) => s.color)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usedColors = data.sources.map((s) => s.color).join(",");
  // Each time the sheet opens, start from a colour none of my calendars uses yet.
  useEffect(() => {
    if (open) setColor(pickColor(usedColors ? usedColors.split(",") : []));
  }, [open, usedColors]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = cleanUrl(url);
    if (!name.trim()) return setError("Give the calendar a name, like Work or Family.");
    if (!clean) return setError("Paste the calendar's secret address. It starts with https:// (or webcal://).");
    setError(null);
    setBusy(true);
    const ok = await run((r) => r.addCalendarUrl(name.trim(), clean, color), "Calendar added. Its events appear in a moment.");
    setBusy(false);
    if (ok) {
      setName("");
      setUrl("");
      onClose();
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Add a calendar by link">
      <form onSubmit={submit} className="space-y-4 px-5 pb-6">
        <p className="text-sm text-muted">
          Paste your calendar&apos;s secret iCal address. Groupy refreshes it every 30 minutes. Only you see the address; your groups see the events as your share mode
          in each group allows.
        </p>
        <Field label="Name">
          <Input required maxLength={60} placeholder="Work" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Secret iCal address">
          <Input required type="url" inputMode="url" autoComplete="off" maxLength={2000} placeholder="https://…/basic.ics" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {MEMBER_COLORS.map((c, i) => (
              <button
                key={c}
                type="button"
                aria-pressed={color === c}
                aria-label={`Colour ${i + 1}${color === c ? " (chosen)" : ""}`}
                onClick={() => setColor(c)}
                className="grid h-11 w-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full text-black" style={{ background: c, boxShadow: color === c ? `0 0 0 2px #000, 0 0 0 4px ${c}` : undefined }}>
                  {color === c && <Check size={16} strokeWidth={3} aria-hidden />}
                </span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <div className="text-sm font-bold">Where to find the address</div>
          <Help title="Google Calendar">
            On a computer, open Google Calendar, then <b className="text-ink">Settings</b> (the gear) &gt; pick the calendar under &quot;Settings for my calendars&quot; &gt;{" "}
            <b className="text-ink">Integrate calendar</b> &gt; copy <b className="text-ink">Secret address in iCal format</b>.
          </Help>
          <Help title="Outlook">
            In Outlook on the web: <b className="text-ink">Settings</b> &gt; <b className="text-ink">Calendar</b> &gt; <b className="text-ink">Shared calendars</b> &gt;{" "}
            <b className="text-ink">Publish a calendar</b>. Choose the calendar and &quot;Can view all details&quot;, select Publish, then copy the <b className="text-ink">ICS</b> link.
          </Help>
          <Help title="iCloud (Apple Calendar)">
            In the Calendar app on iPhone, tap <b className="text-ink">Calendars</b>, then the info button next to the calendar, turn on{" "}
            <b className="text-ink">Public Calendar</b> and tap <b className="text-ink">Share Link</b> to copy it. Anyone with that link can read the calendar, so keep it to
            yourself.
          </Help>
        </div>
        {error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
          Add calendar
        </Button>
      </form>
    </Sheet>
  );
}

export function CalendarsSection() {
  const { data, repo, run, toast } = useData();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const hosted = repo.mode === "supabase";
  const sources = [...data.sources].sort((a, b) => a.name.localeCompare(b.name));
  const counts = new Map<string, number>();
  for (const x of data.external) counts.set(x.source_id, (counts.get(x.source_id) ?? 0) + 1);
  const full = sources.length >= MAX_SOURCES;

  const importFile = async (f: File) => {
    if (f.size > MAX_FILE_BYTES) return toast("That file is too big (over 2 MB). Try exporting a shorter date range.", "error");
    const text = await f.text();
    if (!/BEGIN:VCALENDAR/i.test(text)) return toast("That isn't a calendar file. Choose an .ics file exported from your calendar app.", "error");
    const name = f.name.replace(/\.(ics|ical|ifb|icalendar)$/i, "").trim().slice(0, 60) || "Imported calendar";
    const color = pickColor(data.sources.map((s) => s.color));
    setImporting(true);
    let count = 0;
    const ok = await run(async (r) => {
      count = await r.importIcsFile(name, text, color);
    });
    setImporting(false);
    if (ok) toast(count === 0 ? `"${name}" added, but it has no events in the next 6 months.` : `Imported ${count} ${count === 1 ? "event" : "events"} from "${name}"`);
  };

  return (
    <Card className="overflow-hidden">
      <div className="space-y-1 p-4 pb-2 text-sm text-muted">
        <p>
          Bring in your other calendars (Google, Outlook, iCloud) so your groups can see when you&apos;re busy. Each group sees them as your share mode there allows:
          details, busy only, or hidden. Change it on each <Link href="/groups/" className="font-semibold text-accent underline">group&apos;s page</Link>.
        </p>
      </div>
      {sources.length > 0 ? (
        <ul className="divide-y divide-line border-y border-line">
          {sources.map((s) => (
            <SourceRow key={s.id} s={s} events={counts.get(s.id) ?? 0} />
          ))}
        </ul>
      ) : (
        <p className="border-y border-line px-4 py-4 text-sm text-muted">No connected calendars yet.</p>
      )}
      <div className="flex flex-wrap gap-2 p-4">
        {hosted ? (
          <Button variant="secondary" disabled={full} onClick={() => setAdding(true)}>
            <Link2 size={16} aria-hidden /> Add by link
          </Button>
        ) : null}
        <Button variant="secondary" disabled={full || importing} onClick={() => file.current?.click()}>
          {importing ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <FileUp size={16} aria-hidden />} Import .ics file
        </Button>
        {hosted && sources.some((s) => s.kind === "url") && (
          <Button
            variant="ghost"
            disabled={syncingAll}
            onClick={async () => {
              setSyncingAll(true);
              await run((r) => r.syncCalendars(), "Calendars are up to date");
              setSyncingAll(false);
            }}
          >
            <RefreshCw size={16} aria-hidden className={syncingAll ? "animate-spin" : undefined} /> Sync now
          </Button>
        )}
        <input
          ref={file}
          type="file"
          accept=".ics,text/calendar"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
        <p className="w-full text-xs text-muted">
          {full
            ? `You've connected ${MAX_SOURCES} calendars, the most Groupy keeps. Remove one to add another.`
            : hosted
              ? "Add by link keeps a calendar up to date. Importing a file adds a one-time copy of the next 6 months."
              : "Importing a file adds a one-time copy of the next 6 months. Adding a calendar by link (kept up to date) needs the hosted version with an account."}
        </p>
      </div>
      {hosted && <AddByLink open={adding} onClose={() => setAdding(false)} />}
    </Card>
  );
}
