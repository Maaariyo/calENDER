// iCalendar (RFC 5545) reading and writing. Pure TypeScript with no imports, shared by the app (lib/ics.ts)
// and the Supabase Edge Functions (Deno). Keep it dependency-free.

export type IcsRepeat = "none" | "daily" | "weekly" | "biweekly" | "monthly" | "yearly";

/** One occurrence read from a calendar file. Same conventions as lib/types.ts (all-day end_at is the LAST day, inclusive). */
export interface IcsOccurrence {
  uid: string;
  title: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
}

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
const pad = (n: number, w = 2) => String(Math.abs(Math.trunc(n))).padStart(w, "0");

// =====================================================================================================
// Time zones. A Zone gives the offset (ms to add to UTC to get wall-clock time) at an instant.
// "Wall ms" = a wall-clock date-time encoded as if it were UTC (Date.UTC(y, m, d, h, mi, s)).

interface Zone {
  offset(utcMs: number): number;
}

const UTC_ZONE: Zone = { offset: () => 0 };
const LOCAL_ZONE: Zone = { offset: (t) => -new Date(t).getTimezoneOffset() * MIN_MS };
const fixedZone = (ms: number): Zone => ({ offset: () => ms });

const ianaCache = new Map<string, Zone | null>();

/** A zone backed by the runtime's time-zone database, or null if the runtime doesn't know the name. */
function ianaZone(name: string): Zone | null {
  if (ianaCache.has(name)) return ianaCache.get(name)!;
  let zone: Zone | null = null;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      era: "short",
    });
    const raw = (t: number) => {
      const p: Record<string, string> = {};
      for (const part of fmt.formatToParts(new Date(t))) p[part.type] = part.value;
      let year = +p.year;
      if (p.era && /^b/i.test(p.era)) year = 1 - year;
      const hour = +p.hour === 24 ? 0 : +p.hour;
      const wall = Date.UTC(year, +p.month - 1, +p.day, hour, +p.minute, +p.second);
      return wall - Math.floor(t / 1000) * 1000;
    };
    raw(0); // throws for names the runtime rejects lazily
    zone = transitionTable(raw);
  } catch {
    zone = null;
  }
  ianaCache.set(name, zone);
  return zone;
}

/**
 * A zone that asks `raw` (slow: Intl) only to find each year's offset changes, to the minute, then answers from
 * that table. Offset changes are found by sampling every day, so two changes within one day would be missed.
 */
function transitionTable(raw: (t: number) => number): Zone {
  const years = new Map<number, { first: number; at: number[]; to: number[] }>();
  const table = (y: number) => {
    let tb = years.get(y);
    if (tb) return tb;
    const start = Date.UTC(y, 0, 1);
    const end = Date.UTC(y + 1, 0, 1);
    const first = raw(start);
    const at: number[] = [];
    const to: number[] = [];
    let prevT = start;
    let prevO = first;
    for (let t = start + DAY_MS; t <= end; t += DAY_MS) {
      const o = raw(t);
      if (o !== prevO) {
        let lo = prevT;
        let hi = t;
        while (hi - lo > MIN_MS) {
          const mid = lo + Math.floor((hi - lo) / 2 / MIN_MS) * MIN_MS;
          if (mid <= lo) break;
          if (raw(mid) === prevO) lo = mid;
          else hi = mid;
        }
        at.push(hi);
        to.push(o);
        prevO = o;
      }
      prevT = t;
    }
    tb = { first, at, to };
    years.set(y, tb);
    return tb;
  };
  return {
    offset(t: number) {
      const y = new Date(t).getUTCFullYear();
      if (!(y >= 1 && y <= 9999)) return raw(t);
      const tb = table(y);
      let o = tb.first;
      for (let i = 0; i < tb.at.length && t >= tb.at[i]; i++) o = tb.to[i];
      return o;
    },
  };
}

/**
 * The UTC instant of a wall-clock time in a zone. In the hour skipped when clocks go forward the time is read with
 * the offset from before the change (02:30 → 03:30), and in the repeated hour when clocks go back the first
 * (earlier) instant is used, as RFC 5545 specifies.
 */
function wallToUtc(zone: Zone, wall: number): number {
  const before = zone.offset(wall - DAY_MS);
  const after = zone.offset(wall + DAY_MS);
  let best: number | null = null;
  for (const o of before === after ? [before] : [before, after]) {
    const t = wall - o;
    if (t + zone.offset(t) === wall && (best === null || t < best)) best = t;
  }
  return best ?? wall - before;
}

const utcToWall = (zone: Zone, t: number) => t + zone.offset(t);

