"use client";

import { Copy, Download, KeyRound, LoaderCircle, LogOut, RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Sheet } from "@/components/Sheet";
import { Button, Card, Field, Input, inputClass } from "@/components/ui";
import { today } from "@/lib/dates";
import { clearLocalNotifications, copyToClipboard, isNative, saveFile } from "@/lib/native";
import { unsubscribeOnSignOut } from "@/lib/push";
import { useData } from "@/lib/store";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The private link calendar apps subscribe to (hosted): group events I take part in, my "Just me" events, milestones. */
export function FeedSection() {
  const { repo, toast } = useData();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (reset: boolean) => {
    if (reset && !confirm("Make a new link? Calendars subscribed with the old link stop updating until you add the new one.")) return;
    setBusy(true);
    try {
      const link = await repo.calendarFeed(reset);
      if (!link) toast("The calendar feed isn't available here.", "error");
      else if (reset) toast("New link made. The old one no longer works.");
      setUrl(link);
    } catch (e) {
      toast(message(e), "error");
    }
    setBusy(false);
  };
  const copy = async () => {
    if (!url) return;
    try {
      await copyToClipboard(url);
      toast("Link copied");
    } catch (e) {
      toast(message(e), "error");
    }
  };

  return (
    <Card className="space-y-3 p-4 text-sm">
      <p className="text-muted">
        See your Groupy plans in Google Calendar, Apple Calendar or Outlook: the group events you take part in, your &quot;Just me&quot; events and your groups&apos;
        birthdays and anniversaries. Calendar apps refresh it on their own schedule (Google: every few hours).
      </p>
      {!url ? (
        <Button variant="secondary" disabled={busy} onClick={() => void load(false)}>
          {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
          Get my calendar link
        </Button>
      ) : (
        <>
          <div className="flex gap-2">
            <input readOnly value={url} aria-label="Your calendar link" className={`${inputClass} font-mono text-xs`} onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => void copy()} aria-label="Copy calendar link">
              <Copy size={16} aria-hidden />
              Copy
            </Button>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-muted">
            <li>
              <b className="text-ink">Google Calendar</b> (on a computer): Other calendars &gt; + &gt; From URL &gt; paste the link.
            </li>
            <li>
              <b className="text-ink">iPhone, iPad or Mac</b>:{" "}
              <a className="font-semibold text-accent underline" href={url.replace(/^https:/, "webcal:")}>
                open this link
              </a>{" "}
              and choose Subscribe.
            </li>
            <li>
              <b className="text-ink">Outlook</b>: Add calendar &gt; Subscribe from web &gt; paste the link.
            </li>
          </ul>
          <p className="font-semibold text-warn">Treat this link like a password: anyone who has it can see these plans.</p>
          <Button variant="ghost" disabled={busy} onClick={() => void load(true)}>
            <RotateCcw size={16} aria-hidden /> Make a new link
          </Button>
        </>
      )}
    </Card>
  );
}

export function DataSection() {
  const { repo, run, toast } = useData();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const json = JSON.stringify(await repo.exportAll(), null, 2);
      const how = await saveFile(`groupy-data-${today()}.json`, "application/json", json);
      toast(how === "saved" ? "Your data is downloading" : "Choose where to save your data");
    } catch (e) {
      toast(`Couldn't export your data: ${message(e)}`, "error");
    }
    setBusy(false);
  };
  const reset = () => {
    if (!confirm("Reset the demo? Everything you changed on this device goes back to the sample data.")) return;
    void run((r) => r.resetDemo(), "Demo data reset");
  };
  return (
    <Card className="space-y-3 p-4 text-sm">
      <p className="text-muted">A copy of everything you own or can see in Groupy, as a JSON file.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => void download()}>
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Download size={16} aria-hidden />}
          Download my data
        </Button>
        {repo.mode === "demo" && (
          <Button variant="danger" onClick={reset}>
            <RotateCcw size={16} aria-hidden /> Reset demo data
          </Button>
        )}
      </div>
    </Card>
  );
}

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run } = useData();
  const [password, setPassword] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => {
    setPassword("");
    setConfirmPw("");
    setError(null);
    onClose();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 6) return setError("Your password needs at least 6 characters.");
    if (password !== confirmPw) return setError("The two passwords don't match.");
    setError(null);
    setBusy(true);
    const ok = await run((r) => r.updatePassword(password), "Password changed");
    setBusy(false);
    if (ok) close();
  };
  return (
    <Sheet open={open} onClose={close} title="Change password">
      <form onSubmit={submit} className="space-y-4 px-5 pb-6">
        <Field label="New password" hint="At least 6 characters.">
          <Input type="password" required minLength={6} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Repeat new password">
          <Input type="password" required minLength={6} maxLength={72} autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
          Save new password
        </Button>
      </form>
    </Sheet>
  );
}

export function AccountSection() {
  const { repo, auth, toast } = useData();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const email = auth?.kind === "signed-in" ? auth.email : null;

  const signOut = async () => {
    setBusy(true);
    // This device must stop getting this account's reminders, or the next person to use it would see them.
    await unsubscribeOnSignOut(repo);
    if (isNative()) await clearLocalNotifications().catch(() => undefined);
    try {
      await repo.signOut();
    } catch (e) {
      toast(`Couldn't sign out: ${message(e)}`, "error");
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3 p-4 text-sm">
      <div>
        <div className="text-xs font-bold text-muted">Signed in as</div>
        <div className="truncate font-bold">{email ?? "Your account"}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setChanging(true)}>
          <KeyRound size={16} aria-hidden /> Change password
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void signOut()}>
          {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LogOut size={16} aria-hidden />}
          Sign out
        </Button>
      </div>
      <ChangePassword open={changing} onClose={() => setChanging(false)} />
    </Card>
  );
}
