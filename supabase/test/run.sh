#!/bin/sh
# Needs PostgreSQL, PostgREST on PATH and `npm ci` in frontend/. Uses a throwaway database.
set -e
here=$(cd "$(dirname "$0")" && pwd)
dir=$(mktemp -d); bin=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
[ "$(id -u)" = 0 ] && { chown postgres "$dir"; as="su postgres -c"; } || as="sh -c"
$as "$bin/initdb -D $dir/db -U postgres >/dev/null && $bin/pg_ctl -D $dir/db -o '-p 5499 -k $dir' -l $dir/log start >/dev/null"
trap 'kill $rest 2>/dev/null; $as "$bin/pg_ctl -D $dir/db stop >/dev/null"; rm -rf "$dir"' EXIT
sql() { psql -q -h "$dir" -p 5499 -U postgres -v ON_ERROR_STOP=1 -f "$1" >/dev/null; }
sql "$here/stub.sql"; sql "$here/../schema.sql"; sql "$here/../schema.sql"   # twice: must be safe to re-run
PGRST_DB_URI="postgresql://postgres@/postgres?host=$dir&port=5499" PGRST_DB_ANON_ROLE=anon \
  PGRST_JWT_SECRET=test-secret-test-secret-test-secret-000 PGRST_SERVER_PORT=3499 postgrest >"$dir/rest.log" 2>&1 & rest=$!
sleep 3
cd "$here/../../frontend" && VITE_TEST_API=http://127.0.0.1:3499 npx vitest run
