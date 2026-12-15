import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarScreen } from "@/components/calendar/CalendarScreen";

export const metadata: Metadata = { title: "Calendar · Groupy" };

export default function CalendarPage() {
  return (
    <Suspense fallback={<CalendarFallback />}>
      <CalendarScreen />
    </Suspense>
  );
}

/** Shown in the prerendered HTML until the browser reads the URL (?date=…&view=…). */
function CalendarFallback() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 md:px-8 md:pt-8" aria-busy="true">
      <p className="text-xs font-bold tracking-wider text-muted uppercase">Calendar</p>
      <div className="mt-1 h-8 w-48 animate-pulse rounded-lg bg-raised" />
      <div className="mt-4 h-[60dvh] animate-pulse rounded-2xl border border-line bg-card" />
    </div>
  );
}
