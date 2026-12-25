#!/bin/sh
# Runs server/test: sync.php on PHP's built-in server against MySQL. Uses the server APEZZI_TEST_DSN names (without
# dbname, with APEZZI_TEST_USER and APEZZI_TEST_PASSWORD, who may create databases), else a throwaway one from the
# mysqld on PATH (brew install mysql@8.4).
set -e
cd "$(dirname "$0")"
if [ -z "$APEZZI_TEST_DSN" ]; then
  # not $TMPDIR: a socket's path may have 103 characters at most
  dir=$(mktemp -d /tmp/apezzi-mysql.XXXXXX)
  pid=
  trap '[ -z "$pid" ] || { kill "$pid"; wait "$pid" || true; }; rm -rf "$dir"' EXIT
  trap 'exit 1' INT TERM
  mysqld --no-defaults --initialize-insecure --datadir="$dir/data" 2>"$dir/log" || { cat "$dir/log" >&2; exit 1; }
  mysqld --no-defaults --datadir="$dir/data" --socket="$dir/sock" --pid-file="$dir/pid" --skip-networking --mysqlx=OFF \
    --innodb-buffer-pool-size=32M --performance-schema=OFF 2>"$dir/log" &
  pid=$!
  tries=0
  until [ -S "$dir/sock" ] && grep -q 'ready for connections' "$dir/log"; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ] || ! kill -0 "$pid" 2>/dev/null; then cat "$dir/log" >&2; exit 1; fi
    sleep 0.5
  done
  export APEZZI_TEST_DSN="mysql:unix_socket=$dir/sock" APEZZI_TEST_USER=root APEZZI_TEST_PASSWORD=
fi
node --test test/*.test.mjs
