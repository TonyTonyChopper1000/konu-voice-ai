#!/usr/bin/env bash
# Runs the migrations against a throwaway local Postgres with Supabase stand-ins, then the access checks.
# Needs Postgres 15+ binaries (initdb, pg_ctl, psql). Usage: npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)
[ -n "$BIN" ] && PATH="$BIN:$PATH"
DIR=$(mktemp -d)
PORT=${PGTEST_PORT:-54329}
cleanup() { pg_ctl -D "$DIR" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
initdb -D "$DIR" -U postgres -A trust >/dev/null
pg_ctl -D "$DIR" -o "-p $PORT -k $DIR -c listen_addresses='' -c wal_level=logical" -l "$DIR/log" start >/dev/null
export PGHOST=$DIR PGPORT=$PORT PGUSER=postgres PGDATABASE=postgres
psql -qX -v ON_ERROR_STOP=1 -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do psql -qX -v ON_ERROR_STOP=1 -f "$f"; done
psql -qXt -v ON_ERROR_STOP=1 -f supabase/tests/access_test.sql 2>&1 | sed -n "s/.*NOTICE:  //p; /PASSED/p; /ERROR/p"
