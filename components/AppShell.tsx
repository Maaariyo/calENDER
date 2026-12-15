"use client";

import { CalendarDays, CircleAlert, CircleCheck, House, ListChecks, LoaderCircle, RefreshCw, Settings, Sparkles, Users, WifiOff, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtDate, fmtTime, ymd } from "@/lib/dates";
import { exitApp, initNative, onBackButton } from "@/lib/native";
import { initials } from "@/lib/people";
import { useStore } from "@/lib/store";
import type { Data } from "@/lib/types";
import { EventSheet } from "./EventSheet";
import { LoginScreen, SetPasswordScreen } from "./LoginScreen";
import { GroupyMark, GroupyWordmark } from "./shell/Logo";
import { clearPendingJoin, cleanToken, joinHref, readPendingJoin, savePendingJoin } from "./shell/pendingJoin";
import { Button, cx } from "./ui";

interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** Other paths that light this item up (the Group page belongs to Groups). */
  also?: string[];
}

const NAV: NavItem[] = [
  { href: "/", label: "Home", Icon: House },
  { href: "/calendar/", label: "Calendar", Icon: CalendarDays },
  { href: "/lists/", label: "Lists", Icon: ListChecks },
  { href: "/together/", label: "Together", Icon: Sparkles },
  { href: "/groups/", label: "Groups", Icon: Users, also: ["/group/"] },
];
const SETTINGS: NavItem = { href: "/settings/", label: "Settings", Icon: Settings };

/** "/calendar" and "/calendar/" are the same page (trailingSlash: true). */
function norm(path: string | null): string {
  const p = (path ?? "/").replace(/\/+$/, "");
  return p === "" ? "/" : p;
}

function isActive(pathname: string | null, item: NavItem): boolean {
  const path = norm(pathname);
  return [item.href, ...(item.also ?? [])].some((href) => {
    const base = norm(href);
    return base === "/" ? path === "/" : path === base || path.startsWith(`${base}/`);
  });
}

export function AppShell({ children }: { children: ReactNode }) {
  const { auth, data, loadError, refresh, repo, editor, setEditor } = useStore();
  const pathname = usePathname();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const editorRef = useRef(editor);
  editorRef.current = editor;

  // Native apps: black status bar; reminder taps open their page through the router.
  useEffect(() => initNative({ navigate: (path) => routerRef.current.push(path) }), []);

  // Android back button: close the event editor, else any open sheet, else go back, else leave the app.
  useEffect(
    () =>
      onBackButton((canGoBack) => {
        if (editorRef.current) return setEditor(null);
        if (document.querySelector('[role="dialog"]')) {
          // Every Sheet closes on Escape (components/Sheet.tsx).
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          return;
        }
        if (canGoBack) window.history.back();
        else exitApp();
      }),
    [setEditor],
  );

  // An invite link opened while signed out: keep the token through sign-in / sign-up, then reopen the invite.
  useEffect(() => {
    if (!auth) return;
    const onGroups = norm(pathname) === "/groups";
    const token = onGroups ? cleanToken(new URLSearchParams(window.location.search).get("join")) : null;
    if (auth.kind === "signed-out") {
      if (token) savePendingJoin(token);
      return;
    }
    if (auth.kind !== "signed-in") return;
    const saved = readPendingJoin();
    if (!saved) return;
    clearPendingJoin(); // used once: leaving the invite does not bring the person back to it
    if (token !== saved) routerRef.current.replace(joinHref(saved));
  }, [auth, pathname]);

  if (!auth) return <FullScreenLoader />;
  if (auth.kind === "signed-out") {
    const invited = readPendingJoin() !== null || (norm(pathname) === "/groups" && typeof window !== "undefined" && new URLSearchParams(window.location.search).has("join"));
    return <LoginScreen notice={auth.notice ?? loadError ?? (invited ? "Sign in or create an account to join the group you were invited to." : undefined)} />;
  }
  if (auth.kind === "recovery") return <SetPasswordScreen email={auth.email} />;
  if (!data) {
    return loadError ? (
      <main className="grid min-h-dvh place-items-center bg-paper p-6 text-center">
        <div className="max-w-sm">
          <GroupyMark size={48} className="mx-auto" />
          <h1 className="mt-4 text-lg font-extrabold">Couldn&apos;t load your groups</h1>
          <p className="mt-1 text-sm text-muted" role="alert">
            {loadError}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button onClick={() => void refresh()}>
              <RefreshCw size={16} aria-hidden /> Retry
            </Button>
            {repo.mode === "supabase" && (
              <Button variant="secondary" onClick={() => void repo.signOut()}>
                Sign out
              </Button>
            )}
          </div>
        </div>
      </main>
    ) : (
      <Skeleton />
    );
  }

  return (
    <div className="min-h-dvh bg-paper">
      <a
        href="#main"
        className="sr-only z-[1200] rounded-xl bg-accent px-4 py-2 font-bold text-on-accent focus:not-sr-only focus:fixed focus:top-[max(0.5rem,env(safe-area-inset-top))] focus:left-2"
      >
        Skip to content
      </a>
      <Sidebar pathname={pathname} demo={repo.mode === "demo"} email={auth.email} />
      <div className="md:pl-60">
        <TopBar data={data} demo={repo.mode === "demo"} />
        {data.offlineSince && <OfflineBanner since={data.offlineSince} format={data.me.profile.settings.time_format} />}
        {loadError && !data.offlineSince && <RefreshBanner message={loadError} onRetry={() => void refresh()} />}
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-5xl pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(5.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] outline-none md:px-8 md:pt-8 md:pb-12"
        >
          {children}
        </main>
      </div>
      <TabBar pathname={pathname} />
      <EventSheet />
      <Toasts />
    </div>
  );
}

