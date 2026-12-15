// Bridge to the Android/iOS apps (Capacitor). Every function is safe to call in a normal browser and during the
// static prerender (no window): there it reports "web" and does nothing. The Capacitor plugins load with dynamic
// imports, so the website never downloads them unless it runs inside the app.
import type { PlannedNotification } from "./types.ts";

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };
type BridgeWindow = Window & {
  Capacitor?: CapacitorGlobal;
  androidBridge?: unknown;
  webkit?: { messageHandlers?: { bridge?: unknown } };
};
type Removable = { remove: () => Promise<void> };

/** The soonest this many reminders are scheduled on the phone (iOS keeps at most 64 pending). */
export const MAX_LOCAL_NOTIFICATIONS = 60;

const PREF_KEY = "groupy.native.notifications"; // "on" | "off": the person's choice on this phone
const IDS_KEY = "groupy.native.ids"; // ids of the notifications Groupy scheduled last time
const SIG_KEY = "groupy.native.sig"; // what was scheduled last time, to skip identical re-schedules
const CHANNEL_ID = "groupy-reminders";
const MAX_ID = 2_147_483_647; // Android notification ids are 32-bit signed ints

const loadNotifications = async () => (await import("@capacitor/local-notifications")).LocalNotifications;
const loadApp = async () => (await import("@capacitor/app")).App;
const loadStatusBar = async () => await import("@capacitor/status-bar");

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the next schedule simply cancels by looking at what is pending */
  }
}

/** "android" | "ios" | "web". */
export function platform(): "android" | "ios" | "web" {
  if (typeof window === "undefined") return "web";
  const w = window as BridgeWindow;
  // The app's native shell injects window.Capacitor before any page script runs, and it answers exactly what
  // Capacitor.getPlatform() from @capacitor/core answers. The bridge objects are the fallback core itself uses.
  const reported = w.Capacitor?.getPlatform?.();
  if (reported === "android" || reported === "ios") return reported;
  if (reported === "web") return "web";
  if (w.androidBridge) return "android";
  if (w.webkit?.messageHandlers?.bridge) return "ios";
  return "web";
}

/** True inside the Android or iOS app. */
export function isNative(): boolean {
  return platform() !== "web";
}

// ---------------------------------------------------------------------------------------------------------------
// App start-up: status bar, notification taps

let navigateTo: ((path: string) => void) | null = null;
let tapListener: Promise<unknown> | null = null;

/** Only ever a path inside the app ("/calendar/?date=…"); anything else opens Home. */
function safePath(url: unknown): string {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\") ? url : "/";
}

function openInApp(url: unknown) {
  const path = safePath(url);
  if (navigateTo) navigateTo(path);
  else window.location.assign(path);
}

/** Tapping a reminder opens its page. Capacitor keeps a tap that launched the app until this listener exists. */
function ensureTapListener(): Promise<unknown> | null {
  if (!isNative() || tapListener) return tapListener;
  tapListener = loadNotifications()
    .then((LN) => LN.addListener("localNotificationActionPerformed", (action) => openInApp(action.notification?.extra?.url)))
    .catch((e) => {
      tapListener = null;
      console.warn("Couldn't listen for notification taps", e);
    });
  return tapListener;
}

async function styleStatusBar() {
  try {
    const { StatusBar, Style } = await loadStatusBar();
    await StatusBar.setStyle({ style: Style.Dark }); // light text on the black app
    if (platform() === "android") await StatusBar.setBackgroundColor({ color: "#000000" });
  } catch (e) {
    console.warn("Couldn't style the status bar", e);
  }
}

/**
 * Call once when the app shell mounts. In the apps: black status bar, and reminder taps navigate with `navigate`
 * (the router), falling back to a full page load. Returns a cleanup. No-op on the web.
 */
export function initNative(opts: { navigate: (path: string) => void }): () => void {
  if (!isNative()) return () => {};
  const nav = opts.navigate;
  navigateTo = nav;
  void ensureTapListener();
  void styleStatusBar();
  return () => {
    if (navigateTo === nav) navigateTo = null;
  };
}

/**
 * Android hardware back button. While at least one handler is registered the default (close the app) is off,
 * so the handler decides: close a sheet, go back, or call exitApp(). Returns an unsubscribe. No-op elsewhere.
 */
