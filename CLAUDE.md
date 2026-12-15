# Rules for AI coding sessions (Groupy)

- Read SPEC.md before changing behaviour. Build only what it specifies.
- Next.js 16 static export (`output: "export"`, `trailingSlash: true`): no API routes, no server actions, no dynamic route segments. Use query strings with `useSearchParams()` inside `<Suspense>`. Check `node_modules/next/dist/docs/` before using a Next.js API from memory.
- Every data access goes through the `Repo` interface (`lib/repo/types.ts`) and must work in demo (LocalRepo) and Supabase mode.
- Updates pass the row as last loaded (`update(table, seen, patch)`) so a stale save is refused. Never send `updated_at` from the client.
- Dark AMOLED only: theme tokens from `app/globals.css`; never hard-code light colours.
- Logic in `lib/` stays pure (no React, no network) and imports with explicit `.ts` extensions. Every test in `lib/*.test.ts` must pass.
- Schema changes go in `supabase/schema.sql` and must be safe to re-run.
- Before committing: `npm test`, `npm run lint`, `npm run build`.
- Ask before adding a dependency.