/** Windows time-zone names (Outlook, Exchange) → IANA. */
const WINDOWS_ZONES: Record<string, string> = {
  "dateline standard time": "Etc/GMT+12",
  "utc-11": "Etc/GMT+11",
  "hawaiian standard time": "Pacific/Honolulu",
  "alaskan standard time": "America/Anchorage",
  "pacific standard time": "America/Los_Angeles",
  "pacific standard time (mexico)": "America/Tijuana",
  "us mountain standard time": "America/Phoenix",
  "mountain standard time": "America/Denver",
  "mountain standard time (mexico)": "America/Mazatlan",
  "central standard time": "America/Chicago",
  "central standard time (mexico)": "America/Mexico_City",
  "canada central standard time": "America/Regina",
  "central america standard time": "America/Guatemala",
  "eastern standard time": "America/New_York",
  "us eastern standard time": "America/Indiana/Indianapolis",
  "sa pacific standard time": "America/Bogota",
  "venezuela standard time": "America/Caracas",
  "atlantic standard time": "America/Halifax",
  "sa western standard time": "America/La_Paz",
  "pacific sa standard time": "America/Santiago",
  "newfoundland standard time": "America/St_Johns",
  "e. south america standard time": "America/Sao_Paulo",
  "argentina standard time": "America/Argentina/Buenos_Aires",
  "sa eastern standard time": "America/Cayenne",
  "greenland standard time": "America/Godthab",
  "azores standard time": "Atlantic/Azores",
  "utc": "UTC",
  "coordinated universal time": "UTC",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "morocco standard time": "Africa/Casablanca",
  "w. europe standard time": "Europe/Berlin",
  "central europe standard time": "Europe/Budapest",
  "romance standard time": "Europe/Paris",
  "central european standard time": "Europe/Warsaw",
  "w. central africa standard time": "Africa/Lagos",
  "gtb standard time": "Europe/Bucharest",
  "e. europe standard time": "Europe/Chisinau",
  "egypt standard time": "Africa/Cairo",
  "south africa standard time": "Africa/Johannesburg",
  "fle standard time": "Europe/Kiev",
  "israel standard time": "Asia/Jerusalem",
  "turkey standard time": "Europe/Istanbul",
  "arabic standard time": "Asia/Baghdad",
  "arab standard time": "Asia/Riyadh",
  "russian standard time": "Europe/Moscow",
  "e. africa standard time": "Africa/Nairobi",
  "iran standard time": "Asia/Tehran",
  "arabian standard time": "Asia/Dubai",
  "afghanistan standard time": "Asia/Kabul",
  "pakistan standard time": "Asia/Karachi",
  "west asia standard time": "Asia/Tashkent",
  "ekaterinburg standard time": "Asia/Yekaterinburg",
  "india standard time": "Asia/Kolkata",
  "sri lanka standard time": "Asia/Colombo",
  "nepal standard time": "Asia/Kathmandu",
  "central asia standard time": "Asia/Almaty",
  "bangladesh standard time": "Asia/Dhaka",
  "myanmar standard time": "Asia/Yangon",
  "se asia standard time": "Asia/Bangkok",
  "north asia standard time": "Asia/Krasnoyarsk",
  "china standard time": "Asia/Shanghai",
  "singapore standard time": "Asia/Singapore",
  "malay peninsula standard time": "Asia/Kuala_Lumpur",
  "w. australia standard time": "Australia/Perth",
  "taipei standard time": "Asia/Taipei",
  "tokyo standard time": "Asia/Tokyo",
  "korea standard time": "Asia/Seoul",
  "cen. australia standard time": "Australia/Adelaide",
  "aus central standard time": "Australia/Darwin",
  "e. australia standard time": "Australia/Brisbane",
  "aus eastern standard time": "Australia/Sydney",
  "tasmania standard time": "Australia/Hobart",
  "west pacific standard time": "Pacific/Port_Moresby",
  "new zealand standard time": "Pacific/Auckland",
  "fiji standard time": "Pacific/Fiji",
  "tonga standard time": "Pacific/Tongatapu",
  "samoa standard time": "Pacific/Apia",
};

// =====================================================================================================
// Reading

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Splits a content line into name, parameters (quotes removed) and value. */
function parseLine(line: string): Prop | null {
  let i = 0;
  while (i < line.length && line[i] !== ";" && line[i] !== ":") i++;
  const name = line.slice(0, i).trim().toUpperCase().replace(/^[^.]*\./, ""); // drop "item1." groups
  if (!name) return null;
  const params: Record<string, string> = {};
  while (line[i] === ";") {
    i++;
    let k = i;
    while (k < line.length && line[k] !== "=" && line[k] !== ";" && line[k] !== ":") k++;
    const pname = line.slice(i, k).trim().toUpperCase();
    let value = "";
    if (line[k] === "=") {
      k++;
      while (k < line.length && line[k] !== ";" && line[k] !== ":") {
        if (line[k] === '"') {
          const close = line.indexOf('"', k + 1);
          if (close < 0) {
            value += line.slice(k + 1);
            k = line.length;
            break;
          }
          value += line.slice(k + 1, close);
          k = close + 1;
        } else {
          value += line[k];
          k++;
        }
      }
    }
    if (pname) params[pname] = value;
    i = k;
  }
  if (line[i] !== ":") return null;
  return { name, params, value: line.slice(i + 1) };
}

/** RFC 5545 TEXT: \\ \; \, \n \N. */
function unescapeText(s: string): string {
  return s.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

type Dt = { kind: "date"; date: string } | { kind: "time"; wall: number; zone: Zone };

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y: number, m0: number) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m0];

function validYmd(y: number, m: number, d: number): boolean {
  return y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= dim(y, m - 1);
}

const wallYmd = (wall: number) => new Date(wall).toISOString().slice(0, 10);
const ymdToWall = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));

interface ZoneResolver {
  (tzid: string | undefined): Zone;
}

/** Parses a DATE or DATE-TIME value. Floating times use `floating` (the device's zone). */
function parseDt(value: string, params: Record<string, string>, zoneOf: ZoneResolver): Dt | null {
  const v = value.trim().replace(/[-:]/g, "");
  const dm = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (dm) return validYmd(+dm[1], +dm[2], +dm[3]) ? { kind: "date", date: `${dm[1]}-${dm[2]}-${dm[3]}` } : null;
  const tm = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(?:\.\d+)?(Z)?$/i.exec(v);
  if (!tm) return null;
  const [y, mo, d, h, mi, s] = [+tm[1], +tm[2], +tm[3], +tm[4], +tm[5], tm[6] ? +tm[6] : 0];
  if (!validYmd(y, mo, d) || h > 24 || mi > 59 || s > 60) return null;
  if ((params.VALUE ?? "").toUpperCase() === "DATE") return { kind: "date", date: `${tm[1]}-${tm[2]}-${tm[3]}` };
  const wall = Date.UTC(y, mo - 1, d, h, mi, Math.min(s, 59));
  if (tm[7]) return { kind: "time", wall, zone: UTC_ZONE };
  return { kind: "time", wall, zone: zoneOf(params.TZID) };
}

const instantOf = (dt: Extract<Dt, { kind: "time" }>) => wallToUtc(dt.zone, dt.wall);

