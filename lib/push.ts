// Web push for reminders (hosted mode, websites and installed PWAs). Permission is only ever asked when the person
// taps "Turn on". The Android/iOS apps use notifications scheduled on the phone instead (lib/native.ts).
import type { Repo } from "./repo/types.ts";

const KEY = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();

export type PushState = "unconfigured" | "unsupported" | "blocked" | "off" | "on";

function supported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** What this browser can do right now. */
export async function pushState(): Promise<PushState> {
  if (!KEY) return "unconfigured";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager.getSubscription()) ? "on" : "off";
  } catch {
    return "off";
  }
}

/** Asks for permission, subscribes this browser and saves the subscription to the account. */
export async function enablePush(repo: Repo): Promise<void> {
  if (!KEY) throw new Error("Push reminders aren't set up on this server yet (NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing).");
  if (!supported()) {
    throw new Error("This browser can't receive reminders. On iPhone, add Groupy to your Home Screen first (Share > Add to Home Screen), then open it from there.");
  }
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser's site settings, then try again.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  // Always a fresh subscription: a leftover one may belong to an account that used this browser before.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(KEY) });
  try {
    await repo.savePushSubscription(sub.toJSON());
  } catch (e) {
    // Not saved: don't leave a subscription the server doesn't know about.
    await sub.unsubscribe().catch(() => undefined);
    throw e;
  }
}

/** Stops reminders on this browser: removes the subscription from the account and unsubscribes. */
export async function disablePush(repo: Repo): Promise<void> {
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  try {
    await repo.removePushSubscription(sub.endpoint);
  } finally {
    await sub.unsubscribe();
  }
}

/** For sign-out: this device must stop receiving the account's reminders. Never throws. */
export async function unsubscribeOnSignOut(repo: Repo): Promise<void> {
  try {
    await disablePush(repo);
  } catch {
    /* sign out regardless; the server drops subscriptions that stop working */
  }
}

function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = (s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
