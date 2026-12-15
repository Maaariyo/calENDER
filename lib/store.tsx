"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scheduleLocalNotifications, isNative, localNotificationsOn } from "./native.ts";
import { planNotifications } from "./reminders.ts";
import { ConflictError, getRepo, OfflineError, type AuthState, type Repo } from "./repo/index.ts";
import type { BusyBlock, Data, GEvent } from "./types.ts";

/** The event sheet is global so any screen (calendar, home, find-a-time, quick add) can open it. */
export type Editor =
  | {
      kind: "event";
      /** Existing event to view/edit. */
      event?: GEvent;
      /** Which instance was tapped (for "Skip this date"). */
      date?: string;
      /** Prefill for a new event (from quick add, find a time, a tapped calendar slot). */
      draft?: Partial<GEvent>;
      /** Open straight into edit mode for an existing event. */
      edit?: boolean;
    }
  | null;

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void };
}

/** Which groups the screens show: "all" or one group id. Remembered on this device. */
export type Scope = "all" | string;

interface Store {
  repo: Repo;
  auth: AuthState | null;
  data: Data | null;
  loadError: string | null;
  refresh: () => Promise<void>;
  /** Runs a write, reloads data, and turns failures into a toast. Resolves true on success. */
  run: (fn: (repo: Repo) => Promise<unknown>, success?: string) => Promise<boolean>;
  toasts: Toast[];
  toast: (text: string, tone?: Toast["tone"], action?: Toast["action"]) => void;
  editor: Editor;
  setEditor: (e: Editor) => void;
  scope: Scope;
  setScope: (s: Scope) => void;
  /** Bumps whenever data reloads; hooks that fetch extra data (busy blocks) depend on it. */
  version: number;
  /** Re-renders every minute so "in 3 h" and "now" stay current. */
  now: Date;
}

const Ctx = createContext<Store | null>(null);
const SCOPE_KEY = "groupy.scope";

export function StoreProvider({ children }: { children: ReactNode }) {
  const repo = useMemo(() => getRepo(), []);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [scope, setScopeState] = useState<Scope>("all");
  const [version, setVersion] = useState(0);
  const toastId = useRef(0);

  useEffect(() => {
    const saved = localStorage.getItem(SCOPE_KEY);
    if (saved) setScopeState(saved);
  }, []);
  const setScope = useCallback((s: Scope) => {
    setScopeState(s);
    localStorage.setItem(SCOPE_KEY, s);
  }, []);
  // A remembered group that no longer exists (left, deleted) falls back to all groups.
  useEffect(() => {
    if (data && scope !== "all" && !data.groups.some((g) => g.id === scope)) setScope("all");
  }, [data, scope, setScope]);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info", action?: Toast["action"]) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, tone, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 6000 : tone === "error" ? 5000 : 2500);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const a = await repo.getAuth();
      setAuth(a);
      if (a.kind === "signed-in" && a.notice) toast(a.notice, "error");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      setAuth({ kind: "signed-out" });
    }
  }, [repo, toast]);

  const refresh = useCallback(async () => {
    try {
      setData(await repo.load());
      setVersion((v) => v + 1);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [repo]);

  useEffect(() => {
    void refreshAuth();
    return repo.onAuthChange(() => void refreshAuth());
  }, [repo, refreshAuth]);

  // The service worker keeps the app's pages so it opens with no signal (web production builds only;
  // the native apps already bundle every file).
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator && !isNative()) {
      navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Offline support unavailable", e));
    }
  }, []);

  const signedIn = auth?.kind === "signed-in";
  useEffect(() => {
    if (!signedIn) return setData(null);
    void refresh();
    // Someone in a group may have changed something: reload when the app comes back and on live changes.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 600);
    };
    const onFocus = () => document.visibilityState === "visible" && soon();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("online", soon);
    const unsubscribe = repo.subscribe(soon);
    const tick = setInterval(() => setNow(new Date()), 60_000);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("online", soon);
      unsubscribe();
      clearInterval(tick);
    };
  }, [signedIn, refresh, repo]);

  // Keep reminders in step with the data, a moment after the last change. Never from the offline copy.
  // Web (hosted): the server's push queue. Native apps: notifications scheduled on the phone (works in demo mode too).
  const syncError = useRef("");
  useEffect(() => {
    if (!data || data.offlineSince) return;
    const timer = setTimeout(async () => {
      const list = planNotifications(data, new Date());
      try {
        if (isNative()) {
          if (await localNotificationsOn()) await scheduleLocalNotifications(list);
        } else if (repo.mode === "supabase") {
          await repo.syncNotifications(list);
        }
        syncError.current = "";
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // Say it once, not on every change: a silent failure would mean reminders quietly stop.
        if (message !== syncError.current && !(e instanceof OfflineError)) toast(`Reminders couldn't be updated: ${message}`, "error");
        syncError.current = message;
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [data, repo, toast]);

  const run = useCallback(
    async (fn: (r: Repo) => Promise<unknown>, success?: string) => {
      try {
        await fn(repo);
        await refresh();
        if (success) toast(success);
        return true;
      } catch (e) {
        if (e instanceof ConflictError) await refresh();
        toast(e instanceof Error ? e.message : String(e), "error");
        return false;
      }
    },
    [repo, refresh, toast],
  );

  const value: Store = { repo, auth, data, loadError, refresh, run, toasts, toast, editor, setEditor, scope, setScope, version, now };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
}

/** For screens that render only once data has loaded (AppShell guarantees it). */
export function useData(): Store & { data: Data } {
  const s = useStore();
  if (!s.data) throw new Error("Data not loaded");
  return s as Store & { data: Data };
}

/**
 * Other members' busy blocks for my groups over [from, to). Re-fetches when the range or the data changes.
 * Returns [] while loading or on error (the calendar still works without them).
 */
export function useBusy(from: Date, to: Date): BusyBlock[] {
  const { repo, data, version } = useStore();
  const [blocks, setBlocks] = useState<BusyBlock[]>([]);
  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  const groupKey = data ? data.groups.map((g) => g.id).join(",") : "";
  useEffect(() => {
    if (!groupKey || data?.offlineSince) return setBlocks([]);
    let live = true;
    repo.loadBusy(groupKey.split(","), fromIso, toIso).then(
      (b) => live && setBlocks(b),
      () => live && setBlocks([]),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, groupKey, fromIso, toIso, version]);
  return blocks;
}