/** "P1DT2H", "-PT15M", "P2W" → { days, ms }. Days are calendar days (nominal), ms exact. */
function parseDuration(s: string): { days: number; ms: number } | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(s.trim());
  if (!m || s.trim().length <= 1 + (m[1] ? 1 : 0)) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const days = (+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * sign;
  const ms = ((+(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 60 + +(m[6] ?? 0)) * 1000 * sign;
  return { days, ms };
}

/** "+0530" → ms. */
function parseOffset(s: string): number | null {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(s.trim());
  if (!m) return null;
  return (m[1] === "-" ? -1 : 1) * ((+m[2] * 60 + +m[3]) * 60 + +(m[4] ?? 0)) * 1000;
}

// ---- VTIMEZONE (only used when the TZID isn't a zone name the runtime knows)

interface Observance {
  start: number; // wall ms of DTSTART (local time before the change)
  from: number;
  to: number;
  month?: number; // 1-12
  byday?: { n: number; wd: number };
  bymonthday?: number;
  untilYear?: number;
  rdates: number[];
}

const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/** Day of month for "the n-th weekday" (n < 0 counts from the end). */
function nthWeekday(y: number, m0: number, n: number, wd: number): number | null {
  const days = dim(y, m0);
  if (n > 0) {
    const firstWd = new Date(Date.UTC(y, m0, 1)).getUTCDay();
    const d = 1 + ((wd - firstWd + 7) % 7) + (n - 1) * 7;
    return d <= days ? d : null;
  }
  const lastWd = new Date(Date.UTC(y, m0, days)).getUTCDay();
  const d = days - ((lastWd - wd + 7) % 7) + (n + 1) * 7;
  return d >= 1 ? d : null;
}

function vtimezoneZone(observances: Observance[]): Zone | null {
  if (observances.length === 0) return null;
  const cache = new Map<number, { at: number; to: number }[]>();
  const transitions = (year: number) => {
    let list = cache.get(year);
    if (list) return list;
    list = [];
    for (const o of observances) {
      const startYear = new Date(o.start).getUTCFullYear();
      const tod = ((o.start % DAY_MS) + DAY_MS) % DAY_MS;
      for (const r of o.rdates) if (new Date(r).getUTCFullYear() === year) list.push({ at: r - o.from, to: o.to });
      if (o.month && year >= startYear && (o.untilYear === undefined || year <= o.untilYear)) {
        const d = o.byday ? nthWeekday(year, o.month - 1, o.byday.n, o.byday.wd) : o.bymonthday ?? null;
        if (d) list.push({ at: Date.UTC(year, o.month - 1, d) + tod - o.from, to: o.to });
      } else if (!o.month && startYear === year) {
        list.push({ at: o.start - o.from, to: o.to });
      }
    }
    list.sort((a, b) => a.at - b.at);
    cache.set(year, list);
    return list;
  };
  const earliest = [...observances].sort((a, b) => a.start - b.start)[0];
  return {
    offset(t: number) {
      const y = new Date(t).getUTCFullYear();
      for (let year = y; year >= y - 1; year--) {
        const list = transitions(year);
        for (let i = list.length - 1; i >= 0; i--) if (list[i].at <= t) return list[i].to;
      }
      // Before any change: the latest change of earlier years, else the first observance's "from".
      for (let year = y - 2; year >= y - 60; year--) {
        const list = transitions(year);
        if (list.length) return list[list.length - 1].to;
      }
      return earliest.from;
    },
  };
}

function parseObservance(props: Prop[]): Observance | null {
  let start: number | null = null;
  let from: number | null = null;
  let to: number | null = null;
  let rule: string | null = null;
  const rdates: number[] = [];
  for (const p of props) {
    if (p.name === "DTSTART") {
      const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?/.exec(p.value.trim());
      if (m) start = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
    } else if (p.name === "TZOFFSETFROM") from = parseOffset(p.value);
    else if (p.name === "TZOFFSETTO") to = parseOffset(p.value);
    else if (p.name === "RRULE") rule = p.value;
    else if (p.name === "RDATE") {
      for (const v of p.value.split(",")) {
        const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?/.exec(v.trim());
        if (m) rdates.push(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)));
      }
    }
  }
  if (start === null || to === null) return null;
  const o: Observance = { start, from: from ?? to, to, rdates };
  if (rule) {
    const r = parseRule(rule);
    if (r.freq === "YEARLY" && r.bymonth.length === 1) {
      o.month = r.bymonth[0];
      if (r.byday.length === 1 && r.byday[0].n !== 0) o.byday = r.byday[0];
      else if (r.bymonthday.length === 1 && r.bymonthday[0] > 0) o.bymonthday = r.bymonthday[0];
      else delete o.month;
      if (r.until) o.untilYear = +r.until.slice(0, 4);
    }
  }
  return o;
}

// ---- RRULE

interface Rule {
  freq: string;
  interval: number;
  count: number | null;
  until: string | null; // raw value
  byday: { n: number; wd: number }[];
  bymonthday: number[];
  bymonth: number[];
  bysetpos: number[];
  wkst: number;
  unsupported: boolean;
}

function parseRule(value: string): Rule {
  const r: Rule = { freq: "", interval: 1, count: null, until: null, byday: [], bymonthday: [], bymonth: [], bysetpos: [], wkst: 1, unsupported: false };
  const ints = (v: string) => v.split(",").map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n));
  for (const part of value.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim().toUpperCase();
    const v = part.slice(eq + 1).trim().toUpperCase();
    if (k === "FREQ") r.freq = v;
    else if (k === "INTERVAL") r.interval = Math.max(1, parseInt(v, 10) || 1);
    else if (k === "COUNT") r.count = Math.max(0, parseInt(v, 10) || 0);
    else if (k === "UNTIL") r.until = v;
    else if (k === "BYDAY") {
      for (const d of v.split(",")) {
        const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim());
        if (m) r.byday.push({ n: m[1] ? parseInt(m[1], 10) : 0, wd: WD[m[2]] });
        else r.unsupported = true;
      }
    } else if (k === "BYMONTHDAY") r.bymonthday = ints(v).filter((n) => n !== 0 && n >= -31 && n <= 31);
    else if (k === "BYMONTH") r.bymonth = ints(v).filter((n) => n >= 1 && n <= 12);
    else if (k === "BYSETPOS") r.bysetpos = ints(v).filter((n) => n !== 0);
    else if (k === "WKST") r.wkst = WD[v] ?? 1;
    else if (k === "BYHOUR" || k === "BYMINUTE" || k === "BYSECOND" || k === "BYWEEKNO" || k === "BYYEARDAY") r.unsupported = true;
  }
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.freq)) r.unsupported = true;
  // "The 20th Monday of the year" (BYDAY with a number and no BYMONTH in a yearly rule) is not supported.
  if (r.freq === "YEARLY" && r.bymonth.length === 0 && r.byday.some((d) => d.n !== 0)) r.unsupported = true;
  return r;
}

