"use client";

/**
 * Natural-language quick add bar. Props: groupId = the group new events go to (null = "Just me"; undefined = the
 * current scope, or "Just me" when scope is "all"). TODO: shell agent.
 */
export function QuickAdd({ groupId, autoFocus }: { groupId?: string | null; autoFocus?: boolean }) {
  void groupId; void autoFocus;
  return null;
}
