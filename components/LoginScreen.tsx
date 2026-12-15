"use client";

import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { GroupyMark } from "./shell/Logo";
import { Button, Field, Input } from "./ui";

const MIN_PASSWORD = 6;

function Frame({ title, sub, children, onSubmit }: { title: string; sub: ReactNode; children: ReactNode; onSubmit: (e: FormEvent) => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <form className="w-full max-w-sm space-y-4" onSubmit={onSubmit}>
        <div className="flex flex-col items-center pb-2 text-center">
          <GroupyMark size={56} />
          <div className="mt-3 text-sm font-extrabold tracking-[0.2em] text-muted uppercase">Groupy</div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted">{sub}</p>
        </div>
        {children}
      </form>
    </main>
  );
}

function Message({ tone, children }: { tone: "error" | "ok" | "warn"; children: ReactNode }) {
  const styles = { error: "border-danger/40 text-danger", ok: "border-ok/40 text-ok", warn: "border-warn/40 text-warn" }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-sm ${styles}`}>
      {tone === "ok" ? <CircleCheck size={18} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={18} className="mt-px shrink-0" aria-hidden />}
      <span className="text-ink">{children}</span>
    </p>
  );
}

/** Turns raw errors into plain words. Repo errors are already written for people; network failures are not. */
function plain(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (!msg) return "Something went wrong. Please try again.";
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return "Couldn't reach the server. Check your connection and try again.";
  return msg;
}

/** Runs a form action, showing a spinner and any error. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(plain(err));
    }
    setBusy(false);
  };
  return { busy, error, setError, submit };
}

type Mode = "in" | "up" | "reset";

/** Hosted mode: email + password accounts. Demo mode never shows this (it is always signed in). */
export function LoginScreen({ notice: linkNotice }: { notice?: string }) {
  const { repo } = useStore();
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, setError, submit } = useSubmit();
  const switchTo = (m: Mode) => {
    setMode(m);
    setNotice(null);
    setError(null);
  };

  const action = submit(async () => {
    const mail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error("Enter your email address, like name@example.com.");
    if (mode === "reset") {
      await repo.requestPasswordReset(mail);
      // The server does not reveal whether an account exists, and neither do we.
      setNotice("If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.");
      return;
    }
    if (password.length < MIN_PASSWORD) throw new Error(`Your password needs at least ${MIN_PASSWORD} characters.`);
    if (mode === "in") {
      await repo.signIn(mail, password);
      return;
    }
    const display = name.trim();
    if (!display) throw new Error("Tell us your name, so your groups know who you are.");
    const result = await repo.signUp(mail, password, display);
    if (result === "check-email") {
      setNotice("Almost there: open the link we emailed you to confirm your address, then sign in here.");
      setMode("in");
      setPassword("");
    }
  });

  const title = mode === "reset" ? "Reset your password" : mode === "up" ? "Create your account" : "Welcome back";
  const sub =
    mode === "reset"
      ? "We'll email you a link to choose a new one."
      : mode === "up"
        ? "One calendar for your people: up to 6 per group, as many groups as you like."
        : "Sign in to see your groups' plans.";

  return (
    <Frame title={title} sub={sub} onSubmit={action}>
      {linkNotice && !notice && <Message tone="warn">{linkNotice}</Message>}
      {mode === "up" && (
        <Field label="Your name" hint="How you show up in your groups. You can change it per group later.">
          <Input required maxLength={40} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <Field label="Email">
        <Input type="email" required autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {mode !== "reset" && (
        <Field label="Password" hint={mode === "up" ? `At least ${MIN_PASSWORD} characters.` : undefined}>
          <Input
            type="password"
            required
            minLength={MIN_PASSWORD}
            maxLength={72}
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      )}
      {error && <Message tone="error">{error}</Message>}
      {notice && <Message tone="ok">{notice}</Message>}
      <Button type="submit" className="w-full py-3" disabled={busy}>
        {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
        {mode === "in" ? "Sign in" : mode === "up" ? "Create account" : "Send reset link"}
      </Button>
      <div className="flex flex-col items-center gap-1 text-sm font-semibold text-muted">
        {mode === "in" && (
          <button type="button" className="min-h-11 px-3 underline hover:text-ink" onClick={() => switchTo("reset")}>
            Forgot password?
          </button>
        )}
        <button type="button" className="min-h-11 px-3 underline hover:text-ink" onClick={() => switchTo(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "New here? Create an account" : "Back to sign in"}
        </button>
      </div>
    </Frame>
  );
}

/** Shown after opening a password-reset link: the person is signed in but must choose a new password first. */
export function SetPasswordScreen({ email }: { email: string | null }) {
  const { repo } = useStore();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { busy, error, submit } = useSubmit();
  const mismatch = confirm.length > 0 && confirm !== password;

  const action = submit(async () => {
    if (password.length < MIN_PASSWORD) throw new Error(`Your password needs at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) throw new Error("The two passwords don't match.");
    await repo.updatePassword(password);
  });

  return (
    <Frame title="Set a new password" sub={email ? `For ${email}` : "Choose a new password for your account."} onSubmit={action}>
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`}>
        <Input type="password" required minLength={MIN_PASSWORD} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Repeat new password">
        <Input
          type="password"
          required
          minLength={MIN_PASSWORD}
          maxLength={72}
          autoComplete="new-password"
          aria-invalid={mismatch}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </Field>
      {mismatch && <Message tone="error">The two passwords don&apos;t match.</Message>}
      {error && !mismatch && <Message tone="error">{error}</Message>}
      <Button type="submit" className="w-full py-3" disabled={busy || mismatch || !confirm}>
        {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
        Save password
      </Button>
      <button type="button" className="min-h-11 w-full text-sm font-semibold text-muted underline hover:text-ink" onClick={() => void repo.signOut()}>
        Cancel and sign out
      </button>
    </Frame>
  );
}