// ---- Events

interface RawEvent {
  props: Prop[];
}

interface Ev {
  uid: string;
  title: string;
  cancelled: boolean;
  allDay: boolean;
  /** Wall ms of the start (all-day: midnight of the date, as UTC). */
  wall: number;
  zone: Zone;
  /** All-day: days covered (>= 1). */
  days: number;
  /** Timed: exact length in ms (>= 1 minute). */
  dur: number;
  rule: Rule | null;
  exdates: Dt[];
  rdates: Dt[];
  recurrenceId: Dt | null;
}

/** An instance of an event: the original start identifies it for EXDATE / RECURRENCE-ID. */
interface Inst {
  /** All-day: the date. */
  date: string;
  /** Timed: UTC start. All-day: local midnight of the date (for window checks). */
  start: number;
  end: number;
  /** Wall ms of the start in the event's zone. */
  wall: number;
}

function toEvent(raw: RawEvent, zoneOf: ZoneResolver, index: number): Ev | null {
  const one = (name: string) => raw.props.find((p) => p.name === name);
  const dtstart = one("DTSTART");
  if (!dtstart) return null;
  const start = parseDt(dtstart.value, dtstart.params, zoneOf);
  if (!start) return null;
  const uid = (one("UID")?.value ?? "").trim() || `groupy-noid-${index}`;
  const title = unescapeText(one("SUMMARY")?.value ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || "Busy";
  const cancelled = (one("STATUS")?.value ?? "").trim().toUpperCase() === "CANCELLED";
  const dtend = one("DTEND");
  const duration = one("DURATION");
  const end = dtend ? parseDt(dtend.value, dtend.params, zoneOf) : null;
  const dur = duration ? parseDuration(duration.value) : null;

  const ev: Ev = {
    uid,
    title,
    cancelled,
    allDay: start.kind === "date",
    wall: start.kind === "date" ? ymdToWall(start.date) : start.wall,
    zone: start.kind === "date" ? UTC_ZONE : start.zone,
    days: 1,
    dur: 0,
    rule: null,
    exdates: [],
    rdates: [],
    recurrenceId: null,
  };
  if (start.kind === "date") {
    let days = 1;
    if (end) {
      const endDate = end.kind === "date" ? end.date : wallYmd(end.wall);
      days = Math.round((ymdToWall(endDate) - ev.wall) / DAY_MS);
    } else if (dur) days = dur.days + Math.floor(dur.ms / DAY_MS);
    ev.days = Math.max(1, days);
  } else {
    let ms = 0;
    if (end) ms = (end.kind === "date" ? wallToUtc(start.zone, ymdToWall(end.date)) : instantOf(end)) - instantOf(start);
    else if (dur) ms = dur.days * DAY_MS + dur.ms;
    // A start with no end is a moment; it still gets a minute so it has a place on the calendar.
    ev.dur = Math.max(MIN_MS, ms);
  }
  const rrule = one("RRULE");
  if (rrule) ev.rule = parseRule(rrule.value);
  for (const p of raw.props) {
    if (p.name !== "EXDATE" && p.name !== "RDATE") continue;
    for (const v of p.value.split(",")) {
      const dt = parseDt(v, p.params, zoneOf);
      if (dt) (p.name === "EXDATE" ? ev.exdates : ev.rdates).push(dt);
    }
  }
  const rid = one("RECURRENCE-ID");
  if (rid) ev.recurrenceId = parseDt(rid.value, rid.params, zoneOf);
  return ev;
}

/** EXDATE / RECURRENCE-ID values as lookups: UTC instants and days. */
interface KeySets {
  utc: Set<number>;
  days: Set<string>;
}

function keySets(list: Dt[], ev: Ev): KeySets {
  const k: KeySets = { utc: new Set(), days: new Set() };
  for (const dt of list) {
    if (dt.kind === "date") k.days.add(dt.date);
    else if (ev.allDay) k.days.add(wallYmd(dt.wall));
    else k.utc.add(instantOf(dt));
  }
  return k;
}

function matches(k: KeySets, inst: Inst, ev: Ev): boolean {
  if (ev.allDay) return k.days.has(inst.date);
  return k.utc.has(inst.start) || (k.days.size > 0 && k.days.has(wallYmd(inst.wall)));
}

function makeInst(ev: Ev, wall: number): Inst {
  if (ev.allDay) {
    const date = wallYmd(wall);
    const [y, m, d] = date.split("-").map(Number);
    return { date, wall, start: new Date(y, m - 1, d).getTime(), end: new Date(y, m - 1, d + ev.days).getTime() };
  }
  const start = wallToUtc(ev.zone, wall);
  return { date: wallYmd(wall), wall, start, end: start + ev.dur };
}

/** Candidate days (wall midnights, ascending) of one period of a rule. */
function periodDays(rule: Rule, p: number, day0: number, weekStart0: number): number[] {
  const d0 = new Date(day0);
  const y0 = d0.getUTCFullYear();
  const m0 = d0.getUTCMonth();
  const dom0 = d0.getUTCDate();
  const inMonths = (days: number[]) => (rule.bymonth.length ? days.filter((d) => rule.bymonth.includes(new Date(d).getUTCMonth() + 1)) : days);
  const setpos = (days: number[]) => {
    if (!rule.bysetpos.length) return days;
    const picked = rule.bysetpos.map((n) => (n > 0 ? days[n - 1] : days[days.length + n])).filter((d): d is number => d !== undefined);
    return [...new Set(picked)].sort((a, b) => a - b);
  };
  const monthDays = (y: number, mo: number, fallbackDay: number): number[] => {
    const n = dim(y, mo);
    let days: number[] | null = null;
    if (rule.bymonthday.length) {
      days = rule.bymonthday.map((d) => (d > 0 ? d : n + 1 + d)).filter((d) => d >= 1 && d <= n);
    }
    if (rule.byday.length) {
      const set = new Set<number>();
      for (const { n: ord, wd } of rule.byday) {
        if (ord) {
          const d = nthWeekday(y, mo, ord, wd);
          if (d) set.add(d);
        } else {
          for (let d = 1; d <= n; d++) if (new Date(Date.UTC(y, mo, d)).getUTCDay() === wd) set.add(d);
        }
      }
      days = days ? days.filter((d) => set.has(d)) : [...set];
    }
    if (!days) days = fallbackDay <= n ? [fallbackDay] : [];
    return [...new Set(days)].sort((a, b) => a - b).map((d) => Date.UTC(y, mo, d));
  };

  switch (rule.freq) {
    case "DAILY": {
      const d = day0 + p * rule.interval * DAY_MS;
      const date = new Date(d);
      if (rule.bymonth.length && !rule.bymonth.includes(date.getUTCMonth() + 1)) return [];
      if (rule.bymonthday.length) {
        const n = dim(date.getUTCFullYear(), date.getUTCMonth());
        if (!rule.bymonthday.some((x) => (x > 0 ? x : n + 1 + x) === date.getUTCDate())) return [];
      }
      if (rule.byday.length && !rule.byday.some((b) => b.wd === date.getUTCDay())) return [];
      return [d];
    }
    case "WEEKLY": {
      const ws = weekStart0 + p * rule.interval * 7 * DAY_MS;
      const wds = rule.byday.length ? [...new Set(rule.byday.map((b) => b.wd))] : [d0.getUTCDay()];
      const days = wds.map((wd) => ws + ((wd - rule.wkst + 7) % 7) * DAY_MS).sort((a, b) => a - b);
      return setpos(inMonths(days));
    }
    case "MONTHLY": {
      const mi = m0 + p * rule.interval;
      const y = y0 + Math.floor(mi / 12);
      const mo = ((mi % 12) + 12) % 12;
      if (rule.bymonth.length && !rule.bymonth.includes(mo + 1)) return [];
      return setpos(monthDays(y, mo, dom0));
    }
    case "YEARLY": {
      const y = y0 + p * rule.interval;
      const months = rule.bymonth.length ? [...rule.bymonth].sort((a, b) => a - b) : [m0 + 1];
      const days: number[] = [];
      for (const m of months) {
        if (!rule.bymonthday.length && !rule.byday.length) {
          // The same month and day each year; Feb 29 only in leap years.
          if (dom0 <= dim(y, m - 1)) days.push(Date.UTC(y, m - 1, dom0));
        } else days.push(...monthDays(y, m - 1, dom0));
      }
      return setpos(days);
    }
    default:
      return [];
  }
}

/** Every instance of a (master) event overlapping [from, to), at most `max`, ascending. */
function expand(ev: Ev, from: number, to: number, max: number): Inst[] {
  const out: Inst[] = [];
  const span = ev.allDay ? ev.days * DAY_MS : ev.dur;
  const overlaps = (i: Inst) => i.start < to && i.end > from;
  const ex = keySets(ev.exdates, ev);
  const excluded = (i: Inst) => matches(ex, i, ev);
  const emit = (i: Inst) => {
    if (overlaps(i) && !excluded(i)) out.push(i);
  };

  const first = makeInst(ev, ev.wall);
  const rule = ev.rule;
  if (!rule || rule.unsupported) {
    emit(first);
  } else {
    const tod = ((ev.wall % DAY_MS) + DAY_MS) % DAY_MS;
    const day0 = ev.wall - tod;
    const weekStart0 = day0 - ((new Date(day0).getUTCDay() - rule.wkst + 7) % 7) * DAY_MS;
    let untilTest: (i: Inst) => boolean = () => true;
    if (rule.until) {
      const u = parseDt(rule.until, {}, () => ev.zone);
      if (u?.kind === "date") untilTest = (i) => wallYmd(i.wall) <= u.date;
      else if (u) {
        const limit = /Z$/i.test(rule.until) ? u.wall : instantOf(u);
        const limitDay = wallYmd(utcToWall(ev.allDay ? LOCAL_ZONE : ev.zone, limit));
        untilTest = (i) => (ev.allDay ? i.date <= limitDay : i.start <= limit);
      }
    }
    const counted = rule.count !== null && rule.count > 0;
    // DTSTART is always the first occurrence (and counts toward COUNT).
    let count = 1;
    emit(first);
    // Without COUNT, jump close to the window instead of walking from a start years ago.
    let p = 0;
    if (!counted && (rule.freq === "DAILY" || rule.freq === "WEEKLY")) {
      const periodMs = rule.interval * (rule.freq === "DAILY" ? 1 : 7) * DAY_MS;
      const base = rule.freq === "DAILY" ? day0 : weekStart0;
      p = Math.max(0, Math.floor((from - span - DAY_MS - base) / periodMs) - 1);
    }
    const maxPeriods = 100_000;
    let done = false;
    for (let steps = 0; steps < maxPeriods && !done; steps++, p++) {
      for (const day of periodDays(rule, p, day0, weekStart0)) {
        if (day <= day0) continue;
        const inst = makeInst(ev, day + tod);
        if (!untilTest(inst) || (counted && count >= rule.count!)) {
          done = true;
          break;
        }
        if (inst.start >= to) {
          // Later instances only start later; with COUNT nothing after this can be in the window either.
          done = true;
          break;
        }
        count++;
        emit(inst);
        if (out.length >= max) {
          done = true;
          break;
        }
      }
    }
  }
  for (const r of ev.rdates) {
    const wall = r.kind === "date" ? ymdToWall(r.date) + (ev.allDay ? 0 : ((ev.wall % DAY_MS) + DAY_MS) % DAY_MS) : ev.allDay ? r.wall : utcToWall(ev.zone, instantOf(r));
    const inst = makeInst(ev, wall);
    if (!out.some((o) => o.start === inst.start)) emit(inst);
  }
  return out.sort((a, b) => a.start - b.start).slice(0, max);
}

function toOccurrence(ev: Ev, i: Inst, title = ev.title): IcsOccurrence {
  if (ev.allDay) {
    const last = wallYmd(ymdToWall(i.date) + (ev.days - 1) * DAY_MS);
    return { uid: ev.uid, title, all_day: true, start_at: i.date, end_at: last };
  }
  return { uid: ev.uid, title, all_day: false, start_at: new Date(i.start).toISOString(), end_at: new Date(i.end).toISOString() };
}

/** Unfolds lines and walks components. */
function readComponents(text: string): { events: RawEvent[]; zones: Map<string, Observance[]> } {
  const events: RawEvent[] = [];
  const zones = new Map<string, Observance[]>();
  const lines: string[] = [];
  for (const raw of text.replace(/^﻿/, "").split(/\r\n|\n|\r/)) {
    if ((raw.startsWith(" ") || raw.startsWith("\t")) && lines.length) lines[lines.length - 1] += raw.slice(1);
    else lines.push(raw);
  }
  const stack: string[] = [];
  let ev: RawEvent | null = null;
  let tzid = "";
  let obsProps: Prop[] | null = null;
  let tzObs: Observance[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      const c = p.value.trim().toUpperCase();
      if (c === "VEVENT") {
        if (ev) events.push(ev);
        ev = { props: [] };
        stack.length = 0;
        stack.push("VCALENDAR");
      } else if (c === "VTIMEZONE") {
        tzid = "";
        tzObs = [];
      } else if ((c === "STANDARD" || c === "DAYLIGHT") && stack[stack.length - 1] === "VTIMEZONE") obsProps = [];
      stack.push(c);
      continue;
    }
    if (p.name === "END") {
      const c = p.value.trim().toUpperCase();
      const at = stack.lastIndexOf(c);
      if (at >= 0) stack.length = at;
      if (c === "VEVENT" && ev) {
        events.push(ev);
        ev = null;
      } else if ((c === "STANDARD" || c === "DAYLIGHT") && obsProps) {
        const o = parseObservance(obsProps);
        if (o) tzObs.push(o);
        obsProps = null;
      } else if (c === "VTIMEZONE" && tzid) zones.set(tzid, tzObs);
      continue;
    }
    const top = stack[stack.length - 1];
    if (top === "VEVENT" && ev) ev.props.push(p);
    else if ((top === "STANDARD" || top === "DAYLIGHT") && obsProps) obsProps.push(p);
    else if (top === "VTIMEZONE" && p.name === "TZID") tzid = p.value.trim();
  }
  if (ev) events.push(ev);
  return { events, zones };
}

