# Deployment

## Decision

- **Environments:** one Cloudflare account. `dev` and `prod` exist; `preview` is configured but not created. Each gets its own D1 database, R2 bucket and Durable Object namespace through Wrangler environments.
- **Workers:** two. `tawi` serves the PWA, the API and the `TreeSync` Durable Object on one origin. `tawi-site` serves the Astro marketing site.
- **No third-party scripts in the app:** the app loads nothing from any other origin.
- **Code integrity:** planned, not built. Every release is meant to be a reproducible build whose hash manifest is signed and published, with the service worker refusing an update that does not match. `apps/app/src/sw.ts` is a stub until WP-17.

## Environments

| Env | URL | Data | Deployed by | Who uses it |
|---|---|---|---|---|
| dev | `localhost:5173`, proxied to `wrangler dev` on `:8787` | Local Miniflare D1, R2 and DO stored in `.wrangler/state` | Developers and agents | Agents running overnight |
| preview | `preview.app.<domain>`, plus per-PR preview URLs | Separate D1 and R2, synthetic seed data only | Not created yet (WP-18) | Human checkpoints |
| prod | `app.tawi.steekam.me` | Real ciphertext | `mise run deploy:prod`, run from this Mac (pilot) | Families |

`prod` never receives seed data, and `preview` never receives real data.

## Domains

| Host | What | Notes |
|---|---|---|
| `<domain>` (apex) and `www` | Marketing site | Astro static output on Workers Static Assets. May use Cloudflare Web Analytics, which sets no cookies, and Turnstile on the waitlist form only |
| `app.<domain>` | PWA and `/api/*` and `/sync/*` | Strict CSP and no third parties. The app origin never shares cookies with the apex |
| `preview.app.<domain>` | Preview environment | Protected by Cloudflare Access (free for up to 50 users), so testers can reach it and the public cannot |
| `mail.<domain>` | Sending domain for email | SPF, DKIM and DMARC set to `p=reject`. Configured through Email Service onboarding |
| `verify.<domain>` (optional) | Static page listing release hashes | Can live on the marketing site under `/security/releases` |

The domain name waits on the brand worker's shortlist. Every config below uses `<domain>` as a placeholder.

## Cloudflare setup

### `apps/api/wrangler.jsonc` (outline)

The file itself is the authority; this outline shows the shape.

```jsonc
{
  "name": "connections-app", // production names this Worker `tawi`
  "main": "src/index.ts",
  "compatibility_date": "2026-11-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "../app/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*", "/sync/*"]
  },
  "durable_objects": {
    "bindings": [{ "name": "TREE_SYNC", "class_name": "TreeSync" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["TreeSync"] }],
  "d1_databases": [
    { "binding": "DB", "database_name": "connections-dev", "database_id": "<dev-id>", "migrations_dir": "migrations" }
  ],
  "r2_buckets": [{ "binding": "BLOBS", "bucket_name": "connections-blobs-dev" }],
  "ratelimits": [
    { "name": "AUTH_LIMIT", "namespace_id": "1001", "simple": { "limit": 10, "period": 60 } }
  ],
  "observability": { "enabled": true, "head_sampling_rate": 1 },
  "env": {
    "preview": { "routes": [{ "pattern": "preview.app.<domain>", "custom_domain": true }], "d1_databases": ["…connections-preview…"], "r2_buckets": ["…connections-blobs-preview…"] },
    "production": { "routes": [{ "pattern": "app.<domain>", "custom_domain": true }], "d1_databases": ["…connections-prod…"], "r2_buckets": ["…connections-blobs-prod…"] }
  }
}
```

Static asset requests are free and do not invoke the Worker, so the security headers for them are set in `app/public/_headers`. The Worker sets the same headers on API responses.

### Durable Objects

