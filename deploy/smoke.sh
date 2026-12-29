#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
domain=${1:-$(sed -n 's/^DOMAIN=//p' .env)}
base="https://$domain"
get() { curl --silent --show-error --max-time 20 --proto '=https' "$@"; }
html=$(get -f "$base/")
[[ "$html" == *'<title>Valam</title>'* ]] || { echo 'Missing web app'; exit 1; }
bundle=$(sed -n 's|.*src="\(/_expo/static/js/web/[^"]*\.js\)".*|\1|p' <<< "$html")
[[ -n "$bundle" ]] && [[ "$(get -f -o /dev/null -w '%{content_type}' "$base$bundle")" == *javascript* ]] ||
  { echo 'Missing web bundle'; exit 1; }
[[ "$(get -f "$base/api/healthz")" == '{"ok":true}' ]] || { echo 'API not ready'; exit 1; }
[[ "$(get -o /dev/null -w '%{http_code}' "$base/api/ledger")" == 401 ]] ||
  { echo 'Expected 401 for anonymous ledger access'; exit 1; }
echo "PASS $base: TLS, Valam web bundle, database readiness and authentication"