/** Zone for a TZID: runtime zone name, Windows name, a zone name inside a longer id, the file's VTIMEZONE, a UTC offset. */
function makeZoneResolver(zones: Map<string, Observance[]>): ZoneResolver {
  const cache = new Map<string, Zone>();
  return (tzid) => {
    if (!tzid) return LOCAL_ZONE;
    const key = tzid.trim();
    const hit = cache.get(key);
    if (hit) return hit;
    let zone: Zone | null = null;
    if (/^(utc|gmt|z|etc\/utc|etc\/gmt)$/i.test(key)) zone = UTC_ZONE;
    zone ??= /^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)*$/.test(key) ? ianaZone(key) : null;
    const win = WINDOWS_ZONES[key.toLowerCase()];
    if (!zone && win) zone = ianaZone(win);
    if (!zone) {
      // "/mozilla.org/20050126_1/America/New_York", "(UTC+05:30) Chennai..." etc.
      const m = /([A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)\s*$/.exec(key);
      if (m) zone = ianaZone(m[1]);
    }
    if (!zone && zones.has(key)) zone = vtimezoneZone(zones.get(key)!);
    if (!zone) {
      const m = /(?:UTC|GMT)\s*([+-])(\d{1,2})(?::?(\d{2}))?/i.exec(key);
      if (m) zone = fixedZone((m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +(m[3] ?? 0)) * MIN_MS);
    }
    zone ??= LOCAL_ZONE;
    cache.set(key, zone);
    return zone;
  };
}