| Class | One per | Stores (SQLite inside the DO) | Does |
|---|---|---|---|
| `TreeSync` | tree id | `log` (the membership log), `certificates`, `envelopes`, `streams`, `wraps`, `keyrings`, `meta` | Accepts signed entries from members the Worker has already authorised, gives the log a sequence number, and broadcasts and replays envelopes over hibernated WebSockets. Nothing is pruned in the pilot. **It never decrypts anything** |

If groups or presence need more DO classes later, add them with new `migrations` tags. Never rename a class; use `renamed_classes` if a rename is unavoidable.

### D1, which stores metadata only

`apps/api/migrations/` is the authority for table shapes. The tables fall into five groups:

- **Accounts:** `accounts`, `password_logins`, `passkeys`, `devices`, `device_certificates`, `device_pairings`, `account_identities`, `sessions`. Public keys and wrapped key bundles are ciphertext; the plaintext email lives in `account_emails`, apart from the account row, so deleting it does not break the account.
- **Recovery:** `recovery_kits`, `recovery_shares`, `recovery_requests`, `recovery_responses`. Recovery routes answer 404 in the pilot.
- **Trees:** `trees`, `tree_members`, `tree_key_wraps`, `tree_keyrings`, `tree_group_grants`, `membership_log`, `groups`, `group_members`, `group_key_wraps`. `membership_log` is the signed hash chain the readers and `checkLogAppend` check.
- **Account vault:** `account_vaults`, one sealed record and a version per account (migration 0006). It holds each tree's newest verified membership-log head, sealed under the account's vault key. The server writes it only when the caller's expected version matches (compare-and-set), cannot read it, and can at worst hand back an older one, which the phone detects.
- **Other:** `invites`, `invite_redemptions`, `blobs`, `auth_failures`, `webauthn_challenges`, `feedback`.

Migrations are plain SQL files in `apps/api/migrations/NNNN_name.sql` and are applied with `wrangler d1 migrations apply`. The rules:

- Every migration must be safe to run before the code that uses it is deployed: expand first, then contract.
- CI applies every migration to an empty local D1 database and runs the API tests.
- Before applying a migration in prod, record a D1 Time Travel bookmark so the database can be restored to that point.

### R2

| Bucket | Contents | Key format |
|---|---|---|
| `connections-blobs-{env}` | Encrypted photos and encrypted snapshots | `t/<treeId>/b/<random-id>` for photos and `t/<treeId>/s/<seq>` for snapshots. Keys hold no names or meaning |
| `connections-backups-prod` | Planned: exports of D1 and the DO op logs (see Backups) | `d1/<date>.sql.gz` and `do/<treeId>/<date>.ndjson.gz` |

Uploads use short-lived URLs signed by the Worker, or stream through the Worker with a 150 kB cap. Each blob is padded to a size bucket (64 KB, 256 KB, 1 MB, 4 MB…) so its size reveals less about what it is.

## Security headers for the app origin

```
Content-Security-Policy:
  default-src 'none';
  script-src 'self' 'wasm-unsafe-eval';
  style-src 'self';
  img-src 'self' blob: data:;
  font-src 'self';
  connect-src 'self' wss://app.<domain>;
  worker-src 'self' blob:;
  manifest-src 'self';
  media-src 'self' blob:;
  frame-ancestors 'none';
  form-action 'self';
  base-uri 'none';
  object-src 'none';
  upgrade-insecure-requests;
  require-trusted-types-for 'script';
  trusted-types default dompurify react-pdf;
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
```

- `'wasm-unsafe-eval'` is needed for libsodium WASM. It does not allow `eval` of JavaScript.
- No `'unsafe-inline'` is allowed. Vite emits no inline scripts in production. If a theme script is needed, ship it as an external file.
- The microphone stays disabled until voice entry ships, because voice is deferred.
- **Subresource Integrity:** `vite-plugin-sri3` adds an `integrity` attribute to every script and stylesheet in `index.html`. Dynamic imports are not covered, because browsers do not apply SRI to `import()`. The signed manifest below would cover them, and it is not built.
- The app may not use third-party origins, and CI enforces this. A Playwright test records every network request during the E2E run and fails on any host other than `app.<domain>`.

