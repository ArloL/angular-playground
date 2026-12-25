#!/bin/sh
# Runs server/test: sync.php on PHP's built-in server against the MySQL of with-mysql.sh.
set -e
cd "$(dirname "$0")"
exec ./with-mysql.sh node --test test/*.test.mjs