/**
 * Parses VEVENTs and unrolls repeats into occurrences overlapping [windowFrom, windowTo).
 * Supports: line unfolding, escaped text, DTSTART/DTEND/DURATION, VALUE=DATE, UTC "Z" times, TZID=<IANA zone>
 * (converted with Intl), floating times (treated as local), RRULE FREQ=DAILY|WEEKLY|MONTHLY|YEARLY with INTERVAL,
 * COUNT, UNTIL and BYDAY (weekly), EXDATE, RECURRENCE-ID overrides (replace that occurrence), STATUS:CANCELLED (skipped).
 * Unknown/unsupported rules: keep the first occurrence only. Never throws on bad input: skips the bad event.
 * At most `limit` occurrences, nearest to windowFrom first.
 *
 * Also: Windows zone names (Outlook), the file's own VTIMEZONE for unknown zone ids, BYMONTHDAY / BYMONTH /
 * BYSETPOS and BYDAY with ordinals ("2nd Tuesday") in monthly and yearly rules, BYDAY on daily rules, RDATE.
 * A timed event with no end gets one minute so it has a place on the calendar (end_at > start_at).
 */
export function parseIcs(text: string, windowFrom: Date, windowTo: Date, limit = 5000): IcsOccurrence[] {
  try {
    if (typeof text !== "string") return [];
    const from = windowFrom.getTime();
    const to = windowTo.getTime();
    if (Number.isNaN(from) || Number.isNaN(to) || from >= to || !(limit > 0)) return [];
    const { events: raws, zones } = readComponents(text);
    const zoneOf = makeZoneResolver(zones);
    const masters = new Map<string, Ev>();
    const overrides: Ev[] = [];
    const singles: Ev[] = [];
    raws.forEach((raw, index) => {
      try {
        const ev = toEvent(raw, zoneOf, index);
        if (!ev) return;
        if (ev.recurrenceId) overrides.push(ev);
        else if (!masters.has(ev.uid)) masters.set(ev.uid, ev);
        else singles.push(ev); // a second event with the same UID and no RECURRENCE-ID: keep it as its own event
      } catch {
        // skip the bad event
      }
    });

    const out: { occ: IcsOccurrence; start: number }[] = [];
    const push = (ev: Ev, i: Inst, title?: string) => out.push({ occ: toOccurrence(ev, i, title), start: i.start });
    const byUid = new Map<string, Ev[]>();
    for (const o of overrides) byUid.set(o.uid, [...(byUid.get(o.uid) ?? []), o]);

    for (const ev of [...masters.values(), ...singles]) {
      try {
        if (ev.cancelled) continue;
        const own = masters.get(ev.uid) === ev ? (byUid.get(ev.uid) ?? []) : [];
        const replaced = keySets(own.map((o) => o.recurrenceId!), ev);
        // Overridden instances are left out here; each override is added below at its own (possibly moved) time.
        for (const inst of expand(ev, from, to, limit)) {
          if (own.length && matches(replaced, inst, ev)) continue;
          push(ev, inst);
        }
      } catch {
        // skip the bad event
      }
    }
    for (const o of overrides) {
      try {
        if (o.cancelled) continue;
        const master = masters.get(o.uid);
        if (master?.cancelled) continue;
        const inst = makeInst(o, o.wall);
        if (inst.start < to && inst.end > from) push(o, inst);
      } catch {
        // skip the bad override
      }
    }
    out.sort((a, b) => a.start - b.start || (a.occ.uid < b.occ.uid ? -1 : a.occ.uid > b.occ.uid ? 1 : 0));
    return out.slice(0, limit).map((x) => x.occ);
  } catch {
    return [];
  }
}

