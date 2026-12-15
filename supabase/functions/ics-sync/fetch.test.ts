// Unit tests for the calendar download checks. Run: node --test supabase/functions/ics-sync/fetch.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchCalendar, hostAllowed, isPrivateAddress, normalizeCalendarUrl, SyncError } from "./fetch.ts";

const ICS = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261220T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
function fakeFetch(handler: Handler) {
  const calls: string[] = [];
  const f = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    return Promise.resolve(handler(url, init ?? {}));
  }) as typeof fetch;
  return { f, calls };
}

test("normalizeCalendarUrl accepts public https and webcal addresses", () => {
  assert.equal(normalizeCalendarUrl(" https://calendar.google.com/calendar/ical/x%40gmail.com/private-abc/basic.ics ").hostname, "calendar.google.com");
  const apple = normalizeCalendarUrl("webcal://p42-caldav.icloud.com/published/2/abc#x");
  assert.equal(apple.protocol, "https:");
  assert.equal(apple.hash, "");
  assert.equal(normalizeCalendarUrl("webcals://outlook.office365.com/owa/calendar/a/b/reachcalendar.ics").protocol, "https:");
  assert.equal(normalizeCalendarUrl("https://example.com:443/a.ics").port, "");
});

test("normalizeCalendarUrl refuses private, local and odd addresses", () => {
  for (const bad of [
    "http://example.com/a.ics",
    "ftp://example.com/a.ics",
    "https://127.0.0.1/a.ics",
    "https://2130706433/a.ics",
    "https://0x7f.0.0.1/a.ics",
    "https://[::1]/a.ics",
    "https://[fe80::1]/a.ics",
    "https://localhost/a.ics",
    "https://printer.local/a.ics",
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://router.lan/",
    "https://intranet/",
    "https://user:pass@example.com/a.ics",
    "https://example.com:8443/a.ics",
    "not a url",
    "",
  ]) {
    assert.throws(() => normalizeCalendarUrl(bad), SyncError, bad);
  }
});

test("hostAllowed", () => {
  assert.equal(hostAllowed("calendar.google.com"), true);
  assert.equal(hostAllowed("outlook.live.com."), true);
  assert.equal(hostAllowed("xn--bcher-kva.example"), true);
  assert.equal(hostAllowed("10.0.0.1"), false);
  assert.equal(hostAllowed("foo.localhost"), false);
  assert.equal(hostAllowed("-bad-.example.com"), false);
});

test("isPrivateAddress covers IPv4 and IPv6 private ranges", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "224.0.0.1", "255.255.255.255", "192.0.2.5", "::1", "::", "fe80::1", "fd12:3456::1", "fc00::1", "ff02::1", "::ffff:127.0.0.1",
    "::ffff:10.0.0.1", "0:0:0:0:0:0:0:1", "64:ff9b::a00:1", "2001:db8::1", "[::1]", "nonsense"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "142.250.183.14", "172.32.0.1", "100.128.0.1", "2607:f8b0:4004:800::200e", "::ffff:8.8.8.8", "2a00:1450:4001::1"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test("fetchCalendar returns the calendar text", async () => {
  const { f } = fakeFetch(() => new Response("﻿" + ICS, { status: 200, headers: { "content-type": "text/calendar" } }));
  const text = await fetchCalendar(new URL("https://cal.example.com/a.ics"), { fetch: f });
  assert.ok(text.startsWith("BEGIN:VCALENDAR"));
});

test("fetchCalendar follows safe redirects and re-checks each one", async () => {
  const { f, calls } = fakeFetch((url) =>
    url.includes("first")
      ? new Response(null, { status: 302, headers: { location: "https://cdn.example.com/second.ics" } })
      : new Response(ICS, { status: 200 }));
  await fetchCalendar(new URL("https://cal.example.com/first.ics"), { fetch: f });
  assert.deepEqual(calls, ["https://cal.example.com/first.ics", "https://cdn.example.com/second.ics"]);

  const evil = fakeFetch(() => new Response(null, { status: 301, headers: { location: "http://169.254.169.254/latest/meta-data/" } }));
  await assert.rejects(fetchCalendar(new URL("https://cal.example.com/a.ics"), { fetch: evil.f }), /isn't allowed/);
  assert.equal(evil.calls.length, 1);

  const loop = fakeFetch((url) => new Response(null, { status: 302, headers: { location: url + "x" } }));
  await assert.rejects(fetchCalendar(new URL("https://cal.example.com/a"), { fetch: loop.f }), /redirects too many times/);
});

test("fetchCalendar refuses hosts that resolve to private addresses", async () => {
  const { f, calls } = fakeFetch(() => new Response(ICS));
  await assert.rejects(
    fetchCalendar(new URL("https://rebind.example.com/a.ics"), { fetch: f, resolve: () => Promise.resolve(["93.184.216.34", "10.0.0.5"]) }),
    /isn't allowed/,
  );
  assert.equal(calls.length, 0);
  await fetchCalendar(new URL("https://ok.example.com/a.ics"), { fetch: f, resolve: () => Promise.resolve([]) });
});

test("fetchCalendar explains HTTP errors, wrong content, size and time limits", async () => {
  const status = (code: number) => fakeFetch(() => new Response("no", { status: code })).f;
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: status(404) }), /HTTP 404/);
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: status(403) }), /refused access/);
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: status(500) }), /HTTP 500/);

  const html = fakeFetch(() => new Response("<html>Sign in</html>", { status: 200 })).f;
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: html }), /didn't return a calendar/);

  const declared = fakeFetch(() => new Response(ICS, { status: 200, headers: { "content-length": String(3 * 1024 * 1024) } })).f;
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: declared }), /larger than 2 MB/);

  const big = "BEGIN:VCALENDAR\r\n" + "X".repeat(2048);
  const streamed = fakeFetch(() => new Response(big, { status: 200 })).f;
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: streamed, maxBytes: 1024 }), /larger than/);

  const slow = ((_u: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new DOMException("aborted", "AbortError")));
    })) as typeof fetch;
  const keepAlive = setTimeout(() => {}, 5000); // AbortSignal.timeout's timer alone doesn't keep Node's event loop running
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: slow, timeoutMs: 50 }), /didn't answer within/);
  clearTimeout(keepAlive);

  const down = (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
  await assert.rejects(fetchCalendar(new URL("https://a.example.com/x"), { fetch: down }), /Couldn't reach/);
});