function Sidebar({ pathname, demo, email }: { pathname: string | null; demo: boolean; email: string | null }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-[800] hidden w-60 flex-col border-r border-line bg-card px-3 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 md:flex">
      <div className="flex items-center gap-2 px-2 pb-6">
        <Link href="/" className="rounded-xl focus-visible:outline-2 focus-visible:outline-accent" aria-label="Groupy home">
          <GroupyWordmark size={28} />
        </Link>
        {demo && <DemoPill />}
      </div>
      <nav aria-label="Main" className="space-y-1">
        {[...NAV, SETTINGS].map((item) => {
          const active = isActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                active ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink",
              )}
            >
              <item.Icon size={20} strokeWidth={active ? 2.4 : 2} aria-hidden className={active ? "text-accent" : undefined} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto px-2 text-xs text-muted">
        {demo ? (
          <p>
            <b className="text-ink">Demo mode.</b> Sample data, saved on this device only.
          </p>
        ) : (
          email && (
            <p className="truncate" title={email}>
              Signed in as <b className="text-ink">{email}</b>
            </p>
          )
        )}
      </div>
    </aside>
  );
}

function DemoPill() {
  return <span className="rounded-full border border-warn/50 px-2 py-0.5 text-[11px] font-extrabold tracking-wide text-warn uppercase">Demo</span>;
}

function TopBar({ data, demo }: { data: Data; demo: boolean }) {
  const { display_name, emoji } = data.me.profile;
  const name = display_name || data.me.email?.split("@")[0] || "You";
  return (
    <header className="sticky top-0 z-[700] flex items-center gap-2 border-b border-line bg-paper/90 pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] backdrop-blur md:hidden">
      <Link href="/" aria-label="Groupy home" className="flex min-h-14 items-center rounded-xl focus-visible:outline-2 focus-visible:outline-accent">
        <GroupyWordmark size={26} />
      </Link>
      {demo && <DemoPill />}
      <Link
        href="/settings/"
        aria-label={`Settings (${name})`}
        title="Settings"
        className="ml-auto grid h-11 w-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-sm font-extrabold text-on-accent" aria-hidden>
          {emoji ? <span className="text-lg leading-none">{emoji}</span> : initials(name)}
        </span>
      </Link>
    </header>
  );
}