// =====================================================================================================
// Writing

export interface IcsItem {
  uid: string;
  title: string;
  description?: string;
  location?: string;
  all_day: boolean;
  start_at: string;
  end_at: string;
  repeat?: IcsRepeat;
  repeat_until?: string | null;
  skip_dates?: string[];
  /** Minutes before start. */
  alarms?: number[];
  updated_at?: string;
}

export interface BuildIcsOptions {
  /**
   * IANA zone that repeating timed events are written in (with a VTIMEZONE), so their wall-clock time survives
   * DST changes the way the app shows them. Defaults to the runtime's zone; "UTC" writes everything in UTC.
   */
  timeZone?: string;
  /** DTSTAMP for items without updated_at (default: now). */
  now?: Date;
}

const utcStamp = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const wallStamp = (wall: number) => utcStamp(wall).slice(0, -1);
const dateStamp = (ymd: string) => ymd.replace(/-/g, "");

/** RFC 5545 TEXT: escape \ ; , and newlines; drop other control characters. */
function escapeText(s: string): string {
  return String(s ?? "")
    .replace(/\r\n|\r|\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

/** Folds a line at 75 octets (UTF-8), never inside a character. */
function fold(line: string): string {
  const enc = new TextEncoder();
  let out = "";
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > 75) {
      out += "\r\n ";
      len = 1;
    }
    out += ch;
    len += n;
  }
  return out;
}

const fmtOffset = (ms: number) => {
  const total = Math.round(ms / MIN_MS);
  const sign = total < 0 ? "-" : "+";
  return `${sign}${pad(Math.floor(Math.abs(total) / 60))}${pad(Math.abs(total) % 60)}`;
};

/** A VTIMEZONE for `tz`, worked out from the runtime's zone database for the given year. */
function vtimezone(tz: string, zone: Zone, year: number): string[] {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const changes: { at: number; from: number; to: number }[] = [];
  let prevT = start;
  let prevO = zone.offset(start);
  for (let t = start + DAY_MS; t <= end; t += DAY_MS) {
    const o = zone.offset(t);
    if (o !== prevO) {
      let lo = prevT;
      let hi = t;
      while (hi - lo > MIN_MS) {
        const mid = lo + Math.floor((hi - lo) / 2 / MIN_MS) * MIN_MS;
        if (mid <= lo) break;
        if (zone.offset(mid) === prevO) lo = mid;
        else hi = mid;
      }
      changes.push({ at: hi, from: prevO, to: o });
      prevO = o;
    }
    prevT = t;
  }
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`];
  const WDS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  if (changes.length === 2 && changes[0].to === changes[1].from && changes[1].to === changes[0].from) {
    for (const c of changes) {
      const wall = c.at + c.from; // local time just before the change
      const d = new Date(wall);
      const day = d.getUTCDate();
      const n = day + 7 > dim(d.getUTCFullYear(), d.getUTCMonth()) ? -1 : Math.ceil(day / 7);
      const kind = c.to > c.from ? "DAYLIGHT" : "STANDARD";
      lines.push(
        `BEGIN:${kind}`,
        `DTSTART:${wallStamp(wall)}`,
        `TZOFFSETFROM:${fmtOffset(c.from)}`,
        `TZOFFSETTO:${fmtOffset(c.to)}`,
        `RRULE:FREQ=YEARLY;BYMONTH=${d.getUTCMonth() + 1};BYDAY=${n}${WDS[d.getUTCDay()]}`,
        `END:${kind}`,
      );
    }
  } else {
    const first = changes.length ? changes[0].from : prevO;
    lines.push("BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${fmtOffset(first)}`, `TZOFFSETTO:${fmtOffset(first)}`, "END:STANDARD");
    for (const c of changes) {
      const kind = c.to > c.from ? "DAYLIGHT" : "STANDARD";
      lines.push(`BEGIN:${kind}`, `DTSTART:${wallStamp(c.at + c.from)}`, `TZOFFSETFROM:${fmtOffset(c.from)}`, `TZOFFSETTO:${fmtOffset(c.to)}`, `END:${kind}`);
    }
  }
  lines.push("END:VTIMEZONE");
  return lines;
}

function runtimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const dayOf = (s: unknown): string | null => {
  if (typeof s !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m && validYmd(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

/**
 * A complete VCALENDAR (CRLF line endings, lines folded at 75 octets, text escaped). Timed events in UTC;
 * all-day as VALUE=DATE with exclusive DTEND. Monthly repeats on the 29th-31st use BYMONTHDAY so months without
 * that day are skipped (matching the app). skip_dates become EXDATE in the event's own form.
 *
 * Repeating timed events are the exception to "UTC": they are written in `opts.timeZone` (default: the
 * runtime's zone) with a VTIMEZONE, so "every Friday 7 pm" stays at 7 pm after a DST change, like the app.
 * When that zone is UTC (e.g. on a server), they are written in UTC too.
 */
export function buildIcs(calendarName: string, items: IcsItem[], opts: BuildIcsOptions = {}): string {
  const tzName = opts.timeZone ?? runtimeZone();
  const isUtc = /^(utc|etc\/utc|gmt|etc\/gmt|z)$/i.test(tzName);
  const zone = isUtc ? null : ianaZone(tzName);
  const nowStamp = utcStamp((opts.now ?? new Date()).getTime());
  const body: string[] = [];
  let tzYear: number | null = null;

  for (const it of Array.isArray(items) ? items : []) {
    if (!it || typeof it !== "object") continue;
    const repeat = it.repeat && it.repeat !== "none" && ["daily", "weekly", "biweekly", "monthly", "yearly"].includes(it.repeat) ? it.repeat : null;
    const until = dayOf(it.repeat_until);
    const skips = [...new Set((Array.isArray(it.skip_dates) ? it.skip_dates : []).map(dayOf).filter((d): d is string => !!d))].sort();
    const updated = typeof it.updated_at === "string" ? new Date(it.updated_at).getTime() : NaN;
    const lines: string[] = ["BEGIN:VEVENT", `UID:${escapeText(it.uid || "groupy-item")}`, `DTSTAMP:${Number.isNaN(updated) ? nowStamp : utcStamp(updated)}`];
    if (!Number.isNaN(updated)) lines.push(`LAST-MODIFIED:${utcStamp(updated)}`);
    lines.push(`SUMMARY:${escapeText(it.title || "Untitled")}`);
    if (it.location) lines.push(`LOCATION:${escapeText(it.location)}`);
    if (it.description) lines.push(`DESCRIPTION:${escapeText(it.description)}`);

    let dom: number;
    let month: number;
    if (it.all_day) {
      const first = dayOf(it.start_at);
      if (!first) continue;
      const lastRaw = dayOf(it.end_at);
      const last = lastRaw && lastRaw >= first ? lastRaw : first;
      lines.push(`DTSTART;VALUE=DATE:${dateStamp(first)}`, `DTEND;VALUE=DATE:${dateStamp(wallYmd(ymdToWall(last) + DAY_MS))}`);
      dom = +first.slice(8, 10);
      month = +first.slice(5, 7);
      if (repeat) {
        lines.push(rrule(repeat, dom, month, until ? `;UNTIL=${dateStamp(until)}` : ""));
        if (skips.length) lines.push(`EXDATE;VALUE=DATE:${skips.map(dateStamp).join(",")}`);
      }
    } else {
      const s = new Date(it.start_at).getTime();
      let e = new Date(it.end_at).getTime();
      if (Number.isNaN(s)) continue;
      if (Number.isNaN(e) || e < s) e = s;
      if (repeat && zone) {
        // Local wall-clock form so the repeat keeps its local time.
        const sw = utcToWall(zone, s);
        const ew = utcToWall(zone, e);
        const tod = ((sw % DAY_MS) + DAY_MS) % DAY_MS;
        const d = new Date(sw);
        dom = d.getUTCDate();
        month = d.getUTCMonth() + 1;
        const year = d.getUTCFullYear();
        tzYear = tzYear === null ? year : Math.min(tzYear, year);
        lines.push(`DTSTART;TZID=${tzName}:${wallStamp(sw)}`, `DTEND;TZID=${tzName}:${wallStamp(ew)}`);
        const untilUtc = until ? wallToUtc(zone, ymdToWall(until) + DAY_MS) - 1000 : null;
        lines.push(rrule(repeat, dom, month, untilUtc !== null ? `;UNTIL=${utcStamp(untilUtc)}` : ""));
        if (skips.length) lines.push(`EXDATE;TZID=${tzName}:${skips.map((k) => wallStamp(ymdToWall(k) + tod)).join(",")}`);
      } else {
        lines.push(`DTSTART:${utcStamp(s)}`, `DTEND:${utcStamp(e)}`);
        const d = new Date(s);
        dom = d.getUTCDate();
        month = d.getUTCMonth() + 1;
        if (repeat) {
          const tod = s % DAY_MS;
          lines.push(rrule(repeat, dom, month, until ? `;UNTIL=${utcStamp(ymdToWall(until) + DAY_MS - 1000)}` : ""));
          if (skips.length) lines.push(`EXDATE:${skips.map((k) => utcStamp(ymdToWall(k) + tod)).join(",")}`);
        }
      }
    }

    const seen = new Set<number>();
    for (const m of Array.isArray(it.alarms) ? it.alarms : []) {
      if (!Number.isInteger(m) || m < 0 || m > 40_320 || seen.has(m)) continue;
      seen.add(m);
      // All-day reminders count back from 09:00 on the first day, as in the app.
      const delta = it.all_day ? 540 - m : -m;
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(it.title || "Reminder")}`, delta >= 0 && it.all_day ? `TRIGGER:PT${delta}M` : `TRIGGER:-PT${Math.abs(delta)}M`, "END:VALARM");
    }
    lines.push("END:VEVENT");
    body.push(...lines);
  }

  const name = escapeText(calendarName || "Groupy");
  const head = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Groupy//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${name}`, `NAME:${name}`];
  if (zone) head.push(`X-WR-TIMEZONE:${tzName}`);
  head.push("REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  const tzBlock = zone && tzYear !== null ? vtimezone(tzName, zone, tzYear) : [];
  return [...head, ...tzBlock, ...body, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

function rrule(repeat: IcsRepeat, dom: number, month: number, untilPart: string): string {
  switch (repeat) {
    case "daily":
      return `RRULE:FREQ=DAILY${untilPart}`;
    case "weekly":
      return `RRULE:FREQ=WEEKLY${untilPart}`;
    case "biweekly":
      return `RRULE:FREQ=WEEKLY;INTERVAL=2${untilPart}`;
    case "monthly":
      return `RRULE:FREQ=MONTHLY${dom >= 29 ? `;BYMONTHDAY=${dom}` : ""}${untilPart}`;
    default:
      return `RRULE:FREQ=YEARLY${month === 2 && dom === 29 ? ";BYMONTH=2;BYMONTHDAY=29" : ""}${untilPart}`;
  }
}