## The "server can ship malicious JS" problem

In any web app with end-to-end encryption, whoever controls the server can serve a modified bundle that copies keys as they are typed or unwrapped. A web app cannot fully solve this today. We reduce the risk in layers and state the remaining risk in plain words on the security page.

1. **Reproducible builds.** These require a pinned lockfile, a pinned Node version through mise, a fixed `SOURCE_DATE_EPOCH`, no build-time randomness and sorted chunk names. `mise run verify:build` exists; CI does not yet run the build twice, and nothing is published from a tag.
2. **A published, signed manifest (not built; decided 2026-12-12 that it is not worth it yet, see GitHub issue 40, which says when to revisit and what a review found).** `dist-manifest.json` lists the SHA-256 of every file. It is signed with keyless Sigstore cosign, which records the signature in the public Rekor transparency log. The manifest is attached to the GitHub release and mirrored at `<domain>/security/releases`. Anyone can then check that the bytes served at `app.<domain>` match a signed public release.
3. **The service worker pins the bundle (the update check described here is not built; the service worker serves cached assets and offers updates only).** An open app asks for a new `sw.js` when it comes back to the foreground and every hour (at most once in five minutes), and the new version waits until the person accepts it. After the first install, the service worker serves every asset from its own cache. When an update arrives, it fetches the new manifest, checks the signature against a **release public key built into the installed service worker** (trust on first use), checks each new asset's hash, and only then activates the update. Two limits remain:
   - A malicious server can still replace `sw.js` itself, because the browser re-fetches it at least every 24 hours. The new service worker must therefore also show the user a "New version vX.Y" notice that links to the changelog, which makes a silent change visible.
   - A first install has no pin to check against.
4. **Isolate the keys.** Key material stays inside a dedicated module in `packages/crypto`, held in non-extractable WebCrypto keys where possible. Other code never sees raw keys. Trusted Types and the strict CSP block injected scripts.
5. **Follow the coming standard.** WAICT (Web Application Integrity, Consistency and Transparency), backed by Cloudflare, Mozilla, Meta and the Freedom of the Press Foundation, has a prototype behind a pref in Firefox Nightly as of May 2026. Emit a WAICT-style integrity manifest now, so we can adopt the standard when browsers ship it.
6. **Later, if users ask for it:** a small browser extension in the style of Meta's Code Verify that checks served hashes against the published manifest.

**What we say publicly:** "We cannot read your tree. Our code is public, every release is published with its fingerprint, and anyone can check that the app you load matches it. If we were forced to ship a bad version, it would have to be published and would be visible."

## Email (invites, sign-up and recovery notices)

- The email provider is **Cloudflare Email Service**, called from the Worker. It includes 3,000 emails a month and then charges $0.35 per 1,000. Code calls it through a `Mailer` interface, with a Postmark adapter ready as a fallback.
- **Emails contain no tree data.** No tree name, no person names and no message from the inviter appear in an email. The template reads: *"Someone invited you to a family tree on <Name>. Open this link to see it."* If the inviter chooses to, their display name is included, and the app warns them that email providers will see it.
- **Invite links carry no key material,** because the email provider can read every link. An invite link holds only a random token, whose hash is stored in D1. The tree key reaches the invitee in three steps:
  1. The invitee creates an account and publishes their public key.
  2. The DO notifies an online editor's device, and that device wraps the tree key to the invitee's public key.
  3. The app shows both sides a short safety code (for example, 4 words) so they can confirm it on the phone. This step is optional, but the app recommends it for "Edit" roles.
- The crypto spec owns the details of this flow. My constraint on it is that no email may contain a key.
- **Sign-up emails** send a one-time code to verify the address. Recovery notices ("A new device was added to your account") contain no content.
- The waitlist on the marketing site stores only the email address and its source. It sends one confirmation email with an unsubscribe link, and nothing else is sent until launch.

