"use client";

import { Cake, CalendarSearch, Target, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, type KeyboardEvent } from "react";
import { GroupSwitcher } from "@/components/GroupSwitcher";
import { FindTab } from "@/components/together/FindTab";
import { GoalsTab } from "@/components/together/GoalsTab";
import { MilestonesTab } from "@/components/together/MilestonesTab";
import { buttonClass, cx, EmptyState, PageHeader } from "@/components/ui";
import { useStore } from "@/lib/store";

const TABS = [
  { id: "goals", label: "Goals", Icon: Target },
  { id: "milestones", label: "Milestones", Icon: Cake },
  { id: "find", label: "Find a time", Icon: CalendarSearch },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** /together/?tab=goals|milestones|find (default goals). */
export default function TogetherPage() {
  return (
    <Suspense fallback={null}>
      <TogetherRoute />
    </Suspense>
  );
}

function TogetherRoute() {
  const params = useSearchParams();
  const router = useRouter();
  const { data } = useStore();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const raw = params.get("tab");
  const tab: TabId = TABS.find((t) => t.id === raw)?.id ?? "goals";

  const go = (id: TabId) => router.replace(`/together/?tab=${id}`, { scroll: false });
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const index = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : step ? (i + step + TABS.length) % TABS.length : -1;
    if (index < 0) return;
    e.preventDefault();
    go(TABS[index].id);
    tabs.current[index]?.focus();
  };

  if (!data) return null;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-4 md:px-8 md:py-6">
      <PageHeader title="Together" subtitle="Goals, milestones and finding a time" />
      {data.groups.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="No groups yet"
          body="Goals, milestones and Find a time belong to a group. Create a group or join one with a link first."
          action={
            <Link href="/groups/" className={buttonClass("primary")}>
              Go to Groups
            </Link>
          }
        />
      ) : (
        <>
          <GroupSwitcher className="mb-3" />
          <div role="tablist" aria-label="Together" className="mb-4 grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1">
            {TABS.map((t, i) => {
              const active = t.id === tab;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`together-tab-${t.id}`}
                  aria-selected={active}
                  aria-controls={`together-panel-${t.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => go(t.id)}
                  onKeyDown={(e) => onKey(e, i)}
                  className={cx(
                    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                    active ? "bg-accent text-on-accent" : "text-muted hover:bg-white/5 hover:text-ink",
                  )}
                >
                  <t.Icon size={16} aria-hidden className="hidden shrink-0 min-[400px]:block" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
          <div role="tabpanel" id={`together-panel-${tab}`} aria-labelledby={`together-tab-${tab}`}>
            {tab === "goals" ? <GoalsTab /> : tab === "milestones" ? <MilestonesTab /> : <FindTab />}
          </div>
        </>
      )}
    </div>
  );
}
