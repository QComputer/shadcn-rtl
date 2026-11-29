#!/bin/sh
set -eu

storage_root="${MEDIA_STORAGE_ROOT:-/var/lib/bazarbaaz/storage}"

# Runflare's PostgreSQL service injects the standard PG* settings and a
# PGPASSWORD secret reference. Prisma requires DATABASE_URL, so derive it at
# process start without logging or persisting the credential-bearing URL.
if [ -z "${DATABASE_URL:-}" ]; then
  export DATABASE_URL="$(node /usr/local/bin/runflare-database-url.mjs)"
fi
if [ -z "${DIRECT_URL:-}" ]; then
  export DIRECT_URL="$DATABASE_URL"
fi

case "$storage_root" in
  /disk/media|/var/lib/bazarbaaz/storage) ;;
  *)
    echo "Refusing to change ownership of unsupported media path: $storage_root" >&2
    exit 1
    ;;
esac

mkdir -p "$storage_root"
chown -R node:node "$storage_root"
exec gosu node:node "$@"