## Telemetry, error reports and feedback (pilot, brief 39)

The layers, sinks and how to switch them are in `docs/architecture/telemetry.md`. Deployment settings: `RELEASE` (the git SHA, passed by `mise run deploy:prod`), `TELEMETRY_SINKS` (`analytics-engine` in preview and production), `OTLP_ENDPOINT` and `OTLP_HEADERS` (only with the `otlp-http` sink), and the `TELEMETRY_LIMIT` rate limit (30 a minute per address). Source maps are published with the site; resolve a report's frames with `scripts/resolve-frames.mjs`.

- **Events** go to `/api/telemetry/batch` and into Workers Analytics Engine (binding `EVENTS`, dataset `tawi_events`). `packages/api-contract/src/telemetry.ts` is the allow-list, and the Worker refuses anything else. No ids, names, content or IP addresses are written. The column order is documented at `dataPoint` in `apps/api/src/handlers/telemetry.ts`.
- **Consent:** nothing is sent until the person continues past the switch at sign-up, or turns it on in Me → Privacy.
- **Feedback** goes to `/api/feedback`, limited to 5 a minute per address (`FEEDBACK_LIMIT`). Each message is stored in the D1 table `feedback`, then emailed if `SUPPORT_MAIL` and `SUPPORT_EMAIL` are set. `emailed_at` is NULL when no email went out. Read the stored messages with `wrangler d1 execute tawi-prod --env production --remote --command "SELECT * FROM feedback ORDER BY id DESC LIMIT 20"`.
- **Uptime:** nothing checks it. `smoke` checks the live app after each release.

### Feedback email

Set up on 2026-11-29 through the Cloudflare API, on the user's choice:

- Email Routing is enabled for the **`tawi.steekam.me` subdomain only**. Cloudflare added MX records (`route1`, `route2`, `route3.mx.cloudflare.net`) and an SPF TXT record on `tawi.steekam.me`. The apex `steekam.me` MX record and its mail are untouched.
- Destination address `kamauwanyee+tawi-support@gmail.com` is added to the account. Cloudflare sent it a verification email; **mail only flows after that link is clicked.**
- The Worker sends from `support@tawi.steekam.me` through the `SUPPORT_MAIL` `send_email` binding in `env.production`. Feedback is stored in D1 first, so nothing is lost before verification.

## Backups of ciphertext

Planned. Only D1 Time Travel is in place; nothing exports on a schedule.

| What | How | Retention |
|---|---|---|
| D1 | Time Travel (built in, point-in-time restore for 30 days). Also a nightly `wrangler d1 export` from a cron Worker or a GitHub Action to `connections-backups-prod` | 30 days of point-in-time restore, plus 90 days of nightly exports |
| DO op logs | A cron Worker walks the active trees each night, calls each DO's `exportSince(lastBackupSeq)` and writes NDJSON to R2 | 90 days |
| R2 blobs | Blobs are content-addressed and never overwritten. Deletes are soft: blobs move to a `trash/` prefix and are purged after 30 days by a lifecycle rule | Covered by the soft delete |
| Off-Cloudflare copy | A weekly `rclone` from the backup bucket to a second provider, such as Backblaze B2. Backups hold only ciphertext, so the second provider learns nothing | 8 weekly copies |

The device of each member also holds a full encrypted copy of the tree, which is the strongest backup we have. A restore drill runs every quarter and is a human checkpoint in the roadmap.

## Observability without logging content

