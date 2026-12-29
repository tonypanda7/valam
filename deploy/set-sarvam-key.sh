#!/usr/bin/env bash
set -euo pipefail
set +x
cd "$(dirname "$0")/.."
case "${1:-}" in
  --dev) file=apps/api/.env ;;
  --production) file=.env ;;
  *) echo "Usage: bash deploy/set-sarvam-key.sh --dev | --production" >&2; exit 1 ;;
esac
[[ -f "$file" && ! -L "$file" ]] || { echo "Initialize $file first." >&2; exit 1; }
IFS= read -rs -p "New Sarvam key for $file: " key
echo
[[ "$key" =~ ^[A-Za-z0-9._+/=-]{16,}$ ]] || { echo 'Check the key format.' >&2; exit 1; }
umask 077
tmp=$(mktemp "$file.XXXXXX")
trap 'rm -f "$tmp"' EXIT
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?SARVAM_API_KEY[[:space:]]*= ]] ||
    printf '%s\n' "$line"
done < "$file" > "$tmp"
printf 'SARVAM_API_KEY=%s\n' "$key" >> "$tmp"
unset key
mv "$tmp" "$file"
echo "Updated $file. Restart the API and verify a voice request before revoking the old provider key."
