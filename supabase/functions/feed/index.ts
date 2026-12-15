// Supabase Edge Function "feed" (Deno): one account's private calendar feed (iCalendar).
// Deploy with: npx supabase functions deploy feed --no-verify-jwt
//   GET (or HEAD) ?token=<feed token>
// Calendar apps (Google, Apple, Outlook) cannot sign in, so the unguessable token (calendar_feeds, made by
// calendar_feed_token()) is the key; Settings can replace it. Contents (items.ts): group events the account takes
// part in, its "Just me" events, and its groups' milestones as yearly all-day events, with reminders as alarms.
import { createClient } from "jsr:@supabase/supabase-js@2.119.0"; // exact version: this code holds the service key
import { buildIcs } from "../_shared/ics.ts";
import { feedItems, type FeedEvent, type FeedGroup, type FeedMember, type FeedMilestone } from "./items.ts";

const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  secretKeys ? JSON.parse(secretKeys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const notFound = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
const EVENT_COLUMNS = "id, group_id, created_by, title, notes, location, all_day, start_at, end_at, repeat, repeat_until, skip_dates, attendees, reminders, updated_at";

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return notFound();

  try {
    const { data: feed, error: feedError } = await sb.from("calendar_feeds").select("user_id").eq("token", token).maybeSingle();
    if (feedError) throw feedError;
    if (!feed) return notFound();
    const userId = (feed as { user_id: string }).user_id;

    // Service-role reads bypass Row Level Security, so every query is pinned to this account and its groups.
    const mine = await rows<FeedMember>("group_members", "id, group_id", (q) => q.eq("user_id", userId));
    const groupIds = [...new Set(mine.map((m) => m.group_id))];
    const [groups, groupEvents, ownEvents, milestones] = await Promise.all([
      groupIds.length ? rows<FeedGroup>("groups", "id, name, emoji", (q) => q.in("id", groupIds)) : [],
      groupIds.length ? rows<FeedEvent>("events", EVENT_COLUMNS, (q) => q.in("group_id", groupIds)) : [],
      rows<FeedEvent>("events", EVENT_COLUMNS, (q) => q.is("group_id", null).eq("created_by", userId)),
      groupIds.length
        ? rows<FeedMilestone>("milestones", "id, group_id, title, date, remind_days, updated_at", (q) => q.in("group_id", groupIds))
        : [],
    ]);

    const ics = buildIcs("Groupy", feedItems(userId, mine, groups, [...groupEvents, ...ownEvents], milestones));
    return new Response(req.method === "HEAD" ? null : ics, {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'inline; filename="groupy.ics"',
        "cache-control": "private, max-age=900",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    console.error(e);
    return new Response("Could not build the calendar. Try again later.", { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
});

// deno-lint-ignore no-explicit-any
type Query = any;

/** Every matching row, in pages: the API returns at most 1000 rows per request and says nothing about the rest. */
async function rows<T>(table: string, columns: string, where: (q: Query) => Query): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await where(sb.from(table).select(columns)).order("id").range(from, from + 999);
    if (error) throw error;
    const page = (data ?? []) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
