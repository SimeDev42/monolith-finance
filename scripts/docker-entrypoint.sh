#!/bin/sh
set -e

DB_PATH="${DATABASE_PATH:-/app/data/finance.db}"
DATA_DIR="$(dirname "$DB_PATH")"

mkdir -p "$DATA_DIR"

if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR" 2>/dev/null || true

  if gosu node sh -c 'test -w "$1" && { [ ! -e "$2" ] || test -w "$2"; }' _ "$DATA_DIR" "$DB_PATH"; then
    exec gosu node "$@"
  fi

  echo "[entrypoint] $DATA_DIR is not writable as uid=node; continuing without dropping privileges." >&2
fi

exec "$@"
