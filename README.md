# Valam · Ledger

[![Live app](https://img.shields.io/badge/Live%20app-app.valam.tonypanda.in-0f52ba)](https://app.valam.tonypanda.in) [![Demo video](https://img.shields.io/badge/Watch-demo%20video-f7cb45)](docs/media/valam-demo.mp4)

**Built with Sarvam for the Sarvam Hackathon.** [Watch the demo](docs/media/valam-demo.mp4) · [Try the live app](https://app.valam.tonypanda.in) · [Landing page and APK](https://valam.tonypanda.in)

Valam is a personal finance ledger that answers questions about your own recorded spending, budgets, bills, savings goals and affordability. It calculates financial figures deterministically and supports **15 Indian languages plus English**. This hackathon branch contains the new Sarvam integrations; the existing production release uses the earlier SMS, statement and three-language Ask features until this branch is deployed.

## 15 Indian languages

**Tamil · Hindi · Telugu · Kannada · Malayalam · Marathi · Bengali · Gujarati · Punjabi · Odia · Assamese · Urdu · Nepali · Konkani · Sanskrit** (plus English).

Select any of them in **Profile → Answer language**. The spending and income starters work natively without AI. Free-form Ask requires AI translation for languages other than English, Tamil and Hindi. In the live demo video, all 15 language replies are real app renders with local calculations; provider-backed translation is verified separately with synthetic requests. Dictate supports all 15 (plus more); Bulbul read-aloud is offered in the 11 languages it supports.

## Hackathon feature checklist

| Sarvam product | Used in Valam |
| --- | --- |
| **Sarvam 105B / Token Factory** | Optional personal-finance coaching in Ask, with figures supplied only by local calculations; guarded payee cleanup. |
| **Sarvam Prism** | `/v2/systemone` high-confidence expense categorization for allowlisted merchant/purpose clues; abstains below 0.90 and never writes global mappings. |
| **Sarvam Translate** | Free-form Ask questions and replies across the extra languages, masking figures and ledger names. |
| **Saaras** | Ask microphone transcription with editable transcripts. |
| **Bulbul** | Spoken Ask answers through read-aloud. |
| **Dictate** | `/v2/dictate` voice cash-entry drafts in Home → Add an entry, with editable amount and description; Saaras fallback. |
| **Document AI** | Opt-in scanned/unsupported statement extraction, with local parsing first. |
| **Mayura** | Not integrated separately; Sarvam Translate handles text translation. |

Sarvam Voice Agents, Content Studio and Cowork are not used. No claim is made for unused products. The 11-point plan awards 10 per product for three products and 5 for each additional product; Valam uses seven distinct products above (count 105B/Token Factory as one product to avoid double counting). Language points depend on the hackathon counting multilingual Ask support.


**Hosting:** [Deploy on one Linux VM](docs/deployment.md) with Cloudflare Tunnel, Docker Compose, HTTPS, private PostgreSQL, encrypted backups and a signed Android APK.

React Native + Expo, NestJS on Fastify, PostgreSQL and Drizzle. Run with Node 24+ and npm:

```sh
npm run setup
npm run dev
```

Open http://localhost:8082. Create a test account and select any time in the daily review clock. Hours and minutes accept typing or arrow controls. The API stores local wall time as `HH:mm`; skipping saves no reminder. On Android and iOS, grant notification permission to receive local reminders. The browser saves the preference only.

Development runs a dedicated PostgreSQL instance on port 55440 with data under `apps/api/.local/`, the API at `127.0.0.1:3200`, and Metro at `localhost:8082`. Use Ctrl+C to stop. Mobile builds use `EXPO_PUBLIC_API_URL` for the API origin; use a reachable HTTPS origin on physical devices.

## Demo

1. Settings → Sync SMS. On the browser paste `examples/alerts.txt` and sync. The phone reads its inbox instead. For reconciliation demos use the same dates in both example files. Bank dates and times are interpreted in IST.
2. Import `examples/reconciliation.csv`. Importing again adds zero. Open **Import history & coverage** for balance checks, account names and source deletion.
3. Open **Campus Cafe** → **Edit details & link payments**, select **Friend**, confirm reimbursement. ₹2,400 paid − ₹1,800 returned = ₹600 personal spending. Linking attributes the offset to the original expense date. An incoming payment can only offset one expense; own transfers must match in full.
4. **Ask** is a personal finance chat. Try “Where does my money go this month?”, “What bills are due soon?” or “Can I afford a ₹5,000 purchase?”. Figures come from the signed-in member's ledger in paise; see `apps/api/src/ask.ts`.
5. **Budget** tracks bills and goal contributions. **Settings → Spending plan** includes monthly limits and forecasts. Marking a bill paid or contributing to a goal does not create a transaction. Forecast uses an editable opening balance, trailing 30-day net spending excluding Bills, outstanding bills, and a hypothetical purchase. The ±20% range is a scenario, not a confidence interval.

## Android USB test build

Use JDK 17 and Android SDK 36 with platform-tools, NDK 27.1.12297006 and CMake 3.22.1. Set `JAVA_HOME` and `ANDROID_HOME` if needed. From the repo root:

```sh
npm run apk:usb
# Keep npm run dev running in a separate terminal.
npm run install:usb
```

This builds a debug-key-signed test APK with a bundled JS app for arm64 phones. Set `VALAM_ABI=arm64-v8a,x86_64` to include an emulator. The app uses `adb reverse` to reach the computer’s API on port 3200. USB debugging must be authorized. After reconnecting, restore the tunnel with `adb reverse tcp:3200 tcp:3200`. Set `ANDROID_SERIAL` if multiple devices are attached.

To check inbox sync, open Settings → **Sync SMS**. Grant SMS permission on the phone. Repeat the sync and verify zero new entries.

## Import contracts

Use distinct last-four account identifiers. See `examples/bank.csv` for headers. CSV and text PDFs support date, narration, separate debit/credit columns or amounts marked Dr/Cr, and optional bank time, reference and balance columns. Up to 500 rows per import. Running balances validate transitions after the first row. The password prompt appears only for encrypted documents.

Choose PDF or CSV in **Import statement**. Valam reads the account suffix and issuing bank (IFSC or supported name) from the heading or designated CSV columns. Files missing either detail cannot be automatically imported. Select the file and enter its password if prompted. Successful imports return directly to Home with counts of added and matched transactions.

Multi-line passbook rows can end with a labelled reference below the date and amounts. Valam checks opening and closing balances where supplied in this layout. It separates UPI remarks from names, skips payment-app boilerplate and uses clear notes such as `gym` (Health) or `dress` (Shopping) before merchant history or AI classification. Credits retain their positive amount regardless of purpose. A timestamp in the narration is used only when its date agrees with the statement date.

Android checks sender IDs locally and passes at most 2,000 recognized bank messages from the last 90 days to the on-device parser. Manual, daily and pasted sync use the same filter. The parser checks the full message for OTPs and credential wording before removing footers. It skips unknown senders, failed or scheduled payments, and unclear amounts or directions. Use a statement for missed payments.

`POST /sms/sync` accepts only structured `payments`: sync ID, bank sender code, receipt timestamp, amount in paise, direction, last 2–4 account digits, balance, a restricted payee label, payment reference, merchant-payment flag and printed bank date/time when available. It rejects raw message bodies and extra fields. No raw SMS is uploaded for remote extraction. Payee names may be processed by Sarvam for cleanup or categorization. Receipt timestamps remain separate from payment times. Update the Android APK along with the server; older clients used a different payload.

The browser and iOS accept pasted alerts with the sender ID in brackets, one per line, e.g. `[AD-HDFCBK-S] INR 600.00 debited`.

`apps/api/src/sms/banks.ts` is the common list for sender IDs and manual bank selection. Unknown senders are skipped before extraction. A shorter mask such as X862 resolves to XX3862 only within the same bank; existing transactions follow the longer mask. Conflicting four-digit endings stay separate.

Across SMS and statements, automatic linking requires a unique match on the bank and resolved account, signed paise, and exact payment timestamp. References and names cannot override a mismatch. Direct imports keep uncertain payments separate. Incoming date-only alerts can go to manual review for the same account, day and amount. Unresolved incoming alerts stay outside totals.

`test/bank-formats.mjs` recreates public column layouts and SMS patterns with synthetic data. It checks PDF, CSV, SMS, broken running balances and timed variants in both import orders. Sources: [Indian Bank](https://github.com/Harry-2k1/Bank-statement-converter/blob/dcaa918682ec5f35cd639aaaa4e8c8877651659e/src/utils/parsers/indianBankParser.js), [YES Bank](https://github.com/atul0016/bank-statement-parser/blob/e8d277edd45fb474287476433e237b3baef64bc2/parsers/yes_bank.py), [HDFC, ICICI and Kotak](https://github.com/raptar231/indian-bank-statement-parser/tree/53a2486b1726d7882d208c6856463dc312bcd075/tests/fixtures), [SMS formats](https://github.com/rahatsayyed/BankSMSParser/tree/30d1597685c4bccf4f1d4e7caf7ba1da2abece46/src). These are format tests, not live customer records.

## Optional integrations

Copy `apps/api/.env.example` to `apps/api/.env`, fill server-only values and restart dev. Leave `IMPORT_KEY` unset in local dev to use the generated `.local/import-key`. Back it up with the database. Normalized import snapshots are AES-256-GCM encrypted; searchable ledger columns are ordinary PostgreSQL data. Use encrypted volumes and backups for deployment. Use synthetic records for testing.

Set `SARVAM_API_KEY` and enable individual services in **Profile**: Sarvam 105B for optional advice, Saaras v4 and Bulbul v4 Flash for speech. In Ask, tap the mic and then stop to edit the transcript before sending. Use **Read aloud** for playback. Ask calculates amounts locally on the server, uses up to eight recent questions from the current chat to resolve follow-ups and sends only a number-masked question and limited financial signals for AI advice. `ASK_MODEL` defaults to `sarvam-105b`; `ASK_DAILY_LIMIT` defaults to 20 per member per IST day, across chats. Email recovery requires `SMTP_URL` and `MAIL_FROM`. No live bank connection.

In **Import → PDF**, Valam parses the text layer first. Enable **Sarvam fallback** in Profile to send unsupported layouts and scans to Document AI. Passwords stay on the Valam server and failed reconciliation cannot be bypassed by the model. CSV files and successfully parsed PDFs stay local.

Statements display the name printed on each row, including abbreviations. Valam never expands names from other payments. For SMS, only uncertain name fragments, stripped of payment details, are sent to Sarvam 105B for name cleanup. If no label is available Valam displays the bank name. The original description is preserved separately from the display label and the label does not participate in duplicate detection.

SMS and statements share a category-only merchant dictionary in `apps/api/src/merchant-category.ts`. Known truncated spellings such as `ASWINS F` map to Food without changing the payee. Purpose notes and manual category corrections take precedence over this dictionary.

### Hackathon demo

The [demo video](docs/media/valam-demo.mp4) shows synthetic cash entries in Home, Insights, the language selector and native Ask replies in all 15 languages. It was captured from the actual app UI using the local API; free-form translation and voice calls were not recorded. The existing production hostname uses the stable release, so deploy this branch before demoing these new features on it.

Set `SARVAM_API_KEY` on the server, enable the desired services in **Profile**, select a language and save.

| Try it | Expected result |
| --- | --- |
| Enable AI, open Ask and ask “Help me plan my budget”. | Local budget calculation with a short optional 105B coaching tip. |
| Enable AI and import a synthetic CSV with an **Airtel Recharge** debit. | Prism labels the debit as Bills; credits remain Income. Unmapped uncertain names stay Other. |
| Enable AI, select Kannada, then use Ask → the Kannada spending starter. | Native question, Kannada breakdown and exact ₹ total. Type a free-form Kannada question to exercise Translate. |
| Enable voice, open Home → Add an entry and tap the microphone. Say “I paid fifty rupees for tea” and stop. | Dictate fills editable amount and description; save manually. Use Ask’s mic for Saaras and **Read aloud** for Bulbul. |
| Enable document fallback and import a supported scanned statement. | Document AI runs only when local parsing cannot read the layout. |

With the development database running, `npm test` creates and deletes synthetic users. Ledger tests run against their own in-process API, not the phone's rate-limit bucket. The suite covers ten Indian languages, translated follow-ups, consent, classification, dictation, bank reconciliation, authorization and quotas. Provider calls are mocked in the suite.

`npm run check` builds the API and checks mobile types. After changes to `apps/api/src/schema.ts`, run `npm run migrate:generate --prefix apps/api` and review the generated SQL. Migrations apply when the API starts.
