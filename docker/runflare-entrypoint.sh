#!/bin/sh
set -eu

storage_root="${MEDIA_STORAGE_ROOT:-/var/lib/bazarbaaz/storage}"

# The image build bakes this source revision into a root-owned immutable file.
# Do not allow a provider runtime variable to overwrite that image identity.
if [ -r /app/.build-revision ]; then
  image_revision="$(cat /app/.build-revision)"
  if [ "$image_revision" = "unknown" ]; then
    # Source-only builds can have no trustworthy revision. Ignore provider
    # runtime overrides so health cannot claim a fabricated image identity.
    unset APP_BUILD_REVISION VERCEL_GIT_COMMIT_SHA
    echo "Baked image revision is unknown; runtime revision overrides ignored" >&2
  else
    case "$image_revision" in
      *[!0-9a-fA-F]*|'') echo "Invalid baked image revision" >&2; exit 1 ;;
    esac
    if [ "${#image_revision}" -ne 40 ]; then
      echo "Invalid baked image revision" >&2
      exit 1
    fi
    export APP_BUILD_REVISION="$(printf '%s' "$image_revision" | tr '[:upper:]' '[:lower:]')"
  fi
fi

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
