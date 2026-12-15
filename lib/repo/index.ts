import { LocalRepo } from "./local.ts";
import { SupabaseRepo } from "./supabase.ts";
import type { Repo } from "./types.ts";

let repo: Repo | null = null;

/** Supabase when both env vars are set at build time, otherwise demo mode. */
export function getRepo(): Repo {
  if (repo) return repo;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  repo = url && key ? new SupabaseRepo(url, key) : new LocalRepo();
  return repo;
}

export { ConflictError, OfflineError, RuleError } from "./types.ts";
export type { AuthState, InviteInfo, NewGroup, NewRow, Repo } from "./types.ts";
