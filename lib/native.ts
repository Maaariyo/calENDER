// Bridge to the Android/iOS apps (Capacitor). Every function is safe to call in a normal browser.
import type { PlannedNotification } from "./types.ts";

/** True inside the Android or iOS app. */
export function isNative(): boolean {
  throw new Error("TODO native.isNative");
}

/** "android" | "ios" | "web". */
export function platform(): "android" | "ios" | "web" {
  throw new Error("TODO native.platform");
}

/** Whether the user turned on phone notifications in Groupy (and the OS still allows them). */
export async function localNotificationsOn(): Promise<boolean> {
  throw new Error("TODO native.localNotificationsOn");
}

/** Asks the OS for permission and remembers the choice. Returns whether notifications are now on. */
export async function enableLocalNotifications(): Promise<boolean> {
  throw new Error("TODO native.enableLocalNotifications");
}

export async function disableLocalNotifications(): Promise<void> {
  throw new Error("TODO native.disableLocalNotifications");
}

/** Replaces every notification Groupy scheduled on this phone with `list` (soonest 60, the iOS limit is 64). */
export async function scheduleLocalNotifications(list: PlannedNotification[]): Promise<void> {
  void list;
  throw new Error("TODO native.scheduleLocalNotifications");
}

/** Shares text/a link with the system share sheet; falls back to navigator.share, then clipboard. Returns "shared" | "copied". */
export async function shareLink(title: string, text: string, url: string): Promise<"shared" | "copied"> {
  void title; void text; void url;
  throw new Error("TODO native.shareLink");
}

/** Public base URL for links others open (invite links): NEXT_PUBLIC_SITE_URL, else window.location.origin on the web. */
export function siteUrl(): string {
  throw new Error("TODO native.siteUrl");
}
