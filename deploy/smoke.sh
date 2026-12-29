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
health=$(get -fi "$base/api/healthz" | tr -d '\r')
[[ "$health" == *$'\n\n{"ok":true}' ]] || { echo 'API not ready'; exit 1; }
grep -Eiq '^cache-control:.*no-store' <<< "$health" || { echo 'API cache policy missing'; exit 1; }
grep -Eiq '^x-dns-prefetch-control: off' <<< "$health" || { echo 'Helmet headers missing'; exit 1; }
if [[ -f .env ]] && grep -q '^COMPOSE_FILE=.*compose.cloudflare.yaml' .env; then
  grep -Eiq '^cf-ray: .+' <<< "$health" || { echo 'Cloudflare response header missing'; exit 1; }
fi
[[ "$(get -o /dev/null -w '%{http_code}' "$base/api/ledger")" == 401 ]] ||
  { echo 'Expected 401 for anonymous ledger access'; exit 1; }
echo "PASS $base: TLS, Valam web bundle, API headers, database readiness and authentication"