- **Workers Logs are on, through a redacting logger. Cloudflare Traces are off** (they record full URLs; see `docs/architecture/telemetry.md`). The logger accepts only an allow-listed set of fields: route template, status, duration, tree id hashed with a daily salt, op count, byte size and error code. Request and response bodies are never logged, and neither are the `Authorization` header, email addresses or IP addresses beyond what Cloudflare keeps by default.
- **The DO logs** sequence numbers, op counts, connection counts and hibernation events, never envelopes.
- **Metrics:** Workers Analytics Engine with small, low-cardinality labels: sign-ups per day, sync errors by code, p95 sync latency, and the storage per tree as a histogram.
- **Client errors:** the app posts error reports to `/api/telemetry/batch`, a first-party endpoint, holding only the error type, a fingerprint, release, own file and line numbers, and the last ten screen and action names. Messages are stripped because they could include user text. The user can turn this off in Settings. No Sentry SDK is used, because it would be a third-party script.
- **Alerts:** a daily digest and threshold emails from a scheduled Worker (`apps/api/src/alerts`, runbook in `playbooks.md`), plus Cloudflare notifications on Worker error rate and spend thresholds. Set a Workers spending limit as a backstop.

## Free-plan budget for a few hundred families

Every family is now kept on the server from the day it is made, so the free plan has to carry all of them, not only the shared ones. The limits below are Cloudflare's published Workers Free limits (checked 2026-12-05 against the Workers, D1 and Durable Objects pricing pages). Daily limits reset at 00:00 UTC, and past a limit that kind of operation fails until then.

| Resource | Free limit | Where Tawi uses it |
|---|---|---|
| Worker requests | 100,000 a day | Each API call. Static assets and the service worker's cache do not count. |
| Durable Object requests | 100,000 a day | One for each socket opened, plus incoming socket messages at 20 to 1. |
| D1 rows written | 100,000 a day | Sessions, devices, `trees`, `tree_members` (rewritten by `mirror()` whenever the membership log changes), `account_vaults`. |
| D1 rows read | 5 million a day | Access checks and the tree list. |
| DO SQLite rows written | 100,000 a day, shared by all `TreeSync` objects | `log`, `envelopes`, `streams`, `wraps`. Each index counts as an extra row. |
| DO SQLite storage | 5 GB in all | The sealed envelopes of every tree. |
| D1 storage | 5 GB in all | Metadata only. |
| R2 | 10 GB, 1 million writes and 10 million reads a month | Blobs only: at most about 130 kB for each person with a photo. |

**Assumptions.** 300 families, 1.5 phones each, every family active every day (a deliberately high rate). A family holds 500 people, about 2 MB of sealed envelopes once padded. A day of use is one unlock per phone and about 20 sealed updates, because the engine batches edits for 500 ms (`flushWindow`).

**Arithmetic, per day.**

- Worker requests: 450 unlocks × about 15 calls (sign in, vault read and write, tree list, key wraps, log fetch, socket upgrade) = 6,750, about 7% of the limit.
- DO requests: 450 sockets + 300 families × 20 updates ÷ 20 = 750, under 1%.
- D1 rows written: 450 unlocks × 4 rows (session, device, vault, sign-in bookkeeping) = 1,800. The vault is written once per verified head change, not once per edit.
- DO rows written: 300 families × 20 updates × 3 rows (envelope plus its indexes) = 18,000, 18% of the limit. This is the figure to watch. Three times the usual editing still fits at 54,000.
- DO storage: 300 × 2 MB = 600 MB, 12% of 5 GB. D1 storage is a few MB.
- DO duration: sockets hibernate, so only the milliseconds spent handling a message count.

**The first upload.** A family made before this change goes up once, at the next unlock: one `trees.create` (1 `trees` row, 1 `tree_members` row, 3 rows from `mirror()`, a handful in the DO) plus its history cut into sealed 64 KB pieces, about 30 envelopes for 2 MB, so about 100 DO rows. 300 families uploading on one day add 30,000 DO rows written and about 2,400 D1 rows. Together with a normal day that stays under 100,000.

**What `mirror()` costs.** It rewrites the member list in D1 (one update, one delete, one insert per member) only when the membership log changes, never on an ordinary edit. A one-member family pays 3 rows once.

**When to move.** Past about 600 families, or when the Workers dashboard shows DO rows written above 60,000 on an ordinary day, move to the $5 Paid plan. The cost table above already assumes it.

