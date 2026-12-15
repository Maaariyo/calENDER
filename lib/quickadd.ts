// Natural-language quick add: "Dinner Fri 7pm for 2h at Toit with Asha and Ravi". Pure and deterministic.
import type { Repeat } from "./types.ts";
import { addDays, fmtDate, fmtRange, isYmd, pad, ymd } from "./dates.ts";

export interface QuickAddResult {
  title: string;
  all_day: boolean;
  start: Date;
  /** Exclusive. All-day: midnight after the last day. */
  end: Date;
  location: string;
  /** Member ids recognised after "with". */
  attendees: string[];
  repeat: Repeat;
  /** Human chips for what was understood, e.g. ["Fri 20 Dec", "7–9 pm", "at Toit", "with Asha, Ravi"]. */
  understood: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Text with "used up" spans. Recognisers run regexes over a lower-cased copy; a recognised span is replaced by
// MASK characters (same length, so indexes stay valid) and acts as a hard separator for later recognisers.

const MASK = "\u0001";
const L = "(?<![\\p{L}\\p{N}])"; // word start
const R = "(?![\\p{L}\\p{N}])"; // word end

class Text {
  readonly orig: string;
  low: string;
  constructor(s: string) {
    this.orig = s;
    let low = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const l = c.toLowerCase();
      low += l.length === 1 ? l : c; // keep indexes aligned
    }
    this.low = low;
  }
  mask(start: number, end: number) {
    if (end <= start) return;
    this.low = this.low.slice(0, start) + MASK.repeat(end - start) + this.low.slice(end);
  }
  /** First match that `accept` approves; it is masked and returned. */
  take(source: string, accept: (m: RegExpExecArray) => boolean = () => true): RegExpExecArray | null {
    const re = new RegExp(source, "gu");
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.low))) {
      if (m[0].length > 0 && accept(m)) {
        this.mask(m.index, m.index + m[0].length);
        return m;
      }
      re.lastIndex = m.index + 1;
    }
    return null;
  }
  /** What's left of the original text, masked spans turned into spaces. */
  rest(): string {
    let s = "";
    for (let i = 0; i < this.orig.length; i++) s += this.low[i] === MASK ? " " : this.orig[i];
    return s;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Vocabulary

const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = `(\\d+(?:\\.\\d+)?|${Object.keys(NUM_WORDS).join("|")})`;
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY = "(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
const WEEKDAY_PLURAL = "(sundays|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays)";
const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const ORD = "(?:st|nd|rd|th)?";
const YEAR = `(?:,?\\s+(\\d{4})${R})?`;
const ON = "(?:on\\s+)?";
const RANGE_SEP = "\\s*(?:-|–|—|to|till|until|through|thru)\\s*";
/** One side of a time: "7", "7pm", "7:30 pm", "19:00", "7.30pm", "noon", "midnight". */
const SIDE = "(\\d{1,2}(?:[:.]\\d{2})?(?:\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|[ap](?![\\p{L}\\p{N}]))?|noon|midday|midnight)";

const PM_HINTS = /(?<![\p{L}\p{N}])(tonight|tonite|evening|night|dinner|supper|drinks|party|pub|movie|concert)(?![\p{L}\p{N}])/u;
const AM_HINTS = /(?<![\p{L}\p{N}])(morning|breakfast|brunch|sunrise)(?![\p{L}\p{N}])/u;

const REPEAT_CHIP: Record<Repeat, string> = { none: "", daily: "Every day", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month", yearly: "Every year" };

const monthIndex = (s: string) => MONTH_KEYS.indexOf(s.slice(0, 3));
const weekdayIndex = (s: string) => WEEKDAY_KEYS.indexOf(s.slice(0, 3));
const num = (s: string) => (s in NUM_WORDS ? NUM_WORDS[s] : Number(s));

// ---------------------------------------------------------------------------------------------------------------
// Times

interface TimeAtom {
  /** Fixed minutes from midnight (noon, midnight, "7pm", "19:00"), or null when am/pm must be guessed. */
  fixed: number | null;
  /** Hour 1..12 when ambiguous. */
  hour: number;
  minute: number;
  meridiem: "am" | "pm" | null;
  explicit: boolean; // has am/pm, a colon, or is a word like noon
}

function parseSide(raw: string): TimeAtom | null {
  const s = raw.replace(/\s+/g, "").replace(/\./g, (_m, i: number, str: string) => (/\d/.test(str[i + 1] ?? "") ? ":" : ""));
  if (s === "noon" || s === "midday") return { fixed: 720, hour: 12, minute: 0, meridiem: "pm", explicit: true };
  if (s === "midnight") return { fixed: 1440, hour: 12, minute: 0, meridiem: "am", explicit: true };
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm|a|p)?$/.exec(s);
  if (!m) return null;
  const h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  const mer = m[3] ? (m[3][0] === "a" ? "am" : "pm") : null;
  if (mi > 59) return null;
  if (mer) {
    if (h < 1 || h > 12) return null;
    return { fixed: (h % 12) * 60 + mi + (mer === "pm" ? 720 : 0), hour: h, minute: mi, meridiem: mer, explicit: true };
  }
  if (h > 24 || (h === 24 && mi > 0)) return null;
  const colon = m[2] !== undefined;
  // 24-hour forms: 13:00-23:59, 00:xx, "07:30" with a leading zero, 24:00.
  if (h === 0 || h >= 13 || (colon && m[1].length === 2 && m[1][0] === "0")) return { fixed: h * 60 + mi, hour: h, minute: mi, meridiem: null, explicit: true };
  return { fixed: null, hour: h, minute: mi, meridiem: null, explicit: colon };
}

/** Minutes for an atom whose am/pm is unknown: hints from the text, else 1-7 → pm, 8-11 → am, 12 → noon. */
function guess(a: TimeAtom, hint: "am" | "pm" | null): number {
  if (a.fixed !== null) return a.fixed;
  const h12 = a.hour % 12;
  if (hint === "pm") return (a.hour === 12 ? 12 : h12 + 12) * 60 + a.minute;
  if (hint === "am") return (a.hour === 12 ? 12 : h12) * 60 + a.minute;
  if (a.hour >= 1 && a.hour <= 7) return (h12 + 12) * 60 + a.minute;
  return (a.hour === 12 ? 12 : h12) * 60 + a.minute;
}

/** The end of a range: the reading (am/pm) that comes soonest after the start; overnight if none does. */
function resolveEnd(start: number, end: TimeAtom, startAtom: TimeAtom): number {
  let candidates: number[];
  if (end.fixed !== null) candidates = [end.fixed];
  else if (startAtom.meridiem && end.hour !== 12) {
    // "7pm-9" → 9 pm; "11am-1" → 1 pm (same meridiem first, then the other).
    const same = (end.hour % 12) * 60 + end.minute + (startAtom.meridiem === "pm" ? 720 : 0);
    const other = (end.hour % 12) * 60 + end.minute + (startAtom.meridiem === "pm" ? 0 : 720);
    candidates = [same, other];
  } else candidates = [(end.hour % 12) * 60 + end.minute, (end.hour % 12) * 60 + end.minute + 720];
  const after = candidates.filter((c) => c > start).sort((a, b) => a - b);
  if (after.length) return after[0];
  return Math.min(...candidates) + 1440;
}

/** The start of a range whose end has am/pm: same meridiem as the end unless that would start after it. */
function resolveStart(start: TimeAtom, end: TimeAtom, endMin: number, hint: "am" | "pm" | null): number {
  if (start.fixed !== null) return start.fixed;
  if (end.meridiem) {
    const base = (start.hour % 12) * 60 + start.minute;
    const same = base + (end.meridiem === "pm" ? 720 : 0);
    if (same < endMin) return same;
    const other = base + (end.meridiem === "pm" ? 0 : 720);
    if (other < endMin) return other;
    return same;
  }
  return guess(start, hint);
}

// ---------------------------------------------------------------------------------------------------------------
// Dates

function validDate(y: number, m0: number, d: number): string | null {
  if (m0 < 0 || m0 > 11 || d < 1 || d > 31 || y < 1000 || y > 9999) return null;
  const s = `${y}-${pad(m0 + 1)}-${pad(d)}`;
  return isYmd(s) ? s : null;
}

/** Day + month without a year: this year, or the next year it exists in if already past (or invalid, e.g. Feb 29). */
function rollYear(m0: number, d: number, today: string): string | null {
  const y = +today.slice(0, 4);
  for (let k = 0; k <= 8; k++) {
    const s = validDate(y + k, m0, d);
    if (s && s >= today) return s;
  }
  return null;
}

/** "the 20th": this month, or the next month that has that day. */
function rollMonthDay(d: number, today: string): string | null {
  const y = +today.slice(0, 4);
  const m0 = +today.slice(5, 7) - 1;
  for (let k = 0; k <= 12; k++) {
    const s = validDate(y + Math.floor((m0 + k) / 12), (m0 + k) % 12, d);
    if (s && s >= today) return s;
  }
  return null;
}

function fullYear(s: string | undefined): number | null {
  if (!s) return null;
  const n = +s;
  return s.length === 2 ? 2000 + n : n;
}

// ---------------------------------------------------------------------------------------------------------------
// People

type MemberLike = { id: string; display_name: string };

function matchMember(phrase: string, members: MemberLike[]): MemberLike | null {
  const p = phrase.toLowerCase().replace(/[.,;:!?]+$/, "").replace(/['’]s$/, "").trim();
  if (!p) return null;
  const named = members.filter((m) => typeof m.display_name === "string" && m.display_name.trim());
  const full = named.find((m) => m.display_name.trim().toLowerCase() === p);
  if (full) return full;
  const first = named.find((m) => m.display_name.trim().split(/\s+/)[0].toLowerCase() === p);
  if (first) return first;
  if (p.length < 2) return null;
  const prefix = named.filter((m) => m.display_name.trim().toLowerCase().startsWith(p));
  return prefix.length === 1 ? prefix[0] : null;
}

// ---------------------------------------------------------------------------------------------------------------

const JOIN_START = new Set(["on", "at", "@", "from", "to", "with", "and", "by", "every", "till", "until", "between", "-", "–", "—", ",", "·", ":", "|", "&", "+"]);
const JOIN_END = new Set([...JOIN_START, "for", "in", "the", "of", "this", "next", "around", "starting"]);

function cleanTitle(s: string): string {
  const words = s.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const norm = (w: string) => w.toLowerCase().replace(/^[,;:·]+|[,;:·]+$/g, "") || w;
  while (words.length && (JOIN_START.has(norm(words[0])) || /^[\p{P}\p{S}]+$/u.test(words[0]))) words.shift();
  while (words.length && (JOIN_END.has(norm(words[words.length - 1])) || /^[\p{P}\p{S}]+$/u.test(words[words.length - 1]))) words.pop();
  let t = words.join(" ").replace(/\s+([,;:!?])/g, "$1").replace(/^[,;:\-–—·\s]+|[,;:\-–—·\s]+$/g, "");
  t = t.replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  if (t) t = t[0].toUpperCase() + t.slice(1);
  return t.slice(0, 120).trim();
}

/**
 * Understands (case-insensitive, anywhere in the text):
 * - days: today, tonight (19:00 default), tomorrow, weekday names (next one after today; "next fri" = the one after that),
 *   "20 dec", "dec 20", "20/12" (day/month), "20/12/2027"; dates already past this year roll to next year.
 * - times: "7pm", "7:30 pm", "19:00", "noon", "midnight", ranges "7-9pm", "7pm-9pm", "from 7 to 9pm".
 * - duration: "for 2h", "for 90 min", "for 1.5 hours" (default 60 min, all-day = 1 day).
 * - "all day"; repeats: "daily", "every day", "weekly", "every week", "every fri" (weekly), "every 2 weeks",
 *   "monthly", "every month", "yearly", "every year".
 * - location: "at <place>" or "@ <place>" — but "at 7pm" is a time, not a place. Location runs to the next keyword.
 * - people: "with A, B and C" matched to members by display name (case-insensitive, first-name prefix ok).
 * No day and no time: today, next whole hour. A time with no day: today, or tomorrow if that time has passed.
 * Returns null when no title remains after removing the recognised parts.
 *
 * Also understood: "this fri" (on or after today), "fridays" / "every fri" (weekly, first one on or after today),
 * "day after tomorrow", "in 3 days", "on the 20th", "2027-01-05", "20-22 dec" (several days), "for 3 days",
 * "this/tomorrow morning|afternoon|evening|night", "between 7 and 9pm", "with everyone".
 * A day with no time makes an all-day event. A bare hour ("at 7") is read as pm for 1-7 and am for 8-11 unless
 * the text says otherwise (dinner, tonight, morning, breakfast...).
 */
export function parseQuickAdd(text: string, now: Date, members: { id: string; display_name: string }[], defaultMinutes = 60): QuickAddResult | null {
  if (typeof text !== "string" || !(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  const input = text.replace(/[\r\n\t]+/g, " ").slice(0, 500);
  if (!input.trim()) return null;
  const t = new Text(input);
  const today = ymd(now);
  const people = Array.isArray(members) ? members : [];

  let allDay = false;
  let repeat: Repeat = "none";
  let repeatWeekday: number | null = null;
  let durationMin: number | null = null;
  let durationDays: number | null = null;
  let day: string | null = null;
  let endDay: string | null = null;
  /** Default time from a part of day ("tonight" 19:00), minutes. */
  let podMinutes: number | null = null;
  let hint: "am" | "pm" | null = PM_HINTS.test(t.low) && !AM_HINTS.test(t.low) ? "pm" : AM_HINTS.test(t.low) && !PM_HINTS.test(t.low) ? "am" : null;
  let startAtom: TimeAtom | null = null;
  let endAtom: TimeAtom | null = null;

  // ---- all day
  if (t.take(`${L}all[\\s-]?day(?:\\s+long)?${R}`)) allDay = true;

  // ---- repeats
  if (t.take(`${L}(?:every|each)\\s+(?:other|2|two|second)\\s+weeks?${R}|${L}(?:bi-?weekly|fortnightly|every\\s+fortnight)${R}`)) repeat = "biweekly";
  if (repeat === "none") {
    const wd = t.take(`${L}${ON}(?:every|each)\\s+${WEEKDAY}${R}`) ?? t.take(`${L}${ON}(?:every\\s+)?${WEEKDAY_PLURAL}${R}`);
    if (wd) {
      repeat = "weekly";
      repeatWeekday = weekdayIndex(wd[1]);
    }
  } else {
    // "every 2 weeks on thu": the weekday picks the first day.
    const wd = t.take(`${L}${ON}${WEEKDAY_PLURAL}${R}`);
    if (wd) repeatWeekday = weekdayIndex(wd[1]);
  }
  if (repeat === "none") {
    if (t.take(`${L}(?:(?:every|each)\\s+(?:single\\s+)?day|daily|everyday)${R}`)) repeat = "daily";
    else if (t.take(`${L}(?:(?:every|each)\\s+week|weekly)${R}`)) repeat = "weekly";
    else if (t.take(`${L}(?:(?:every|each)\\s+month|monthly)${R}`)) repeat = "monthly";
    else if (t.take(`${L}(?:(?:every|each)\\s+year|yearly|annually)${R}`)) repeat = "yearly";
  }

  // ---- duration
  void (
    t.take(`${L}for\\s+half\\s+an?\\s+hour${R}`, () => ((durationMin = 30), true)) ??
    t.take(`${L}for\\s+(?:an?|one)\\s+hour\\s+and\\s+a\\s+half${R}`, () => ((durationMin = 90), true)) ??
    t.take(`${L}(for\\s+)?${NUM}\\s*(h|hrs?|hours?|m|mins?|minutes?|d|days?)(?:\\s*(?:and\\s+)?(\\d{1,2})\\s*(m|mins?|minutes?)?)?${R}`, (m) => {
      const hasFor = !!m[1];
      const n = num(m[2]);
      const unit = m[3];
      const isWord = m[2] in NUM_WORDS;
      // Without "for", only compact digit forms ("2h", "90 min") count; days always need "for".
      if (!hasFor && (isWord || unit[0] === "d")) return false;
      if (!(n > 0)) return false;
      if (unit[0] === "d") {
        if (m[4] || !Number.isInteger(n) || n > 31) return false;
        durationDays = n;
        return true;
      }
      let minutes = unit[0] === "h" ? n * 60 : n;
      if (m[4]) {
        if (unit[0] !== "h") return false;
        minutes += +m[4];
      }
      minutes = Math.round(minutes);
      if (minutes < 1 || minutes > 31 * 1440) return false;
      durationMin = minutes;
      return true;
    })
  );

  // ---- dates (the first one found wins)
  const setDay = (d: string | null, end?: string | null): boolean => {
    if (!d) return false;
    day = d;
    if (end && end > d) endDay = end;
    return true;
  };
  const afterDay = (m: RegExpExecArray) => {
    // "tomorrow morning", "fri night": a part of the day right after the day.
    const tail = new RegExp(`^\\s+(?:in\\s+the\\s+)?(morning|afternoon|evening|night)${R}`, "u").exec(t.low.slice(m.index + m[0].length));
    if (tail) {
      t.mask(m.index + m[0].length, m.index + m[0].length + tail[0].length);
      setPod(tail[1]);
    }
  };
  const setPod = (w: string) => {
    if (w === "morning") {
      podMinutes = 9 * 60;
      hint = "am";
    } else if (w === "afternoon") {
      podMinutes = 15 * 60;
      hint = "pm";
    } else if (w === "evening") {
      podMinutes = 18 * 60;
      hint = "pm";
    } else {
      podMinutes = 19 * 60;
      hint = "pm";
    }
  };

  // "20-22 dec", "dec 20-22", "20 dec - 2 jan"
  let m: RegExpExecArray | null =
    t.take(`${L}(?:from\\s+|on\\s+)?(\\d{1,2})${ORD}\\s+${MONTH}\\.?${RANGE_SEP}(\\d{1,2})${ORD}\\s+${MONTH}${R}${YEAR}`, (r) => {
      const y = fullYear(r[5]);
      const a = y ? validDate(y, monthIndex(r[2]), +r[1]) : rollYear(monthIndex(r[2]), +r[1], today);
      if (!a) return false;
      let b = validDate(+a.slice(0, 4), monthIndex(r[4]), +r[3]);
      if (b && b < a) b = validDate(+a.slice(0, 4) + 1, monthIndex(r[4]), +r[3]);
      return !!b && setDay(a, b);
    }) ??
    t.take(`${L}(?:from\\s+|on\\s+)?(?:the\\s+)?(\\d{1,2})${ORD}${RANGE_SEP}(?:the\\s+)?(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MONTH}${R}${YEAR}`, (r) => {
      const mo = monthIndex(r[3]);
      const y = fullYear(r[4]);
      const a = y ? validDate(y, mo, +r[1]) : rollYear(mo, +r[1], today);
      const b = a ? validDate(+a.slice(0, 4), mo, +r[2]) : null;
      return !!a && !!b && b >= a && setDay(a, b);
    }) ??
    t.take(`${L}(?:from\\s+|on\\s+)?${MONTH}\\.?\\s+(\\d{1,2})${ORD}${RANGE_SEP}(\\d{1,2})${ORD}${R}${YEAR}`, (r) => {
      const mo = monthIndex(r[1]);
      const y = fullYear(r[4]);
      const a = y ? validDate(y, mo, +r[2]) : rollYear(mo, +r[2], today);
      const b = a ? validDate(+a.slice(0, 4), mo, +r[3]) : null;
      return !!a && !!b && b >= a && setDay(a, b);
    });
  // "20 dec", "20th of december 2027", "dec 20", "december 20th, 2027"
  m ??=
    t.take(`${L}${ON}(?:the\\s+)?(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MONTH}\\.?${R}${YEAR}`, (r) => {
      const y = fullYear(r[3]);
      return setDay(y ? validDate(y, monthIndex(r[2]), +r[1]) : rollYear(monthIndex(r[2]), +r[1], today));
    }) ??
    t.take(`${L}${ON}${MONTH}\\.?\\s+(?:the\\s+)?(\\d{1,2})${ORD}${R}${YEAR}`, (r) => {
      const y = fullYear(r[3]);
      return setDay(y ? validDate(y, monthIndex(r[1]), +r[2]) : rollYear(monthIndex(r[1]), +r[2], today));
    });
  // "2027-01-05", "20/12", "20/12/2027", "20.12.2027"
  m ??=
    t.take(`${L}${ON}(\\d{4})-(\\d{1,2})-(\\d{1,2})${R}`, (r) => setDay(validDate(+r[1], +r[2] - 1, +r[3]))) ??
    t.take(`${L}${ON}(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?${R}`, (r) => {
      const y = fullYear(r[3]);
      return setDay(y ? validDate(y, +r[2] - 1, +r[1]) : rollYear(+r[2] - 1, +r[1], today));
    }) ??
    t.take(`${L}${ON}(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})${R}`, (r) => setDay(validDate(fullYear(r[3])!, +r[2] - 1, +r[1])));
  // "on the 20th", "on 5th", or "the 20th" at the very end
  m ??=
    t.take(`${L}on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)${R}`, (r) => setDay(rollMonthDay(+r[1], today))) ??
    t.take(`${L}the\\s+(\\d{1,2})(?:st|nd|rd|th)\\s*$`, (r) => setDay(rollMonthDay(+r[1], today)));
  // relative days
  m ??=
    t.take(`${L}${ON}(?:the\\s+)?day\\s+after\\s+(?:tomorrow|tmrw)${R}`, () => setDay(addDays(today, 2))) ??
    t.take(`${L}(?:(?:at\\s+)?(\\d{1,2}(?:[:.]\\d{2})?)\\s+)?(?:tonight|tonite)${R}`, (r) => {
      setPod("night");
      if (r[1]) {
        const a = parseSide(r[1]);
        if (a) startAtom = a;
      }
      return setDay(today);
    }) ??
    t.take(`${L}this\\s+(morning|afternoon|evening)${R}`, (r) => {
      setPod(r[1]);
      return setDay(today);
    }) ??
    t.take(`${L}(?:today|tdy)${R}`, () => setDay(today)) ??
    t.take(`${L}(?:tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow|tomoz)${R}`, () => setDay(addDays(today, 1))) ??
    t.take(`${L}in\\s+${NUM}\\s+(days?|weeks?)${R}`, (r) => {
      const n = num(r[1]);
      if (!Number.isInteger(n) || n < 1 || n > 366) return false;
      return setDay(addDays(today, r[2].startsWith("w") ? n * 7 : n));
    });
  // weekdays
  m ??= t.take(`${L}${ON}(?:(next|this|coming)\\s+)?${WEEKDAY}${R}`, (r) => {
    const target = weekdayIndex(r[2]);
    const diff = (target - now.getDay() + 7) % 7;
    const days = r[1] === "this" ? diff : r[1] === "next" ? (diff === 0 ? 7 : diff) + 7 : diff === 0 ? 7 : diff;
    return setDay(addDays(today, days));
  });
  if (m) afterDay(m);
  else {
    // "this weekend" / "next weekend": Saturday and Sunday.
    t.take(`${L}(?:(this|next)\\s+)weekend${R}`, (r) => {
      const sat = addDays(today, (6 - now.getDay() + 7) % 7);
      const start = r[1] === "next" ? addDays(sat, 7) : sat;
      return setDay(start, addDays(start, 1));
    });
  }

  // ---- times
  const range = t.take(`${L}(?:(from|between|at|@)\\s+)?${SIDE}${RANGE_SEP.replace("through|thru", "through|thru|and")}${SIDE}${R}`, (r) => {
    const a = parseSide(r[2]);
    const b = parseSide(r[3]);
    if (!a || !b) return false;
    const usesAnd = /\band\b/.test(r[0].slice(r[1] ? r[1].length : 0));
    if (usesAnd && r[1] !== "between") return false;
    // Bare "10-12" is too ambiguous (scores, dates) unless introduced by from/between/at.
    if (!r[1] && !a.explicit && !b.explicit) return false;
    startAtom = a;
    endAtom = b;
    return true;
  });
  if (!range) {
    t.take(`${L}(?:at|@|around|from|by)\\s*${SIDE}${R}`, (r) => {
      const a = parseSide(r[1]);
      if (!a) return false;
      startAtom = a;
      return true;
    }) ??
      t.take(`${L}${SIDE}${R}`, (r) => {
        const a = parseSide(r[1]);
        // A bare number is a time only with am/pm or a colon ("7pm", "19:00"), not "7.30" alone.
        if (!a || !a.explicit || (/\.\d/.test(r[1]) && !/[ap]/.test(r[1]))) return false;
        startAtom = a;
        return true;
      });
  }

  // ---- location: "at <place>" / "@ <place>" up to the next keyword or recognised part
  let location = "";
  const STOP = new Set(["with", "for", "from", "on", "every", "at", "until", "till", "by"]);
  {
    const re = new RegExp(`${L}at\\s+|@\\s*`, "gu");
    let lm: RegExpExecArray | null;
    while ((lm = re.exec(t.low))) {
      const startIdx = lm.index;
      let i = lm.index + lm[0].length;
      const words: { s: number; e: number }[] = [];
      const wordRe = /[^\s\u0001]+/gu;
      wordRe.lastIndex = i;
      let wm: RegExpExecArray | null;
      while ((wm = wordRe.exec(t.low))) {
        // stop at a recognised (masked) span between words
        if (t.low.slice(i, wm.index).includes(MASK)) break;
        const w = wm[0].replace(/[,;:.!?]+$/, "");
        if (STOP.has(w) || wm[0].startsWith("@")) break;
        words.push({ s: wm.index, e: wm.index + wm[0].length });
        i = wm.index + wm[0].length;
      }
      if (words.length === 0) continue;
      const endIdx = words[words.length - 1].e;
      const place = t.orig.slice(words[0].s, endIdx).replace(/[,;:.!?\-–—]+$/, "").trim();
      if (!place) continue;
      location = place.slice(0, 200);
      t.mask(startIdx, endIdx);
      break;
    }
  }

  // ---- people: "with A, B and C"
  const attendees: string[] = [];
  const names: string[] = [];
  const unknown: string[] = [];
  let everyone = false;
  {
    const re = new RegExp(`${L}with\\s+`, "gu");
    let pm: RegExpExecArray | null;
    while ((pm = re.exec(t.low))) {
      const segStart = pm.index + pm[0].length;
      let segEnd = t.low.indexOf(MASK, segStart);
      if (segEnd < 0) segEnd = t.low.length;
      const seg = t.low.slice(segStart, segEnd);
      const tokens: { w: string; s: number; e: number }[] = [];
      const tokRe = /[\p{L}\p{N}'’.-]+/gu;
      let tm: RegExpExecArray | null;
      while ((tm = tokRe.exec(seg))) tokens.push({ w: tm[0], s: segStart + tm.index, e: segStart + tm.index + tm[0].length });
      const sepBetween = (a: number, b: number) => /[,&+]/.test(t.low.slice(tokens[a].e, tokens[b].s));
      const found: MemberLike[] = [];
      const unk: string[] = [];
      let all = false;
      let lastEnd = -1;
      let i = 0;
      while (i < tokens.length) {
        const w = tokens[i].w;
        if (w === "and") {
          i++;
          continue;
        }
        if (STOP.has(w) && w !== "by") break;
        if (/^(everyone|everybody|all|us)$/.test(w)) {
          all = true;
          lastEnd = tokens[i].e;
          i++;
          continue;
        }
        let matched: { member: MemberLike; n: number } | null = null;
        for (let n = Math.min(3, tokens.length - i); n >= 1; n--) {
          let joined = true;
          for (let k = i; k < i + n - 1; k++) if (sepBetween(k, k + 1) || tokens[k + 1].w === "and") joined = false;
          if (!joined) continue;
          const phrase = t.orig.slice(tokens[i].s, tokens[i + n - 1].e);
          const member = matchMember(phrase, people);
          if (member) {
            matched = { member, n };
            break;
          }
        }
        if (matched) {
          if (!found.includes(matched.member)) found.push(matched.member);
          lastEnd = tokens[i + matched.n - 1].e;
          i += matched.n;
          continue;
        }
        // An unknown single name in a list ("with Asha, Bob and Dev") is kept for the title.
        const listy = i + 1 >= tokens.length || sepBetween(i, i + 1) || tokens[i + 1].w === "and";
        if (listy && /^\p{L}/u.test(w) && (found.length > 0 || i + 1 < tokens.length)) {
          unk.push(t.orig.slice(tokens[i].s, tokens[i].e));
          lastEnd = tokens[i].e;
          i++;
          continue;
        }
        break;
      }
      if (found.length === 0 && !all) continue;
      for (const f of found) {
        attendees.push(f.id);
        names.push(f.display_name.trim());
      }
      unknown.push(...unk);
      everyone = all && found.length === 0;
      t.mask(pm.index, lastEnd);
      break;
    }
  }

  // ---- title
  let title = cleanTitle(t.rest());
  if (unknown.length) title = cleanTitle(`${title} with ${unknown.join(", ")}`);
  if (!title) return null;

  // ---- put the time together
  let startMin: number | null = null;
  let endMin: number | null = null;
  if (startAtom) {
    const sa: TimeAtom = startAtom;
    if (endAtom) {
      const ea: TimeAtom = endAtom;
      if (ea.fixed !== null && sa.fixed === null) {
        startMin = resolveStart(sa, ea, ea.fixed, hint);
        endMin = ea.fixed <= startMin ? ea.fixed + 1440 : ea.fixed;
      } else {
        startMin = guess(sa, hint);
        endMin = resolveEnd(startMin, ea, sa);
        if (endMin <= startMin) endMin += 1440;
      }
    } else {
      startMin = guess(sa, hint);
    }
  }
  const timed = !allDay && (startMin !== null || podMinutes !== null);
  if (startMin === null && podMinutes !== null) {
    startMin = podMinutes;
    // "Drinks tonight" typed at 9 pm: the next whole hour instead of a time already gone.
    if ((day ?? today) === today && wall(today, startMin).getTime() <= now.getTime()) startMin = now.getHours() * 60 + 60;
  }

  if (repeat === "weekly" || repeat === "biweekly") {
    if (repeatWeekday !== null && !day) {
      let first = addDays(today, (repeatWeekday - now.getDay() + 7) % 7);
      if (first === today && timed && startMin !== null && wall(first, startMin).getTime() <= now.getTime()) first = addDays(first, 7);
      day = first;
    }
  }

  let start: Date;
  let end: Date;
  if (!timed && (day || allDay || durationDays)) {
    const first: string = day ?? today;
    const last: string = endDay ?? (durationDays ? addDays(first, durationDays - 1) : first);
    start = wall(first, 0);
    end = wall(addDays(last, 1), 0);
    allDay = true;
  } else if (!timed) {
    // Nothing about when: the next whole hour.
    start = new Date(now);
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() + 1);
    end = new Date(start.getTime() + (durationMin ?? defaultMinutes) * 60_000);
    allDay = false;
  } else {
    let first: string = day ?? today;
    if (!day && wall(first, startMin!).getTime() <= now.getTime()) first = addDays(first, 1);
    start = wall(first, startMin!);
    if (endMin !== null) end = wall(endDay ?? first, endMin);
    else if (endDay) end = new Date(wall(endDay, startMin!).getTime() + (durationMin ?? defaultMinutes) * 60_000);
    else end = new Date(start.getTime() + (durationMin ?? (durationDays ? durationDays * 1440 : defaultMinutes)) * 60_000);
    if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + (durationMin ?? defaultMinutes) * 60_000);
    allDay = false;
  }

  const understood: string[] = [fmtDate(ymd(start)), fmtRange({ all_day: allDay, start, end })];
  if (repeat !== "none") understood.push(REPEAT_CHIP[repeat]);
  if (location) understood.push(`at ${location}`);
  if (names.length) understood.push(`with ${names.join(", ")}`);
  else if (everyone) understood.push("with everyone");

  return { title, all_day: allDay, start, end, location, attendees, repeat, understood };
}

/** Local time on a day; minutes may run past midnight (1440 = next day 00:00). */
function wall(day: string, minutes: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 0, minutes);
}
