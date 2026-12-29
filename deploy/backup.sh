#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to your offline backup public key}"
umask 077
mkdir -p backups
file="backups/valam-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
tmp=$(mktemp backups/.incomplete.XXXXXX)
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db pg_dump -U postgres -d valam -Fc --no-owner --no-acl |
  age -r "$AGE_RECIPIENT" > "$tmp"
test -s "$tmp"
mv "$tmp" "$file"
echo "$file"
