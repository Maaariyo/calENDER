// Demo data for LocalRepo (lib/repo/local.ts), SPEC section 4 "Demo seed".
// Built relative to a given "today" so the demo always looks alive, and deterministic: the same day in the same
// time zone always gives the same rows and the same ids (so a reset keeps links and the remembered scope working).
// Pure: no window, no storage, no clock (every time is derived from `today`).
import { addDays, addMonths, at, diffDays, dow, isYmd } from "../dates.ts";
import {
  DEFAULT_SETTINGS,
  GROUP_COLORS,
  MEMBER_COLORS,
  type CalendarSource,
  type Data,
  type ExternalEvent,
  type GEvent,
  type Goal,
  type GoalPeriod,
  type Group,
  type List,
  type ListItem,
  type ListKind,
  type Member,
  type Milestone,
  type MilestoneKind,
  type Repeat,
  type Role,
  type ShareMode,
} from "../types.ts";

/** Bump when the stored shape changes: older saved demo data is then replaced by a fresh seed. */
export const DEMO_SCHEMA = 1;
export const DEMO_USER_ID = "demo-user";
export const DEMO_EMAIL = "riya@example.com";

/** Invite tokens of the demo groups. Book Club is the one group the sample user is not in, so joining works. */
export const DEMO_TOKENS = { us: "demo-us", flat: "demo-flat", trek: "demo-trek", bookClub: "demo-book-club" } as const;

/**
 * Another person's own time in the demo: what their connected calendars and "Just me" events would hold.
 * LocalRepo.loadBusy turns these into BusyRows for each group that person shares with the sample user, applying
 * their share mode in that group (Hidden: nothing; Busy only: no title), exactly like group_busy_rows() on the server.
 * Calendar rows may repeat here (the server stores them unrolled); expandBusy unrolls both the same way.
 */
export interface DemoBusy {
  id: string;
  /** Whose time this is (never the sample user). */
  user_id: string;
  source: "calendar" | "personal";
  all_day: boolean;
  start_at: string;
  end_at: string;
  repeat: Repeat;
  repeat_until: string | null;
  skip_dates: string[];
  title: string;
}

/** Everything the demo keeps on this device (localStorage "groupy.demo.v1"). Includes groups the user is not in. */
export interface DemoState {
  schema: number;
  /** The day the data was built for. */
  seeded_on: string;
  me: Data["me"];
  groups: Group[];
  members: Member[];
  events: GEvent[];
  lists: List[];
  items: ListItem[];
  goals: Goal[];
  milestones: Milestone[];
  sources: CalendarSource[];
  external: ExternalEvent[];
  busy: DemoBusy[];
}

const [BLUE, PINK, GREEN, AMBER, VIOLET, ORANGE, CYAN, LIME] = MEMBER_COLORS;
const MON_FRI = [1, 2, 3, 4, 5];

/** The sample people. Riya is the signed-in user; everyone else exists only inside the demo. */
const U = {
  riya: DEMO_USER_ID,
  kabir: "demo-kabir",
  asha: "demo-asha",
  meera: "demo-meera",
  dev: "demo-dev",
  zoya: "demo-zoya",
  neel: "demo-neel",
  arjun: "demo-arjun",
  ira: "demo-ira",
  sam: "demo-sam",
  tara: "demo-tara",
  vikram: "demo-vikram",
  nina: "demo-nina",
} as const;

type When = Pick<GEvent, "all_day" | "start_at" | "end_at">;

