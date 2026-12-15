#!/usr/bin/env bash
# Checks supabase/schema.sql on a throwaway local PostgreSQL (15 or newer), without touching any real project:
#   1. starts a temporary server (own data folder and port, removed afterwards),
#   2. loads a minimal stand-in for Supabase (supabase_stub.sql: auth.users, auth.uid(), API roles, realtime),
#   3. runs schema.sql twice (it must be safe to re-run),
#   4. runs tests.sql, which acts as several accounts and checks the security rules,
#   5. checks cron.sql against stand-ins for pg_cron, pg_net and Vault (cron_stub.sql, cron_tests.sql): it must
#      refuse to run with its placeholders, be safe to re-run, and its jobs must post to the right functions,
#   6. when a PostgREST binary is given (POSTGREST=/path/to/postgrest, v12 like Supabase), runs the app's own
#      lib/repo/supabase.ts against it end to end (repo.e2e.ts; only Supabase Auth and ics-sync are imitated).
# Needs the PostgreSQL server binaries (Ubuntu/Debian: sudo apt-get install -y postgresql).
# Usage: bash supabase/test/run.sh
# Optional: PGBIN=/usr/lib/postgresql/16/bin  PGTEST_PORT=54329  POSTGREST=/path/to/postgrest
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)}"
if [ -z "$PGBIN" ] || [ ! -x "$PGBIN/initdb" ]; then
  PGBIN="$(dirname "$(command -v initdb 2>/dev/null || echo /nonexistent/initdb)")"
fi
if [ ! -x "$PGBIN/initdb" ]; then
  echo "PostgreSQL server binaries not found. Install them (sudo apt-get install -y postgresql) or set PGBIN." >&2
  exit 1
fi
PORT="${PGTEST_PORT:-54329}"

# initdb refuses to run as root: when root, the server runs as the "postgres" system user in a folder it can reach.
if [ "$(id -u)" = 0 ]; then
  WORK="$(mktemp -d /tmp/groupy-pgtest.XXXXXX)"
  chown postgres "$WORK"
  AS_DB=(runuser -u postgres --)
else
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/groupy-pgtest.XXXXXX")"
  AS_DB=()
fi
REST_PID=""
cleanup() {
  if [ -n "$REST_PID" ]; then kill "$REST_PID" >/dev/null 2>&1 || true; fi
  "${AS_DB[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "PostgreSQL: $("$PGBIN/postgres" --version)"
"${AS_DB[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
"${AS_DB[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -l "$WORK/server.log" -w \
  -o "-p $PORT -k $WORK -c listen_addresses='' -c fsync=off -c wal_level=logical" start >/dev/null

export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "$WORK" -p "$PORT" -U postgres)
"${PSQL[@]}" -d postgres -c "create database groupy_test" >/dev/null
"${PSQL[@]}" -d groupy_test -f "$HERE/supabase_stub.sql" >/dev/null
"${PSQL[@]}" -d groupy_test -f "$ROOT/supabase/schema.sql" >/dev/null
echo "schema.sql: first run OK"
"${PSQL[@]}" -d groupy_test -f "$ROOT/supabase/schema.sql" >/dev/null
echo "schema.sql: second run OK (safe to re-run)"
"${PSQL[@]}" -d groupy_test -f "$HERE/tests.sql"

# cron.sql: the stand-ins replace the two extensions, so their "create extension" lines are left out here.
sed -e '/create extension if not exists pg_\(cron\|net\);/d' "$ROOT/supabase/cron.sql" > "$WORK/cron_placeholders.sql"
sed -e 's/YOUR-PROJECT-REF/abcdefghijklmnop/' -e 's/YOUR-CRON-SECRET/test-cron-secret-0123456789abcdef/' \
  "$WORK/cron_placeholders.sql" > "$WORK/cron_filled.sql"
