# Valam on one Linux VM

Use one hostname for the web app (`https://your-domain.in`) and the API
(`https://your-domain.in/api`). By default, Cloudflare accepts HTTPS, filters
traffic at its edge, and sends requests over an outbound encrypted tunnel. Caddy
listens only on the tunnel's shared loopback interface, serves the Expo export and
forwards `/api/*` to NestJS. **No containers publish ports in tunnel mode.**
PostgreSQL 17 uses a private network and a persistent volume. A new VM starts
with an empty ledger.

## First deployment

1. Use a Linux VM with a static public IP, encrypted disk, Git, OpenSSL, curl,
   Docker Engine with BuildKit and Docker Compose v2.24.4+ (`!reset` support).
   Install `age` for backups.
   For builds on the VM, start with 2 vCPUs and 4 GB RAM; build sequentially
   if memory is tight. Enable Docker on boot.
2. Add the domain to Cloudflare and update nameservers at the registrar. Preserve
   any existing mail records. Enable **Always Use HTTPS** and confirm the edge
   certificate is active. Set a cache rule to **Bypass cache** on `/api/*`.
   Cloudflare terminates TLS and can process requests, including financial data.
3. In Cloudflare's [Tunnel dashboard](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/),
   create a remotely managed **Cloudflared** tunnel. Copy the token privately.
   Add a published application route for `your-domain.in` → **HTTP** service
   `127.0.0.1:8080`. Set **HTTP Host Header** to `your-domain.in`. The HTTP hop
   stays on loopback. Let Cloudflare create the proxied tunnel DNS record.
   Remove conflicting A/AAAA records for that hostname. Don't expose the VM IP
   through other DNS records. Keep the original visitor IP header enabled.
4. Restrict inbound SSH to your IP or VPN, and keep inbound 80, 443, 3200, 5432,
   55440 and 8082 closed for both IPv4 and IPv6. Allow outbound Cloudflare
   Tunnel connections on UDP/TCP 7844, DNS, HTTPS and your SMTP provider.
   Avoid browser-only challenges on `/api/*`; the native app uses this path.
5. On the VM, use an account with Docker access. Replace `your-domain.in`
   with the hostname you actually own.

```sh
git clone --branch main https://github.com/tonypanda7/valam.git
cd valam
bash deploy/init.sh your-domain.in
${EDITOR:-vi} .env
```

The script creates a private root `.env` once. It generates separate database
passwords and an `IMPORT_KEY` for encrypted import snapshots. Save an encrypted
copy off the VM. Losing the key makes snapshots unreadable. Changing password
values in `.env` does not rotate roles in an existing database.

- Set `TUNNEL_TOKEN` in `.env`. Keep the generated
  `COMPOSE_FILE=compose.yaml:compose.cloudflare.yaml`. Always run Compose from
  the repo root without `-f`, so the tunnel overlay is included. For an existing
  direct installation, add both variables to the existing `.env` and close the
  inbound ports before rebuilding. Never regenerate existing database keys.
- Set `SARVAM_API_KEY` to a fresh server key for model calls, voice and document
  processing. `ASK_MODEL` defaults to `sarvam-105b`, `ASK_DAILY_LIMIT` to 20 per
  member per IST day. Set provider budget limits before opening public sign-up.
- For password recovery, set both `SMTP_URL` (e.g. `smtps://user:password@host:465`,
  URL-encoding credentials) and `MAIL_FROM` (a verified address). Leaving both
  empty disables recovery. Use single quotes around literal values containing `$`.
- Keep the root `.env` on the server. `apps/api/.env` is for local development.
  Use `config --quiet` below; unrestricted `docker compose config` prints secrets.

```sh
docker compose config --quiet
docker compose build --pull api
docker compose build --pull web
docker compose up -d --wait
docker compose ps
bash deploy/smoke.sh
```

Postgres initializes the app role on the first start. The API applies Drizzle
migrations before listening. Confirm `tunnel` shows **Healthy** in Cloudflare
and `docker compose ps` shows no published host ports. For errors check
`docker compose logs --tail=40 tunnel web`. The smoke test checks TLS, the web
bundle, Cloudflare's response header, Helmet, no-store, database readiness at
`/api/healthz`, and HTTP 401 for anonymous ledger access. It writes no records.
Try sign-up, email recovery and the configured Sarvam features with a test account.

### Rate limits and capacity

Requests per minute, shared across endpoints in each row:

| Scope | Per IP | Per signed-in member |
| --- | ---: | ---: |
| API overall (including unmatched paths) | 100 | 80 |
| Sign-up, login, forgot and reset | 10 | — |
| Statement imports and document extraction | 12 | 5 |
| SMS sync | 6 | 2 |
| Ask and finance queries | 30 | 10 |
| Voice transcription and speech | 40 | 15 |

