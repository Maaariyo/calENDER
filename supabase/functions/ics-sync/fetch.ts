// Safe download of a calendar from a user-supplied address, for the ics-sync Edge Function. No Deno or Node APIs:
// the caller passes fetch and (optionally) a DNS resolver, so this file is unit tested with Node (fetch.test.ts).
//
// The server fetches addresses that signed-in users type, so it must never become a way to reach private
// networks: HTTPS on the default port only, public host names only (no IP literals, localhost, .local,
// .internal...), every redirect re-checked, resolved addresses checked when a resolver is available, a time
// limit and a size cap.

/** A problem with a calendar address or download. The message is shown to the user as is. */
export class SyncError extends Error {}

export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

const NOT_ALLOWED = "That address isn't allowed. Use the calendar's public https:// secret address (it usually ends in .ics).";
const BLOCKED_HOSTS = new Set(["localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback", "broadcasthost"]);
const BLOCKED_SUFFIXES = [
  ".localhost", ".local", ".localdomain", ".internal", ".intranet", ".lan", ".home", ".home.arpa", ".corp", ".private", ".test", ".invalid",
];

/**
 * Checks and normalises an address someone pasted: webcal:// (Apple, Outlook) becomes https://; anything that
 * is not a public https address on the default port is refused with a SyncError.
 */
export function normalizeCalendarUrl(raw: string): URL {
  const text = (raw ?? "").trim().replace(/^webcals?:\/\//i, "https://");
  if (!text) throw new SyncError("Paste the calendar's secret address first.");
  if (text.length > 2000) throw new SyncError("That address is too long.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new SyncError("That doesn't look like a web address. Copy the calendar's full secret address (it starts with https://).");
  }
  if (url.protocol !== "https:") throw new SyncError("The address must start with https:// (or webcal://).");
  if (url.username || url.password) throw new SyncError(NOT_ALLOWED);
  if (url.port && url.port !== "443") throw new SyncError(NOT_ALLOWED);
  if (!hostAllowed(url.hostname)) throw new SyncError(NOT_ALLOWED);
  url.hash = "";
  return url;
}

/** A public DNS name: not an IP literal, not a single label, not a local or internal name. */
export function hostAllowed(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 253) return false;
  if (host.startsWith("[") || host.includes(":")) return false; // IPv6 literal
  if (/^[0-9.]+$/.test(host) || /^0x/i.test(host)) return false; // IPv4 literal in any notation
  if (!host.includes(".")) return false; // "localhost", "metadata", intranet names
  if (BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return false;
  if (!/^[a-z0-9.-]+$/.test(host)) return false; // URL already turned international names into punycode
  if (host.split(".").some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return false;
  return true;
}

/** Loopback, private, link-local, carrier-grade NAT, multicast, documentation and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const addr = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const v4 = parseIPv4(addr);
  if (v4) return privateIPv4(v4);
  const g = parseIPv6(addr);
  if (!g) return true; // not an address we understand: treat as unsafe
  if (g.slice(0, 6).every((x) => x === 0) || (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff)) {
    // ::, ::1, IPv4-compatible and IPv4-mapped addresses
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    return privateIPv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
  }
  return (
    (g[0] & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g[0] & 0xffc0) === 0xfe80 || // fe80::/10 link local
    (g[0] & 0xff00) === 0xff00 || // multicast
    (g[0] === 0x64 && g[1] === 0xff9b) || // NAT64, which can reach IPv4 private ranges
    (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
  );
}

function parseIPv4(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

function privateIPv4([a, b, c]: number[]): boolean {
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 || // this network, private, loopback, multicast and reserved
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link local (cloud metadata services)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol assignments, documentation
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

/** The 8 groups of an IPv6 address (with "::" and a trailing dotted IPv4 part expanded), or null. */
function parseIPv6(s: string): number[] | null {
  if (!/^[0-9a-f:.]+$/.test(s) || !s.includes(":")) return null;
  let text = s;
  const tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (tail) {
    const v4 = parseIPv4(tail[1]);
    if (!v4) return null;
    text = text.slice(0, -tail[1].length) + ((v4[0] << 8) | v4[1]).toString(16) + ":" + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.some((x) => !/^[0-9a-f]{1,4}$/.test(x))) return null;
  return groups.map((x) => parseInt(x, 16));
}

export interface FetchOptions {
  fetch?: typeof fetch;
  /** Returns the addresses a host name resolves to; an empty list means "could not tell" (the check is skipped). */
  resolve?: (hostname: string) => Promise<string[]>;
  timeoutMs?: number;
  maxBytes?: number;
}

/** Downloads a calendar (text starting with BEGIN:VCALENDAR). Throws SyncError with a message for the user. */
export async function fetchCalendar(start: URL, opts: FetchOptions = {}): Promise<string> {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? MAX_BYTES;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = start;
  try {
    for (let hop = 0; ; hop++) {
      if (!hostAllowed(url.hostname) || url.protocol !== "https:" || (url.port && url.port !== "443")) throw new SyncError(NOT_ALLOWED);
      if (opts.resolve) {
        const addresses = await opts.resolve(url.hostname);
        if (addresses.some(isPrivateAddress)) throw new SyncError(NOT_ALLOWED);
      }
      const res = await doFetch(url.toString(), {
        redirect: "manual",
        signal,
        headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.5", "user-agent": "Groupy-calendar-sync/1.0" },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!location) throw new SyncError(`The calendar's server sent an unusable answer (HTTP ${res.status}).`);
        if (hop >= MAX_REDIRECTS) throw new SyncError("That address redirects too many times.");
        let next: URL;
        try {
          next = new URL(location, url);
        } catch {
          throw new SyncError("That address redirects somewhere invalid.");
        }
        if (next.protocol === "http:" && next.hostname === url.hostname) next.protocol = "https:"; // same host, keep it secure
        url = next;
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new SyncError(statusMessage(res.status));
      }
      const declared = Number(res.headers.get("content-length") ?? "0");
      if (declared > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new SyncError(tooBig(maxBytes));
      }
      const text = await readText(res, maxBytes);
      if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 4096))) {
        throw new SyncError("That address didn't return a calendar. Check you copied the secret iCal address (not the page address).");
      }
      return text;
    }
  } catch (e) {
    if (e instanceof SyncError) throw e;
    const name = (e as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError" || signal.aborted) {
      throw new SyncError(`The calendar didn't answer within ${Math.round(timeoutMs / 1000)} seconds. Try again later.`);
    }
    throw new SyncError("Couldn't reach that address. Check the link, or try again later.");
  }
}

function statusMessage(status: number): string {
  if (status === 401 || status === 403) return `The calendar refused access (HTTP ${status}). Copy its secret address again: it may have been reset.`;
  if (status === 404 || status === 410) return `Nothing was found at that address (HTTP ${status}). The calendar may have been deleted or its secret address reset.`;
  if (status === 429) return "The calendar's server is busy (HTTP 429). It will be tried again later.";
  return `The calendar's server answered with an error (HTTP ${status}). It will be tried again later.`;
}

function tooBig(maxBytes: number): string {
  return `That calendar is larger than ${Math.round(maxBytes / 1024 / 1024)} MB, the most Groupy can read.`;
}

/** The body as UTF-8 text, stopping (with an error) as soon as it passes maxBytes. */
async function readText(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new SyncError(tooBig(maxBytes));
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all).replace(/^﻿/, "");
}