/** The full demo state for a given local day ("YYYY-MM-DD"). */
export function buildDemoState(todayYmd: string): DemoState {
  if (!isYmd(todayYmd)) throw new Error(`The demo needs a day as YYYY-MM-DD, got "${String(todayYmd)}".`);
  const T = todayYmd;

  // ---- ids and creation times: counters, so the result depends on nothing but T (and the time zone) ----
  let serial = 0;
  const nextId = () => `de000000-0000-4000-8000-${(++serial).toString(16).padStart(12, "0")}`;
  const origin = at(addDays(T, -60), "09:00").getTime();
  let tick = 0;
  /** Creation times a minute apart, in the order rows are made here, all well before today. */
  const stamp = () => new Date(origin + tick++ * 60_000).toISOString();
  const row = () => {
    const t = stamp();
    return { id: nextId(), created_at: t, updated_at: t };
  };

  // ---- days ----
  const day = (n: number) => addDays(T, n);
  const onOrAfter = (d: string, weekday: number) => addDays(d, (weekday - dow(d) + 7) % 7);
  const onOrBefore = (d: string, weekday: number) => addDays(d, -((dow(d) - weekday + 7) % 7));
  /** The day itself if it is Monday to Friday, else the Monday after. */
  const workday = (d: string) => (dow(d) === 6 ? addDays(d, 2) : dow(d) === 0 ? addDays(d, 1) : d);
  /** Same month and day some years earlier; 29 Feb becomes 28 Feb in a year without it. */
  const yearsBefore = (d: string, years: number) => {
    const year = String(Number(d.slice(0, 4)) - years).padStart(4, "0");
    const c = `${year}-${d.slice(5)}`;
    return isYmd(c) ? c : `${year}-02-28`;
  };
  const iso = (d: string, hhmm: string) => at(d, hhmm).toISOString();
  const timed = (d: string, from: string, to: string, endDay = d): When => ({ all_day: false, start_at: iso(d, from), end_at: iso(endDay, to) });
  const allDay = (first: string, last = first): When => ({ all_day: true, start_at: first, end_at: last });

  /** The trek weekend: Friday to Sunday, about three weeks out. */
  const trekFri = onOrAfter(day(19), 5);

  // ---- me ----
  const me: Data["me"] = {
    user_id: U.riya,
    email: DEMO_EMAIL,
    profile: {
      user_id: U.riya,
      display_name: "Riya",
      emoji: "🌸",
      settings: { ...DEFAULT_SETTINGS, default_reminders: [...DEFAULT_SETTINGS.default_reminders] },
      updated_at: stamp(),
    },
  };

  // ---- groups and members (owner first; the owner takes the group's colour, as create_group does) ----
  const groups: Group[] = [];
  const members: Member[] = [];
  const group = (name: string, emoji: string, color: string, created_by: string, invite_token: string): Group => {
    const g: Group = { ...row(), name, emoji, color, created_by, invite_token, invite_enabled: true };
    groups.push(g);
    return g;
  };
  const member = (g: Group, user_id: string | null, display_name: string, color: string, share_mode: ShareMode, role: Role = "member"): Member => {
    const r = row();
    const m: Member = { ...r, group_id: g.id, user_id, display_name, color, role, share_mode, joined_at: r.created_at };
    members.push(m);
    return m;
  };

  const us = group("Us", "💜", GROUP_COLORS[1], U.riya, DEMO_TOKENS.us);
  member(us, U.riya, "Riya", PINK, "details", "owner");
  const kabir = member(us, U.kabir, "Kabir", BLUE, "busy");

  const flat = group("Flat 4B", "🏠", GROUP_COLORS[2], U.riya, DEMO_TOKENS.flat);
  const flatRiya = member(flat, U.riya, "Riya", GREEN, "busy", "owner");
  const asha = member(flat, U.asha, "Asha", PINK, "details");
  const meera = member(flat, U.meera, "Meera", AMBER, "none");
  const dev = member(flat, U.dev, "Dev", BLUE, "details");

  // Six people: full. The link stays on, so the invite screen shows "This group is full (6 of 6)".
  const trek = group("Trek Crew", "🏔️", GROUP_COLORS[6], U.zoya, DEMO_TOKENS.trek);
  const zoya = member(trek, U.zoya, "Zoya", CYAN, "details", "owner");
  member(trek, U.neel, "Neel", BLUE, "busy");
  const trekRiya = member(trek, U.riya, "Riya", VIOLET, "details");
  const arjun = member(trek, U.arjun, "Arjun", GREEN, "details");
  const ira = member(trek, U.ira, "Ira", ORANGE, "busy");
  const sam = member(trek, U.sam, "Sam", LIME, "details");

  // Not one of Riya's groups: /groups/?join=demo-book-club lets the demo show the whole join flow.
  const book = group("Book Club", "📚", GROUP_COLORS[5], U.tara, DEMO_TOKENS.bookClub);
  const tara = member(book, U.tara, "Tara", ORANGE, "details", "owner");
  member(book, U.vikram, "Vikram", BLUE, "busy");
  member(book, U.nina, "Nina", GREEN, "details");

  // ---- goals ----
  const goals: Goal[] = [];
  const goal = (g: Group, title: string, emoji: string, target: number, period: GoalPeriod): Goal => {
    const x: Goal = { ...row(), group_id: g.id, title, emoji, target, period, active: true };
    goals.push(x);
    return x;
  };
  const dateNight = goal(us, "Date night", "🍷", 4, "month");
  const houseDinner = goal(flat, "House dinner", "🍲", 2, "month");
  const trekGoal = goal(trek, "Trek", "🥾", 1, "month");
  const meetUp = goal(book, "Meet up", "📖", 1, "month");

  // ---- events ----
  const events: GEvent[] = [];
  const event = (g: Group | null, created_by: string, title: string, when: When, extra: Partial<GEvent> = {}): GEvent => {
    const e: GEvent = {
      ...row(),
      group_id: g ? g.id : null,
      created_by,
      title,
      notes: "",
      location: "",
      ...when,
      repeat: "none",
      repeat_until: null,
      skip_dates: [],
      attendees: [],
      kind: "event",
      goal_id: null,
      reminders: [],
      ...extra,
    };
    events.push(e);
    return e;
  };

  // Us
  event(us, U.riya, "Date night", timed(onOrBefore(day(-56), 5), "19:30", "22:30"), {
    repeat: "weekly",
    kind: "plan",
    goal_id: dateNight.id,
    location: "Somewhere new each week",
    notes: "We take turns choosing the place.",
    // Riya is on the trek that Friday.
    skip_dates: [trekFri],
    reminders: [60],
  });
  event(us, U.kabir, "Sunday lunch with Kabir's parents", timed(onOrAfter(day(3), 0), "13:00", "15:30"), {
    location: "Jayanagar",
    reminders: [120],
  });

  // Flat 4B
  event(flat, U.asha, "Rent due", allDay(`${addMonths(T, -3).slice(0, 7)}-01`), {
    repeat: "monthly",
    notes: "Send your share to Asha by the 1st. She pays the landlord.",
    reminders: [1440],
  });
  event(flat, U.meera, "Flat cleaning", timed(onOrBefore(day(-28), 6), "10:00", "11:30"), {
    repeat: "weekly",
    notes: "Kitchen, bathroom and the living room. Who does what is on the Chores list.",
    reminders: [30],
  });
  event(flat, U.dev, "House dinner: biryani night", timed(day(-9), "20:30", "22:30"), {
    kind: "plan",
    goal_id: houseDinner.id,
    location: "Our place",
  });
  event(flat, U.asha, "House dinner", timed(onOrAfter(day(2), 4), "20:30", "22:30"), {
    kind: "plan",
    goal_id: houseDinner.id,
    location: "Our place",
    notes: "Dev is cooking. Bring something sweet.",
    reminders: [60],
  });
  event(flat, U.riya, "Plumber: kitchen sink", timed(workday(day(1)), "09:00", "10:00"), {
    attendees: [dev.id],
    notes: "Dev is home that morning and will let them in.",
    reminders: [30],
  });

  // Trek Crew
  event(trek, U.zoya, "Kudremukh trek", allDay(trekFri, addDays(trekFri, 2)), {
    kind: "plan",
    goal_id: trekGoal.id,
    location: "Kudremukh, Karnataka",
    notes: "Overnight bus on Thursday night, back late on Sunday. The packing list is in Lists.",
    reminders: [2880],
  });
  event(trek, U.zoya, "Trek planning call", timed(day(5), "20:00", "21:00"), {
    location: "Video call",
    notes: "Bus tickets, food, and who brings the tents.\nJoin: https://meet.example.com/trek-crew",
    reminders: [15],
  });
  event(trek, U.arjun, "Nandi Hills sunrise ride", timed(day(-24), "04:30", "10:00"), {
    kind: "plan",
    goal_id: trekGoal.id,
    attendees: [zoya.id, trekRiya.id, arjun.id, sam.id],
    location: "Nandi Hills",
  });

  // Book Club (visible once Riya joins)
  event(book, U.tara, "Book Club meet", timed(onOrAfter(day(8), 6), "17:00", "19:00"), {
    kind: "plan",
    goal_id: meetUp.id,
    location: "Tara's place",
    notes: "This month: any novel under 300 pages. Bring a snack to share.",
    reminders: [120],
  });

  // Riya's "Just me" events: gym Mon/Wed/Fri at 7 am and a dentist visit.
  for (const weekday of [1, 3, 5]) {
    event(null, U.riya, "Gym", timed(onOrBefore(day(-21), weekday), "07:00", "08:00"), {
      repeat: "weekly",
      location: "The gym",
      reminders: [15],
    });
  }
  event(null, U.riya, "Dentist", timed(workday(day(4)), "16:30", "17:15"), {
    location: "Smile Dental Clinic, 12th Main",
    notes: "Six-monthly check-up.",
    reminders: [60, 1440],
  });

  // ---- lists and items ----
  const lists: List[] = [];
  const items: ListItem[] = [];
  const list = (g: Group, name: string, emoji: string, kind: ListKind, sort: number): List => {
    const l: List = { ...row(), group_id: g.id, name, emoji, kind, sort };
    lists.push(l);
    return l;
  };
  const item = (l: List, created_by: string, text: string, extra: Partial<ListItem> = {}): ListItem => {
    const it: ListItem = {
      ...row(),
      list_id: l.id,
      group_id: l.group_id,
      text,
      qty: "",
      done: false,
      done_by: null,
      done_at: null,
      assignee: null,
      due_date: null,
      sort: items.filter((x) => x.list_id === l.id).length,
      created_by,
      ...extra,
    };
    items.push(it);
    return it;
  };
  const doneBy = (m: Member, d: string, hhmm: string): Partial<ListItem> => ({ done: true, done_by: m.id, done_at: iso(d, hhmm) });

  const usGroceries = list(us, "Groceries", "🛒", "grocery", 0);
  item(usGroceries, U.riya, "Milk", { qty: "1 L", assignee: kabir.id });
  item(usGroceries, U.riya, "Eggs", { qty: "12" });
  item(usGroceries, U.kabir, "Coffee beans", { qty: "250 g" });
  item(usGroceries, U.kabir, "Spinach", { qty: "1 bunch" });
  item(usGroceries, U.riya, "Tomatoes", { qty: "1 kg", ...doneBy(kabir, day(-1), "18:20") });

  const chores = list(flat, "Chores", "🧹", "todo", 0);
  item(chores, U.asha, "Take out the recycling", { assignee: dev.id, due_date: day(-2) });
  item(chores, U.asha, "Clean the fridge", { assignee: flatRiya.id, due_date: day(2) });
  item(chores, U.meera, "Pay the electricity bill", { assignee: asha.id, due_date: day(5) });
  item(chores, U.riya, "Call the landlord about the water heater", { assignee: flatRiya.id, due_date: day(6) });
  item(chores, U.dev, "Buy a new mop", { assignee: meera.id });
  item(chores, U.dev, "Fix the wobbly chair");
  item(chores, U.asha, "Descale the kettle", { assignee: meera.id, ...doneBy(meera, day(-3), "11:05") });

  const flatGroceries = list(flat, "Groceries", "🧺", "grocery", 1);
  item(flatGroceries, U.asha, "Rice", { qty: "5 kg" });
  item(flatGroceries, U.asha, "Toor dal", { qty: "2 kg" });
  item(flatGroceries, U.dev, "Onions", { qty: "2 kg", assignee: asha.id });
  item(flatGroceries, U.meera, "Dish soap");
  item(flatGroceries, U.riya, "Bread", { qty: "1 loaf", ...doneBy(flatRiya, day(-1), "09:40") });

  const packing = list(trek, "Packing", "🎒", "other", 0);
  item(packing, U.zoya, "Head torch");
  item(packing, U.zoya, "Rain jacket");
  item(packing, U.arjun, "Two litres of water each");
  item(packing, U.zoya, "First-aid kit", { assignee: ira.id });
  item(packing, U.sam, "Trail snacks", { assignee: sam.id });
  item(packing, U.zoya, "Book the cab to the bus stand", { assignee: trekRiya.id, due_date: addDays(trekFri, -1) });
  item(packing, U.zoya, "Book bus tickets", { assignee: zoya.id, ...doneBy(zoya, day(-4), "21:15") });

  const reading = list(book, "Reading list", "📖", "todo", 0);
  item(reading, U.tara, "Vote on next month's book", { assignee: tara.id, due_date: onOrAfter(day(8), 6) });
  item(reading, U.nina, "Share notes from the last meet");

  // ---- milestones ----
  const milestones: Milestone[] = [];
  const milestone = (g: Group, kind: MilestoneKind, title: string, date: string, year_known: boolean, remind_days: number[], who: Member | null = null) => {
    milestones.push({
      ...row(),
      group_id: g.id,
      member_id: who ? who.id : null,
      title,
      kind,
      // Year not known: stored as 2000 (a leap year, so 29 February is kept), as the server does.
      date: year_known ? date : `2000-${date.slice(5)}`,
      year_known,
      remind_days,
    });
  };
  milestone(flat, "birthday", "Asha's birthday", yearsBefore(day(10), 27), true, [1, 7], asha);
  milestone(us, "anniversary", "Our anniversary", yearsBefore(day(40), 3), true, [1, 7]);
  milestone(us, "birthday", "Kabir's birthday", day(52), false, [1], kabir);
  milestone(trek, "other", "Group founded", yearsBefore(day(75), 2), true, [0]);
  milestone(book, "other", "Book Club founded", yearsBefore(day(100), 4), true, [0]);

  // ---- Riya's imported "Work" calendar: weekday meetings for -30..+180 days, as an .ics import stores them ----
  const work: CalendarSource = {
    ...row(),
    user_id: U.riya,
    name: "Work",
    kind: "file",
    url: null,
    color: CYAN,
    enabled: true,
    last_synced_at: stamp(),
    last_error: null,
  };
  const external: ExternalEvent[] = [];
  const meeting = (uid: string, title: string, when: When) => external.push({ ...row(), user_id: U.riya, source_id: work.id, uid, title, ...when });
  for (let i = -30; i <= 180; i++) {
    const d = day(i);
    // Fortnightly meetings follow a fixed Monday (3 Jan 2000), so the pattern does not shift with the seed day.
    const odd = (((Math.floor(diffDays("2000-01-03", d) / 7) % 2) + 2) % 2) === 1;
    switch (dow(d)) {
      case 1:
        meeting("team-sync@work.example.com", "Team sync", timed(d, "11:00", "12:00"));
        break;
      case 2:
        if (!odd) meeting("client-check-in@work.example.com", "Client check-in", timed(d, "16:00", "16:45"));
        break;
      case 3:
        meeting("design-review@work.example.com", "Design review", timed(d, "15:00", "16:00"));
        break;
      case 4:
        meeting("one-on-one@work.example.com", "1:1 with Priya", timed(d, "12:30", "13:00"));
        break;
      case 5:
        if (odd) meeting("sprint-demo@work.example.com", "Sprint demo", timed(d, "16:00", "17:00"));
        break;
    }
  }
  meeting("quarterly-planning@work.example.com", "Quarterly planning", allDay(workday(day(8))));

  // ---- the other people's own time (their calendars and "Just me" events) for Find a time ----
  const busy: DemoBusy[] = [];
  const busyFrom = day(-56);
  const weekly = (user_id: string, source: DemoBusy["source"], weekdays: number[], from: string, to: string, title: string, overnight = false) => {
    for (const weekday of weekdays) {
      const d = onOrBefore(busyFrom, weekday);
      busy.push({
        id: nextId(),
        user_id,
        source,
        all_day: false,
        start_at: iso(d, from),
        end_at: iso(overnight ? addDays(d, 1) : d, to),
        repeat: "weekly",
        repeat_until: null,
        skip_dates: [],
        title,
      });
    }
  };
  const once = (user_id: string, source: DemoBusy["source"], when: When, title: string) =>
    busy.push({ id: nextId(), user_id, source, ...when, repeat: "none", repeat_until: null, skip_dates: [], title });

  // Kabir (Us, busy only): office hours and Tuesday football.
  weekly(U.kabir, "calendar", MON_FRI, "10:00", "18:00", "Office");
  weekly(U.kabir, "personal", [2], "19:00", "20:30", "Football");
  // Asha (Flat 4B, details): classes and yoga.
  weekly(U.asha, "calendar", [1, 3], "09:00", "12:30", "Class: Marketing");
  weekly(U.asha, "calendar", [2, 4], "14:00", "16:30", "Class: Statistics");
  weekly(U.asha, "personal", [5], "18:00", "19:00", "Yoga");
  // Meera (Flat 4B, hidden): has a full week, none of which the group sees.
  weekly(U.meera, "calendar", MON_FRI, "09:30", "18:30", "Work");
  // Dev (Flat 4B, details): hospital shifts, including a Thursday night shift.
  weekly(U.dev, "calendar", [1, 2, 3], "14:00", "22:00", "Hospital shift");
  weekly(U.dev, "calendar", [4], "22:00", "06:00", "Night shift", true);
  weekly(U.dev, "calendar", [6], "08:00", "16:00", "Hospital shift");
  // Zoya (Trek Crew, details) and Neel (Trek Crew, busy only).
  weekly(U.zoya, "calendar", MON_FRI, "09:00", "17:00", "Work");
  weekly(U.zoya, "personal", [4], "19:00", "21:00", "Climbing");
  weekly(U.neel, "calendar", MON_FRI, "11:00", "20:00", "Work");
  weekly(U.neel, "personal", [6], "07:00", "08:30", "Swimming");
  // Arjun (details): lab days and a two-day conference.
  weekly(U.arjun, "calendar", [2, 4], "10:00", "15:00", "Lab");
  once(U.arjun, "personal", allDay(day(10), day(11)), "Conference in Chennai");
  // Ira (busy only) and Sam (details).
  weekly(U.ira, "calendar", MON_FRI, "10:00", "19:00", "Work");
  weekly(U.sam, "calendar", [0, 6], "08:00", "14:00", "Café shift");
  weekly(U.sam, "personal", [3], "18:30", "19:30", "Guitar lesson");
  // Book Club people (seen only after joining).
  weekly(U.tara, "calendar", [2, 3, 4, 5, 6], "10:00", "17:00", "Library");
  weekly(U.vikram, "calendar", MON_FRI, "09:00", "18:00", "Work");
  weekly(U.nina, "personal", [1, 3], "18:00", "20:00", "Evening class");

  return {
    schema: DEMO_SCHEMA,
    seeded_on: T,
    me,
    groups,
    members,
    events,
    lists,
    items,
    goals,
    milestones,
    sources: [work],
    external,
    busy,
  };
}
