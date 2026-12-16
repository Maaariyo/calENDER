"use client";

import { LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GroupyWordmark } from "@/components/shell/Logo";
import { AccountSection, DataSection, FeedSection } from "@/components/shell/settings/Account";
import { CalendarsSection } from "@/components/shell/settings/Calendars";
import { NotificationsSection } from "@/components/shell/settings/Notifications";
import { Button, Card, Chip, Field, Input, PageHeader, SectionLabel, Toggle } from "@/components/ui";
import { minutesLabel, REMINDER_CHOICES } from "@/lib/dates";
import { platform } from "@/lib/native";
import { useData } from "@/lib/store";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/types";

/** Shown in About. Release builds pass the tag's version (release.yml); local builds fall back to package.json's. */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "0.1.0";
const MAX_REMINDERS = 5;
const EMOJI_PICKS = ["😀", "😎", "🌸", "🌙", "🔥", "🎧", "⚽", "🍕", "🐶", "🌈", "✨", "🎮"];

interface ProfileForm {
  display_name: string;
  emoji: string;
  settings: Settings;
}

const same = (a: ProfileForm, b: ProfileForm) => JSON.stringify(a) === JSON.stringify(b);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-20">
      <SectionLabel>
        <span id={id}>{title}</span>
      </SectionLabel>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const { data, repo, run, auth } = useData();
  const profile = data.me.profile;
  const saved = useMemo<ProfileForm>(
    () => ({ display_name: profile.display_name, emoji: profile.emoji, settings: { ...DEFAULT_SETTINGS, ...profile.settings } }),
    [profile.display_name, profile.emoji, profile.settings],
  );
  const [form, setForm] = useState<ProfileForm>(saved);
  const [saving, setSaving] = useState(false);
  const [where, setWhere] = useState<"web" | "android" | "ios">("web");
  useEffect(() => setWhere(platform()), []);

  // When the saved profile changes (another device, a reset) and nothing here is being edited, follow it;
  // otherwise "Save changes" would quietly put the old values back.
  const base = useRef(saved);
  useEffect(() => {
    setForm((f) => (same(f, base.current) ? saved : f));
    base.current = saved;
  }, [saved]);

  const dirty = !same(form, saved);
  const s = form.settings;
  const set = (patch: Partial<Settings>) => setForm((f) => ({ ...f, settings: { ...f.settings, ...patch } }));

  const problems: string[] = [];
  if (!form.display_name.trim()) problems.push("Add your name.");
  if (!(s.day_start < s.day_end)) problems.push("The Find-a-time day must end after it starts.");

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    // Save the cleaned-up values and show them, so the form matches what was saved and the save bar clears.
    const clean: ProfileForm = {
      ...form,
      display_name: form.display_name.trim().slice(0, 40),
      emoji: form.emoji.trim().slice(0, 8),
      settings: { ...s, default_reminders: [...s.default_reminders].sort((a, b) => a - b).slice(0, MAX_REMINDERS) },
    };
    const ok = await run((r) => r.saveProfile({ display_name: clean.display_name, emoji: clean.emoji, settings: clean.settings }), "Settings saved");
    if (ok) setForm(clean);
    setSaving(false);
  };

  const toggleReminder = (m: number) => {
    const has = s.default_reminders.includes(m);
    if (!has && s.default_reminders.length >= MAX_REMINDERS) return;
    set({ default_reminders: has ? s.default_reminders.filter((x) => x !== m) : [...s.default_reminders, m].sort((a, b) => a - b) });
  };

  const hosted = repo.mode === "supabase";
  const email = auth?.kind === "signed-in" ? auth.email : null;

  return (
    <>
      <PageHeader title="Settings" subtitle={hosted ? (email ?? "Your account") : "Demo mode · data stays on this device"} />
      <div className="mx-auto max-w-2xl space-y-7">
        <Section id="s-profile" title="Profile">
          <Card className="space-y-4 p-4">
            <Field label="Your name" hint="New groups use it for you. Each group can have its own name for you (on the group's page).">
              <Input maxLength={40} required autoComplete="name" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
            </Field>
            <div>
              <Field label="Emoji" hint="Shows on your avatar button. Optional.">
                <Input maxLength={8} value={form.emoji} placeholder="None" className="w-28" onChange={(e) => setForm({ ...form, emoji: e.target.value })} />
              </Field>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Quick emoji picks">
                <Chip active={form.emoji === ""} onClick={() => setForm({ ...form, emoji: "" })}>
                  None
                </Chip>
                {EMOJI_PICKS.map((e) => (
                  <Chip key={e} active={form.emoji === e} aria-label={`Use ${e}`} onClick={() => setForm({ ...form, emoji: e })} className="px-2.5 text-base">
                    {e}
                  </Chip>
                ))}
              </div>
            </div>
          </Card>
        </Section>

        <Section id="s-prefs" title="Preferences">
          <Card className="space-y-5 p-4">
            <div>
              <div className="mb-1.5 text-sm font-bold" id="week-label">
                Weeks start on
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="week-label">
                <Chip active={s.week_starts === 1} onClick={() => set({ week_starts: 1 })}>
                  Monday
                </Chip>
                <Chip active={s.week_starts === 0} onClick={() => set({ week_starts: 0 })}>
                  Sunday
                </Chip>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-sm font-bold" id="time-label">
                Time format
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="time-label">
                <Chip active={s.time_format === "12h"} onClick={() => set({ time_format: "12h" })}>
                  12-hour (7:30 pm)
                </Chip>
                <Chip active={s.time_format === "24h"} onClick={() => set({ time_format: "24h" })}>
                  24-hour (19:30)
                </Chip>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-sm font-bold" id="rem-label">
                Reminders for new events
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="rem-label">
                {REMINDER_CHOICES.map((m) => {
                  const on = s.default_reminders.includes(m);
                  return (
                    <Chip key={m} active={on} disabled={!on && s.default_reminders.length >= MAX_REMINDERS} onClick={() => toggleReminder(m)} className="disabled:opacity-40">
                      {minutesLabel(m)}
                    </Chip>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-muted">
                {s.default_reminders.length === 0 ? "No reminders by default." : `Up to ${MAX_REMINDERS}. You can change them on each event.`}
              </p>
            </div>
            <div>
              <div className="mb-1.5 text-sm font-bold">Find a time searches between</div>
              <div className="grid max-w-sm grid-cols-2 gap-3">
                <Field label="From">
                  <Input type="time" required value={s.day_start} onChange={(e) => e.target.value && set({ day_start: e.target.value.slice(0, 5) })} />
                </Field>
                <Field label="To">
                  <Input type="time" required value={s.day_end} onChange={(e) => e.target.value && set({ day_end: e.target.value.slice(0, 5) })} />
                </Field>
              </div>
              <p className="mt-1.5 text-xs text-muted">Each day, Find a time only suggests slots inside this window.</p>
            </div>
            <Toggle
              label="Weekly digest"
              hint="Sunday at 7 pm: what's coming up next week across your groups."
              checked={s.weekly_digest}
              onChange={(v) => set({ weekly_digest: v })}
            />
          </Card>
        </Section>

        <Section id="s-notify" title="Notifications">
          <NotificationsSection />
        </Section>

        <Section id="s-calendars" title="Connected calendars">
          <CalendarsSection />
        </Section>

        {hosted && (
          <Section id="s-feed" title="Calendar feed">
            <FeedSection />
          </Section>
        )}

        <Section id="s-data" title="Your data">
          <DataSection />
        </Section>

        {hosted && (
          <Section id="s-account" title="Account">
            <AccountSection />
          </Section>
        )}

        <Section id="s-about" title="About">
          <Card className="space-y-3 p-4 text-sm">
            <GroupyWordmark size={28} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-muted">Version</dt>
              <dd className="font-semibold">{APP_VERSION}</dd>
              <dt className="text-muted">Mode</dt>
              <dd className="font-semibold">{hosted ? "Connected (synced with your account)" : "Demo (sample data on this device)"}</dd>
              <dt className="text-muted">Running as</dt>
              <dd className="font-semibold">{where === "android" ? "Android app" : where === "ios" ? "iPhone app" : "Website"}</dd>
            </dl>
            <p className="flex items-start gap-2 text-muted">
              <ShieldCheck size={18} aria-hidden className="mt-px shrink-0 text-ok" />
              <span>
                No ads and no trackers.{" "}
                {hosted
                  ? "Your data is stored in this Groupy's database and locked down so only you, and the people in each of your groups, can see it. Your connected calendars show to a group only as your share mode there allows."
                  : "In demo mode everything stays on this device; nothing is sent anywhere."}
              </span>
            </p>
          </Card>
        </Section>

        {/* Room for the save bar so it never covers the last section. */}
        {dirty && <div className="h-20" aria-hidden />}
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[850] border-t border-line bg-card/95 px-4 py-3 backdrop-blur md:bottom-0 md:left-60">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center gap-2">
            {problems.length > 0 && (
              <p role="alert" className="w-full text-sm font-semibold text-danger">
                {problems.join(" ")}
              </p>
            )}
            <Button variant="secondary" onClick={() => setForm(saved)}>
              Discard
            </Button>
            <Button className="flex-1" disabled={saving || problems.length > 0} onClick={() => void save()}>
              {saving && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
              Save changes
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
