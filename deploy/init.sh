#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
domain=${1:-}
case "${2:-}" in
  '') files=compose.yaml:compose.cloudflare.yaml ;;
  --direct) files=compose.yaml ;;
  *) echo 'Usage: bash deploy/init.sh your-domain.in [--direct]' >&2; exit 1 ;;
esac
if [[ ! "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ || ${#domain} -gt 253 ]]; then
  echo 'Usage: bash deploy/init.sh your-domain.in (lowercase, no https:// or path)' >&2
  exit 1
fi
if [[ -e .env || -L .env ]]; then
  echo 'Existing .env preserved. Edit it instead of regenerating database and import keys.' >&2
  exit 1
fi
umask 077
admin=$(openssl rand -hex 32)
app=$(openssl rand -hex 32)
key=$(openssl rand -hex 32)
set -o noclobber
cat > .env <<EOF
COMPOSE_FILE=$files
TUNNEL_TOKEN=
DOMAIN=$domain
POSTGRES_PASSWORD=$admin
VALAM_DB_PASSWORD=$app
IMPORT_KEY=$key
SARVAM_API_KEY=
ASK_MODEL=sarvam-105b
ASK_DAILY_LIMIT=20
SMTP_URL=
MAIL_FROM=
EOF
echo "Generated private .env for $files. Configure integration secrets on the VM and back it up securely."