function TabBar({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-[900] flex border-t border-line bg-card/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur md:hidden"
    >
      {NAV.map((item) => {
        const active = isActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "relative flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-bold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
              active ? "text-ink" : "text-muted",
            )}
          >
            <span className={cx("grid h-8 w-14 place-items-center rounded-full transition-colors", active && "bg-accent/15")}>
              <item.Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden className={active ? "text-accent" : undefined} />
            </span>
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function OfflineBanner({ since, format }: { since: string; format: "12h" | "24h" }) {
  const d = new Date(since);
  const when = Number.isNaN(d.getTime()) ? "earlier" : `${fmtDate(ymd(d))}, ${fmtTime(d, format)}`;
  return (
    <div role="status" className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-[650] flex items-center justify-center gap-2 border-b border-warn/30 bg-card px-4 py-2 text-center text-sm font-semibold text-warn md:top-0">
      <WifiOff size={16} aria-hidden className="shrink-0" />
      <span>
        Offline: showing your copy from {when}. Changes need a connection.
      </span>
    </div>
  );
}

function RefreshBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-center gap-3 border-b border-danger/30 bg-card px-4 py-2 text-sm">
      <CircleAlert size={16} aria-hidden className="shrink-0 text-danger" />
      <span className="min-w-0">Couldn&apos;t refresh: {message}</span>
      <button type="button" onClick={onRetry} className="min-h-11 shrink-0 px-2 font-bold text-accent underline">
        Retry
      </button>
    </div>
  );
}

function Toasts() {
  const { toasts } = useStore();
  const [hidden, setHidden] = useState<number[]>([]);
  // Forget dismissed ids once their toast has expired from the store.
  useEffect(() => {
    setHidden((h) => {
      const next = h.filter((id) => toasts.some((t) => t.id === id));
      return next.length === h.length ? h : next;
    });
  }, [toasts]);
  const shown = toasts.filter((t) => !hidden.includes(t.id));
  const hide = (id: number) => setHidden((h) => [...h, id]);
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[1100] flex flex-col items-center gap-2 px-4"
    >
      {shown.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className={cx(
            "animate-sheet pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border bg-raised py-2 pr-1.5 pl-3.5 text-sm font-semibold text-ink shadow-lg shadow-black",
            t.tone === "error" ? "border-danger/60" : "border-line",
          )}
        >
          {t.tone === "error" ? <CircleAlert size={18} aria-hidden className="shrink-0 text-danger" /> : <CircleCheck size={18} aria-hidden className="shrink-0 text-ok" />}
          <span className="sr-only">{t.tone === "error" ? "Error:" : ""}</span>
          <span className="min-w-0 flex-1 py-1.5">{t.text}</span>
          {t.action && (
            <button
              type="button"
              className="min-h-11 shrink-0 rounded-xl px-3 font-extrabold text-accent hover:bg-white/5"
              onClick={() => {
                t.action?.run();
                hide(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white/5 hover:text-ink" onClick={() => hide(t.id)}>
            <X size={16} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}

function FullScreenLoader() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper" aria-busy="true">
      <div className="flex flex-col items-center gap-4">
        <GroupyMark size={56} />
        <LoaderCircle className="animate-spin text-muted" aria-hidden />
        <span className="sr-only" role="status">
          Loading…
        </span>
      </div>
    </main>
  );
}

/** Signed in, data on its way: the shape of the app, so nothing jumps when it arrives. */
function Skeleton() {
  const bar = "rounded-xl bg-raised motion-safe:animate-pulse";
  return (
    <div className="min-h-dvh bg-paper" aria-busy="true">
      <span className="sr-only" role="status">
        Loading your groups…
      </span>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-2 border-r border-line bg-card px-3 pt-5 md:flex">
        <div className="px-2 pb-6">
          <GroupyWordmark size={28} />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={cx(bar, "h-10")} />
        ))}
      </aside>
      <div className="md:pl-60">
        <div className="flex min-h-14 items-center border-b border-line px-4 pt-[env(safe-area-inset-top)] md:hidden">
          <GroupyWordmark size={26} />
        </div>
        <div className="mx-auto max-w-5xl space-y-4 px-4 pt-6 md:px-8 md:pt-8" aria-hidden>
          <div className={cx(bar, "h-8 w-56")} />
          <div className={cx(bar, "h-4 w-40")} />
          <div className="flex gap-2">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={cx(bar, "h-9 w-24 rounded-full")} />
            ))}
          </div>
          <div className={cx(bar, "h-14")} />
          <div className={cx(bar, "h-28")} />
          <div className={cx(bar, "h-48")} />
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 flex h-[calc(4rem+env(safe-area-inset-bottom))] border-t border-line bg-card md:hidden" aria-hidden />
    </div>
  );
}