The API returns 429 and `Retry-After` when a minute limit is hit. The member
limit spans all devices and sessions. Minute counters live in one API process;
use shared storage before scaling horizontally. Ask's separate daily limit
persists in PostgreSQL. SMS sync allows three concurrent jobs overall and one
per member; documents allow two overall and one per member. Other JSON bodies
are limited to 64 KiB, with 8 MB allowed for uploads, SMS sync and transcription.
Fastify allows 60 seconds for request receipt and 115 seconds for a response.
Container CPU, RAM and process limits in Compose target a 2-vCPU, 4 GB VM.

Run `npm run check` and `npm test` with the local development database running.
Run `npm audit --prefix apps/api` and `npm audit --prefix apps/mobile` after
updates. Review the pinned transitive dependency overrides when upgrading Expo,
React Native SVG or Drizzle Kit; remove them when upstream ranges include fixes.

### Rotate keys

Create a new key in the Sarvam dashboard. On the development machine run
`bash deploy/set-sarvam-key.sh --dev` and restart `npm run dev`. On the VM use a
separate production key with `bash deploy/set-sarvam-key.sh --production`, then
`docker compose up -d --wait api`. The prompt hides the key. Verify a voice
request, revoke the previous key in Sarvam, and refresh encrypted backups.
For an exposed key, revoke it immediately. To rotate a tunnel token, refresh
it in Cloudflare, replace `TUNNEL_TOKEN` in `.env`, recreate the tunnel service
and confirm the connector is healthy. Keep `IMPORT_KEY` intact.

### Direct HTTPS without Cloudflare

For an explicitly direct installation, use `bash deploy/init.sh your-domain.in --direct`
instead. Set a DNS-only A record to the VM, allow inbound TCP 80/443, and let
Caddy obtain and renew TLS certificates. In this mode Caddy ignores client-supplied
forwarding headers. This mode lacks Cloudflare's upstream filtering.

## Backups, updates and recovery

On a separate trusted machine run `age-keygen -o valam-backup.key` once. Store the
private key offline. Only the public `age1...` recipient goes on the VM:

```sh
export AGE_RECIPIENT='age1...'
bash deploy/backup.sh
```

The command writes a timestamped encrypted PostgreSQL dump to `backups/`.
Schedule it daily with cron or a systemd timer and copy successful files off the
VM. For example, in the deploying user's crontab (adjust path, public key and PATH):

```cron
15 2 * * * cd /opt/valam && AGE_RECIPIENT=age1... bash deploy/backup.sh
```

Monitor backup failures and disk usage. The database contains searchable financial
records; store the encrypted `.env` backup separately. Test recovery on a fresh,
isolated VM using the backed-up `.env`, the corresponding code revision and a
new volume. Start **only** `docker compose up -d --wait db` there, then stream
from the trusted machine (use Bash):

```sh
set -o pipefail
age -d -i valam-backup.key valam-YYYYMMDDTHHMMSSZ.dump.age |
  ssh restore-host 'cd /opt/valam && docker compose exec -T db pg_restore --exit-on-error --single-transaction --no-owner --no-acl --role=valam -U postgres -d valam'
```

Start the restored API with `docker compose up -d --build --wait api`. Use a
separate test tunnel token and DNS name for `DOMAIN` before starting web and checking the
ledger. Never run `docker compose down -v` on a live installation: it deletes data.

Before updating, record the working revision and back up. From the VM checkout:

```sh
git rev-parse HEAD
bash deploy/backup.sh   # requires AGE_RECIPIENT
git pull --ff-only
docker compose build --pull api
docker compose build --pull web
docker compose up -d --wait
bash deploy/smoke.sh
```

For code-only rollback, check out the recorded commit and rebuild. If a migration
is incompatible, restore the matching pre-update backup on a fresh volume first.
Use `docker compose up -d --wait` after editing `.env` to apply container changes.

## Android release without USB

Run on the development machine after the HTTPS smoke test. Install Node 24+,
JDK 17, Android SDK with build-tools 36.0.0 and `unzip`. Set `ANDROID_HOME` and
`JAVA_HOME` if needed. Generate a private signing key once, outside the repository:

```sh
npm ci --prefix apps/mobile
mkdir -p -m 700 "$HOME/.valam"
export VALAM_KEYSTORE="$HOME/.valam/release.p12"
keytool -genkeypair -storetype PKCS12 -keystore "$VALAM_KEYSTORE" \
  -alias valam -keyalg RSA -keysize 3072 -validity 10000
npm run apk:release -- your-domain.in
```

Back up the signing key and password securely and reuse them for future updates.
Distribute `apps/mobile/.local/Valam-release.apk` only. The script checks the
embedded HTTPS API URL, rejects the USB network override, signs and verifies the APK.
Test over cellular data with USB disconnected. Android cannot install it over the
debug-signed USB preview with the same package ID. Uninstalling that preview
clears its local app data. The VM does not contain local development accounts.
