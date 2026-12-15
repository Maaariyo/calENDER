"use client";

import { Check, ListTodo, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { GroupSwitcher } from "@/components/GroupSwitcher";
import { Button, buttonClass, EmptyState, PageHeader } from "@/components/ui";
import { useData } from "@/lib/store";
import { ListSheet } from "./ListSheet";
import { groupsInScope, kindLabel } from "./shared";

/** /lists/: one card per list in the groups in scope. */
export function ListsIndex() {
  const { data, scope } = useData();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const groups = groupsInScope(data, scope);

  const { lists, openCount, total } = useMemo(() => {
    const order = new Map(groupsInScope(data, scope).map((g, i) => [g.id, i]));
    const lists = data.lists
      .filter((l) => order.has(l.group_id))
      .sort((a, b) => order.get(a.group_id)! - order.get(b.group_id)! || a.sort - b.sort || a.name.localeCompare(b.name));
    const openCount = new Map<string, number>();
    const total = new Map<string, number>();
    for (const i of data.items) {
      total.set(i.list_id, (total.get(i.list_id) ?? 0) + 1);
      if (!i.done) openCount.set(i.list_id, (openCount.get(i.list_id) ?? 0) + 1);
    }
    return { lists, openCount, total };
  }, [data, scope]);

  if (data.groups.length === 0) {
    return (
      <>
        <PageHeader title="Lists" />
        <EmptyState
          icon={<Users />}
          title="No groups yet"
          body="Lists belong to a group. Create a group or join one with a link first."
          action={
            <Link href="/groups/" className={buttonClass("primary")}>
              Go to Groups
            </Link>
          }
        />
      </>
    );
  }

  const groupOf = (id: string) => groups.find((g) => g.id === id);
  const scopeGroup = scope !== "all" ? groupOf(scope) : undefined;

  return (
    <>
      <PageHeader
        title="Lists"
        subtitle={scopeGroup ? `${scopeGroup.emoji ? `${scopeGroup.emoji} ` : ""}${scopeGroup.name}` : "To-dos and groceries for your groups"}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden />
            New list
          </Button>
        }
      />
      <GroupSwitcher className="mb-4" />

      {lists.length === 0 ? (
        <EmptyState
          icon={<ListTodo />}
          title="No lists yet"
          body="Make a to-do list, a grocery list or anything else the group keeps track of together."
          action={<Button onClick={() => setCreating(true)}>New list</Button>}
        />
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {lists.map((l) => {
            const g = groupOf(l.group_id);
            const open = openCount.get(l.id) ?? 0;
            const count = total.get(l.id) ?? 0;
            return (
              <li key={l.id}>
                <Link
                  href={`/lists/?id=${encodeURIComponent(l.id)}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card p-3 transition-colors hover:border-muted/60 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-raised text-2xl">
                    {l.emoji || "📝"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{l.name}</span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                      <span>{kindLabel(l.kind)}</span>
                      {g && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="truncate">
                            {g.emoji ? `${g.emoji} ` : ""}
                            {g.name}
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-sm font-bold">
                    {open > 0 ? (
                      <span>{open} open</span>
                    ) : count > 0 ? (
                      <span className="inline-flex items-center gap-1 text-ok">
                        <Check size={14} aria-hidden />
                        All done
                      </span>
                    ) : (
                      <span className="text-muted">Empty</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {creating && <ListSheet onClose={() => setCreating(false)} onCreated={(id) => router.push(`/lists/?id=${encodeURIComponent(id)}`)} />}
    </>
  );
}
