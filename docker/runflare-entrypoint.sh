#!/bin/sh
set -eu

storage_root="${MEDIA_STORAGE_ROOT:-/var/lib/bazarbaaz/storage}"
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