export function onBackButton(handler: (canGoBack: boolean) => void): () => void {
  if (platform() !== "android") return () => {};
  let handle: Removable | null = null;
  let gone = false;
  loadApp()
    .then((App) => App.addListener("backButton", (e) => handler(e.canGoBack)))
    .then((h) => {
      if (gone) void h.remove();
      else handle = h;
    })
    .catch((e) => console.warn("Couldn't listen for the back button", e));
  return () => {
    gone = true;
    void handle?.remove();
    handle = null;
  };
}

/** Closes the Android app (used when the back button has nowhere left to go). */
export function exitApp(): void {
  if (!isNative()) return;
  loadApp()
    .then((App) => App.exitApp())
    .catch((e) => console.warn("Couldn't close the app", e));
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders scheduled on the phone

/** Whether the user turned on phone notifications in Groupy (and the OS still allows them). */
export async function localNotificationsOn(): Promise<boolean> {
  if (!isNative() || read(PREF_KEY) !== "on") return false;
  try {
    const LN = await loadNotifications();
    return (await LN.checkPermissions()).display === "granted";
  } catch {
    return false;
  }
}

async function ensureChannel() {
  if (platform() !== "android") return;
  try {
    const LN = await loadNotifications();
    await LN.createChannel({ id: CHANNEL_ID, name: "Reminders", description: "Events, birthdays, list items due and the weekly digest", importance: 4, visibility: 0, vibration: true });
  } catch (e) {
    console.warn("Couldn't create the reminders channel", e);
  }
}

/** Asks the OS for permission and remembers the choice. Returns whether notifications are now on. */
export async function enableLocalNotifications(): Promise<boolean> {
  if (!isNative()) return false;
  const LN = await loadNotifications();
  let status = await LN.checkPermissions();
  if (status.display !== "granted") status = await LN.requestPermissions();
  const on = status.display === "granted";
  write(PREF_KEY, on ? "on" : "off");
  if (on) {
    await ensureChannel();
    void ensureTapListener();
  }
  return on;
}

export async function disableLocalNotifications(): Promise<void> {
  write(PREF_KEY, "off");
  await clearLocalNotifications();
}

function previousIds(): number[] {
  try {
    const parsed: unknown = JSON.parse(read(IDS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

/** Cancels every notification Groupy scheduled on this phone, keeping the on/off choice (used at sign-out). */
export async function clearLocalNotifications(): Promise<void> {
  if (!isNative()) return;
  const LN = await loadNotifications();
  const ids = new Set(previousIds());
  try {
    for (const p of (await LN.getPending()).notifications) if (p.extra?.groupy === true) ids.add(p.id);
  } catch {
    /* cancel what we remember */
  }
  if (ids.size) await LN.cancel({ notifications: [...ids].map((id) => ({ id })) });
  write(IDS_KEY, null);
  write(SIG_KEY, null);
}

/**
 * Shows a test notification on this phone in about 5 seconds (Settings > Send a test). Not one of the planned
 * reminders, so re-planning leaves it alone. Returns false when notifications aren't allowed.
 */
export async function sendTestLocalNotification(): Promise<boolean> {
  if (!isNative()) return false;
  const LN = await loadNotifications();
  if ((await LN.checkPermissions()).display !== "granted") return false;
  await ensureChannel();
  void ensureTapListener();
  await LN.schedule({
    notifications: [
      {
        id: hashId("groupy:test"),
        title: "Groupy reminders are on",
        body: "This is what a reminder looks like. Tap to open Groupy.",
        schedule: { at: new Date(Date.now() + 5_000), allowWhileIdle: true },
        extra: { groupyTest: true, url: "/settings/" },
        autoCancel: true,
        ...(platform() === "android" ? { channelId: CHANNEL_ID, isExactNotification: false } : {}),
      },
    ],
  });
  return true;
}

/** Stable positive 31-bit id from a notification key (FNV-1a). */
function hashId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % (MAX_ID - 1)) + 1;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Replaces every notification Groupy scheduled on this phone with `list` (soonest 60, the iOS limit is 64). */
export async function scheduleLocalNotifications(list: PlannedNotification[]): Promise<void> {
  if (!isNative()) return;
  const LN = await loadNotifications();
  // Never prompt from a background re-schedule: permission is asked only when the person taps "Turn on".
  if ((await LN.checkPermissions()).display !== "granted") return;
  void ensureTapListener();

  const now = Date.now();
  const soonest = list
    .map((n) => ({ n, at: Date.parse(n.fire_at) }))
    .filter((x) => Number.isFinite(x.at) && x.at > now + 5_000)
    .sort((a, b) => a.at - b.at || (a.n.key < b.n.key ? -1 : 1))
    .slice(0, MAX_LOCAL_NOTIFICATIONS);
  const used = new Set<number>();
  const planned = soonest.map(({ n, at }) => {
    let id = hashId(n.key);
    while (used.has(id)) id = id >= MAX_ID ? 1 : id + 1;
    used.add(id);
    return { id, at, key: n.key, title: clip(n.title || "Reminder", 120), body: clip(n.body ?? "", 300), url: safePath(n.url) };
  });

  const signature = JSON.stringify(planned.map((p) => [p.id, p.at, p.title, p.body, p.url]));
  const remembered = new Set(previousIds());
  let pending: { id: number; extra?: { groupy?: unknown } }[] = [];
  try {
    pending = (await LN.getPending()).notifications;
  } catch {
    /* fall back to the remembered ids */
  }
  const ours = pending.filter((p) => p.extra?.groupy === true || remembered.has(p.id));
  const pendingIds = new Set(ours.map((p) => p.id));
  // Same reminders as last time and all still waiting: nothing to do (saves work on every data reload).
  if (signature === read(SIG_KEY) && planned.every((p) => pendingIds.has(p.id))) return;

  const cancel = new Set([...remembered, ...pendingIds]);
  if (cancel.size) await LN.cancel({ notifications: [...cancel].map((id) => ({ id })) });
  write(IDS_KEY, "[]");
  write(SIG_KEY, null);
  if (planned.length === 0) {
    write(SIG_KEY, signature);
    return;
  }

  // Exact alarms only when Android already allows them: asking would open a system settings screen mid-use.
  let exact = false;
  if (platform() === "android") {
    try {
      exact = (await LN.checkExactNotificationSetting()).exact_alarm === "granted";
    } catch {
      exact = false;
    }
    await ensureChannel();
  }

  await LN.schedule({
    notifications: planned.map((p) => ({
      id: p.id,
      title: p.title,
      body: p.body,
      largeBody: p.body || undefined,
      schedule: { at: new Date(p.at), allowWhileIdle: true },
      extra: { groupy: true, url: p.url, key: p.key },
      autoCancel: true,
      ...(platform() === "android" ? { channelId: CHANNEL_ID, isExactNotification: exact } : {}),
    })),
  });
  write(IDS_KEY, JSON.stringify(planned.map((p) => p.id)));
  write(SIG_KEY, signature);
}

// ---------------------------------------------------------------------------------------------------------------
// Sharing, files, links

/** Copies text to the clipboard (with a fallback for older webviews). Throws a plain-words error when it can't. */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* older webviews: try the selection-based copy */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  if (!ok) throw new Error("Couldn't copy. Select the link and copy it yourself.");
}

/**
 * Shares text/a link with the system share sheet (navigator.share, which works in the Capacitor webviews too),
 * else copies the link (or the text when there is no link) to the clipboard. "shared" means the share sheet
 * was shown (also when the person closed it). Throws when neither works.
 */
export async function shareLink(title: string, text: string, url: string): Promise<"shared" | "copied"> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(url ? { title, text, url } : { title, text });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "shared";
      // NotAllowedError / unsupported data: copy instead
    }
  }
  await copyToClipboard(url || text);
  return "copied";
}

/**
 * Saves a text file the person asked for (their data export). Web: a normal download. Apps: the system share
 * sheet with the file attached ("Save to Files", Drive, email), since webviews ignore download links.
 */
export async function saveFile(filename: string, mime: string, contents: string): Promise<"saved" | "shared"> {
  const blob = new Blob([contents], { type: mime });
  if (isNative() && typeof navigator.share === "function" && typeof File !== "undefined") {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) throw e;
      }
      return "shared";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return "saved";
}

/**
 * Public base URL for links others open (invite links): NEXT_PUBLIC_SITE_URL, else window.location.origin on the
 * web. Inside the apps without NEXT_PUBLIC_SITE_URL there is no public address: returns "" and callers show the
 * invite code instead.
 */
export function siteUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/i.test(configured)) return configured;
  if (typeof window === "undefined" || isNative()) return "";
  return /^https?:$/.test(window.location.protocol) ? window.location.origin : "";
}
