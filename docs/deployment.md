# Valam on one Linux VM

Use one hostname for the web app (`https://your-domain.in`) and the API
(`https://your-domain.in/api`). Caddy serves the Expo export and forwards `/api/*`
to NestJS. Only Caddy publishes ports. PostgreSQL 17 runs on a private network;
its data and Caddy certificates live in named volumes. This starts an empty ledger.

## First deployment

1. Use a Linux VM with a static public IP, encrypted disk, Git, OpenSSL, curl,
   Docker Engine with BuildKit and Docker Compose v2. Install `age` for backups.
   For builds on the VM, start with 2 vCPUs and 4 GB RAM; build sequentially
   if memory is tight. Enable Docker on boot.
2. Create a DNS **A** record for `@` pointing to the public IPv4 address.
   Use DNS-only mode. Only add an AAAA record if IPv6 reaches this VM.
   Allow inbound TCP 80 and 443 at the provider and host firewall. Limit SSH
   to your admin IP or VPN. Leave 3200, 5432, 55440 and 8082 closed.
3. On the VM, use an account with Docker access. Replace `your-domain.in`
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
migrations before listening. Caddy obtains and renews the certificate automatically.
If issuance is still underway, check `docker compose logs --tail=40 web` and rerun
the smoke check when TLS is ready. It checks the web bundle, database readiness
at `/api/healthz`, and HTTP 401 for anonymous ledger access. It writes no records.
Try sign-up, email recovery and the configured Sarvam features with a test account.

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

Start the restored API with `docker compose up -d --build --wait api`. Use the
restore host's own DNS name for `DOMAIN` before starting web and checking the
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
