"use client";

import { useEffect, useState } from "react";

/**
 * The version of a row an edit sheet saves against (Repo.update's `seen`). If a save is refused because someone
 * changed the row meanwhile, call markStale(): once the store has reloaded, `seen` moves to the latest version,
 * so the next Save goes through with what the form shows (the toast has already told the user what happened).
 */
export function useSeenRow<T extends { id: string; updated_at: string }, I extends T | undefined>(initial: I, rows: T[]): { seen: I; markStale: () => void } {
  const [seen, setSeen] = useState<I>(initial);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!stale || !seen) return;
    const latest = rows.find((r) => r.id === seen.id);
    if (latest && latest.updated_at !== seen.updated_at) {
      setSeen(latest as I);
      setStale(false);
    }
  }, [rows, stale, seen]);
  return { seen, markStale: () => setStale(true) };
}
