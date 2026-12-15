"use client";

import { Bell, BellOff, BellRing, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { disableLocalNotifications, enableLocalNotifications, isNative, localNotificationsOn, scheduleLocalNotifications, sendTestLocalNotification } from "@/lib/native";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push";
import { planNotifications } from "@/lib/reminders";
import { useData } from "@/lib/store";

const PUSH_TEXT: Record<PushState | "loading", string> = {
  loading: "Checking this browser…",
  unconfigured: "Push reminders aren't set up on this server yet. Whoever runs this Groupy site needs to add the VAPID keys (see docs/SUPABASE.md).",
  unsupported: "This browser can't receive reminders. On iPhone, add Groupy to your Home Screen first (Share > Add to Home Screen), then open it from there.",
  blocked: "Notifications are blocked for this site. Allow them in your browser's site settings, then come back here.",
  off: "Off on this device. Turn on to get reminders for events, birthdays, list items due and the weekly digest.",
  on: "On for this device. Reminders arrive even when Groupy is closed.",
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Status({ on, title, text }: { on: boolean | null; title: string; text: string }) {
  const Icon = on === null ? Bell : on ? BellRing : BellOff;
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-raised ${on ? "text-ok" : "text-muted"}`} aria-hidden>
        <Icon size={18} />
      </span>
      <div className="min-w-0 text-sm">
        <div className="font-bold">
          {title}
          {on !== null && <span className={on ? "text-ok" : "text-muted"}> · {on ? "On" : "Off"}</span>}
        </div>
        <p className="text-muted">{text}</p>
      </div>
    </div>
  );
}

/** Android / iOS app: reminders are scheduled on the phone itself (also in demo mode). */
function PhoneNotifications() {
  const { data, toast } = useData();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void localNotificationsOn().then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    try {
      if (await enableLocalNotifications()) {
        await scheduleLocalNotifications(planNotifications(data, new Date()));
        setOn(true);
        toast("Phone notifications on");
      } else {
        setOn(false);
        toast("Notifications are off for Groupy in your phone's settings. Turn them on there, then try again.", "error");
      }
    } catch (e) {
      toast(`Couldn't turn on notifications: ${message(e)}`, "error");
    }
    setBusy(false);
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await disableLocalNotifications();
      setOn(false);
      toast("Phone notifications off");
    } catch (e) {
      toast(`Couldn't turn off notifications: ${message(e)}`, "error");
    }
    setBusy(false);
  };
  const test = async () => {
    try {
      if (await sendTestLocalNotification()) toast("Test coming in about 5 seconds");
      else toast("Notifications are off for Groupy in your phone's settings.", "error");
    } catch (e) {
      toast(`Couldn't send a test: ${message(e)}`, "error");
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <Status
        on={on}
        title="Phone notifications"
        text={
          on
            ? "Groupy schedules your next reminders on this phone: events, birthdays, list items due and the weekly digest. Open the app now and then so the list stays fresh."
            : "Get reminders on this phone for events, birthdays, list items due and the weekly digest. They work offline."
        }
      />
      <div className="flex flex-wrap gap-2">
        {on ? (
          <>
            <Button variant="secondary" onClick={() => void test()}>
              Send a test
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void turnOff()}>
              {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
              Turn off
            </Button>
          </>
        ) : (
          <Button disabled={busy || on === null} onClick={() => void turnOn()}>
            {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            Turn on phone notifications
          </Button>
        )}
      </div>
    </Card>
  );
}

/** Website / installed web app, hosted mode: web push through the server. */
function WebPush() {
  const { repo, run, toast } = useData();
  const [state, setState] = useState<PushState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void pushState().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    try {
      await enablePush(repo);
      setState("on");
      toast("Reminders on for this device");
    } catch (e) {
      toast(message(e), "error");
      setState(await pushState());
    }
    setBusy(false);
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePush(repo);
      toast("Reminders off for this device");
    } catch (e) {
      toast(message(e), "error");
    }
    setState(await pushState());
    setBusy(false);
  };

  return (
    <Card className="space-y-3 p-4">
      <Status on={state === "loading" ? null : state === "on"} title="Reminders on this device" text={PUSH_TEXT[state]} />
      <div className="flex flex-wrap gap-2">
        {state === "off" && (
          <Button disabled={busy} onClick={() => void turnOn()}>
            {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
            Turn on
          </Button>
        )}
        {state === "on" && (
          <>
            <Button variant="secondary" onClick={() => void run((r) => r.sendTestReminder(), "Test sent. It should arrive within a minute.")}>
              Send a test
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void turnOff()}>
              {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
              Turn off
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

export function NotificationsSection() {
  const { repo } = useData();
  // isNative() reads window: decide after mount so the prerendered HTML and the first render agree.
  const [where, setWhere] = useState<"loading" | "native" | "web">("loading");
  useEffect(() => setWhere(isNative() ? "native" : "web"), []);
  if (where === "loading") {
    return (
      <Card className="p-4 text-sm text-muted">
        <span role="status">Checking notifications…</span>
      </Card>
    );
  }
  if (where === "native") return <PhoneNotifications />;
  if (repo.mode === "demo") {
    return (
      <Card className="p-4">
        <Status
          on={null}
          title="Reminders"
          text="In demo mode, reminders work in the Android and iPhone apps (scheduled on the phone). On the web they need the hosted version with an account, because they're sent by the server."
        />
      </Card>
    );
  }
  return <WebPush />;
}