## Cost estimate

Costs are monthly, at Cloudflare list prices as of 2026-11-28. The app has no business model (brief decision 10), so these are running costs only. The detailed breakdown is in `../architecture/stack.md`.

| Users | Workers, DO and D1 | R2 | Email | Off-site backup | **Total** |
|---|---|---|---|---|---|
| 0 (dev and preview only) | $5 (the Paid plan minimum, needed for email to arbitrary recipients and for DO limits) | $0 | $0 | $0 | **≈ $5** |
| 1k | $5 | $0 (within the free 10 GB) | $0 (within the 3k included) | ≈ $1 | **≈ $6** |
| 10k | ≈ $10–20 | ≈ $3 | ≈ $5–10 | ≈ $2 | **≈ $20–35** |
| 100k | ≈ $90–150 | ≈ $30–40 | ≈ $35–70 | ≈ $10 | **≈ $165–270** |

The domain costs about $10–15 a year. Cloudflare Access for preview is free for up to 50 users.

## Decisions needed

1. **Cloudflare Access on preview (recommended) or a public preview.** Access keeps half-built features and synthetic data away from search engines. *Recommendation: use Access.*
2. **Turnstile on the marketing waitlist: yes (recommended) or no.** Turnstile loads a Cloudflare script, but only on the marketing site, never in the app. App sign-up relies on the rate-limit binding and email verification instead. *Recommendation: yes, on the site only.*
3. **Invite safety code: required for Edit invites (recommended) or always optional.** A required code protects against a malicious server swapping in its own key during the invite, at the cost of one extra step. *Recommendation: required for Edit, optional for See, and offered as "Call them and read these 4 words".* The crypto worker should confirm this.
4. **Off-Cloudflare backup provider.** *Recommendation: Backblaze B2, about $6/TB-month, which costs nothing at launch scale.*
5. **Who holds the release signing identity.** Keyless Sigstore ties signatures to the GitHub Actions workflow identity, so control of the repo controls the signing. *Recommendation: protect the `production` environment with a required reviewer, and require 2FA plus hardware keys for repo admins.*

## Production (pilot)

Created on 2026-11-29 in the Cloudflare account "Radical Base", with wrangler run from this Mac. Pilot scope only: the workers.dev addresses are temporary, and no preview or staging resources exist yet.

| Resource | Name | Id or address |
|---|---|---|
| D1 database | `tawi-prod` (region WEUR) | `b5861eba-4220-46b2-878c-37f9d9631bc1` |
| R2 bucket | `tawi-blobs-prod` | n/a |
| Worker (app, API, `TreeSync` DO) | `tawi` | https://app.tawi.steekam.me |
| Worker (landing page, static assets only) | `tawi-site` | https://tawi.steekam.me |
| Secret | `LOG_HASH_KEY` on `tawi`, set with `wrangler secret put --env production` | value not recorded |
| Secret | `AUTH_PEPPER` on `tawi`, set (seen 2026-12-10). Password sign-ins depend on it, and Cloudflare never shows it again, so keep a copy in a password manager | value not recorded |

- **Routing:** both Workers use Cloudflare custom domains (set 2026-12-05); workers.dev is off and `preview_urls` is off. The landing page is its own Worker, not `/welcome` on the app Worker, because the app's single-page fallback would otherwise have to share one assets folder with the site.
- **Config:** `apps/api/wrangler.jsonc` `env.production` names the Worker `tawi` and points at the resources above. The dev and preview sections keep their placeholders.
- **Deploy:** `mise run deploy:prod` builds, applies D1 migrations to `tawi-prod`, then deploys `tawi` and `tawi-site`.
- **Smoke check (2026-11-29):** `/api/health` returns 200 with `{"ok":true}`. `/` returns the app HTML with a 200. The landing page returns 200, and its stylesheet and fonts load. Both Workers send CSP, HSTS, Referrer-Policy and nosniff headers.