"${PSQL[@]}" -d groupy_test -f "$HERE/cron_stub.sql" >/dev/null
if "${PSQL[@]}" -d groupy_test -f "$WORK/cron_placeholders.sql" >/dev/null 2>"$WORK/cron_refused.txt"; then
  echo "FAILED: cron.sql ran with its placeholders still in" >&2
  exit 1
fi
grep -q "Replace the two placeholders" "$WORK/cron_refused.txt" || { cat "$WORK/cron_refused.txt" >&2; exit 1; }
echo "cron.sql: refuses to run with placeholders OK"
"${PSQL[@]}" -d groupy_test -f "$WORK/cron_filled.sql" >/dev/null
"${PSQL[@]}" -d groupy_test -f "$WORK/cron_filled.sql" >/dev/null
"${PSQL[@]}" -d groupy_test -f "$WORK/cron_placeholders.sql" >/dev/null
echo "cron.sql: runs, re-runs, and keeps stored secrets when run again with placeholders OK"
"${PSQL[@]}" -d groupy_test -f "$HERE/cron_tests.sql"

# The app's repository code against a real PostgREST.
POSTGREST="${POSTGREST:-$(command -v postgrest || true)}"
if [ -z "$POSTGREST" ] || [ ! -x "$POSTGREST" ]; then
  echo "repo end-to-end test: skipped (set POSTGREST=/path/to/postgrest to run it)"
  exit 0
fi
REST_PORT=$((PORT + 1))
JWT_SECRET="groupy-local-test-jwt-secret-$(date +%s)-0123456789"
"${PSQL[@]}" -d postgres -c "create database groupy_e2e" >/dev/null
"${PSQL[@]}" -d groupy_e2e -f "$HERE/supabase_stub.sql" >/dev/null
"${PSQL[@]}" -d groupy_e2e -f "$ROOT/supabase/schema.sql" >/dev/null
"${PSQL[@]}" -d groupy_e2e >/dev/null <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
insert into auth.users (id, email, raw_user_meta_data) values
  ('10000000-0000-4000-8000-000000000001', 'riya@example.com', '{"display_name": "Riya"}'),
  ('10000000-0000-4000-8000-000000000002', 'kabir@example.com', '{"display_name": "Kabir"}'),
  ('10000000-0000-4000-8000-000000000003', 'asha@example.com', '{"display_name": "Asha"}'),
  ('10000000-0000-4000-8000-000000000004', 'friend4@example.com', '{}'),
  ('10000000-0000-4000-8000-000000000005', 'friend5@example.com', '{}'),
  ('10000000-0000-4000-8000-000000000006', 'friend6@example.com', '{}'),
  ('10000000-0000-4000-8000-000000000007', 'friend7@example.com', '{}'),
  ('10000000-0000-4000-8000-000000000008', 'friend8@example.com', '{}');
SQL
cat > "$WORK/postgrest.conf" <<CONF
db-uri = "postgres://authenticator@/groupy_e2e?host=$WORK&port=$PORT"
db-schemas = "public"
db-anon-role = "anon"
db-max-rows = 1000
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = $REST_PORT
log-level = "warn"
CONF
"$POSTGREST" "$WORK/postgrest.conf" >"$WORK/postgrest.log" 2>&1 &
REST_PID=$!
for _ in $(seq 1 50); do
  if curl -s -o /dev/null "http://127.0.0.1:$REST_PORT/"; then break; fi
  sleep 0.2
done
curl -s -o /dev/null "http://127.0.0.1:$REST_PORT/" || { cat "$WORK/postgrest.log" >&2; exit 1; }
echo "PostgREST: $("$POSTGREST" --version 2>&1 | head -n 1) on port $REST_PORT"
cd "$ROOT"
TZ=Asia/Kolkata GROUPY_E2E_REST="http://127.0.0.1:$REST_PORT" GROUPY_E2E_JWT_SECRET="$JWT_SECRET" \
  node --test --test-reporter=spec supabase/test/repo.e2e.ts
