# Deployment

## Decision

- **Environments:** three environments, `dev`, `preview` and `prod`, on **one Cloudflare account**. Each environment has its own D1 database, its own R2 buckets and its own Durable Object namespace, set as Wrangler environments.
- **Workers:** two Workers. `connections-app` serves the PWA, the API and the DOs on one origin. `connections-site` serves the Astro marketing site.
- **No third-party scripts in the app:** the app loads nothing from any other origin.
- **Code integrity:** every release is a reproducible build whose hash manifest is signed and published. The service worker refuses to activate an update whose hashes do not match that signed manifest.

## Environments

| Env | URL | Data | Deployed by | Who uses it |
|---|---|---|---|---|
| dev | `localhost:5173`, proxied to `wrangler dev` on `:8787` | Local Miniflare D1, R2 and DO stored in `.wrangler/state` | Developers and agents | Agents running overnight |
| preview | `preview.app.<domain>`, plus per-PR preview URLs | Separate D1 and R2, filled only with synthetic seed data | `deploy.yml` on push to `main` or on the `preview` label | Human checkpoints, Playwright walkthrough recordings |
| prod | `app.<domain>` | Real ciphertext | `release.yml` on a `v*` tag, with a required reviewer | Families |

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

```jsonc
{
  "name": "connections-app",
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
| `TreeSync` | tree id | An `ops` table (seq, client_id, hlc, envelope as a BLOB), a `snapshots` pointer table pointing at R2 keys, and `members_cache` | Accepts encrypted ops from members who are authorised (the Worker checks membership in D1 and passes a signed capability), gives each op a sequence number, stores it, broadcasts it over hibernated WebSockets, and serves `since(seq)` to clients catching up. A client uploads a snapshot to R2 after it compacts, and the DO then prunes the ops older than that snapshot. **It never decrypts anything** |

If groups or presence need more DO classes later, add them with new `migrations` tags. Never rename a class; use `renamed_classes` if a rename is unavoidable.

### D1, which stores metadata only

These are the tables in migration `0001_init.sql`:

- `accounts`: id, created_at, auth_kind, public keys (identity and exchange), and a wrapped key bundle (ciphertext).
- `credentials`: passkey credential id, public key and counter, or an OPAQUE registration record.
- `email_identities`: account_id, the email address, verified_at. **The plaintext email is kept separate from the account row**, so it can be deleted on request without breaking the account.
- `trees`: id, owner_account_id, created_at, and the current key epoch.
- `memberships`: tree_id, account_id, role (owner, editor, viewer), the wrapped tree key for this epoch (ciphertext), and added_by.
- `invites`: id, tree_id, a hash of the token, role, expires_at, accepted_by. An invite holds no key material (see Email below).
- `same_person_proposals`: id, from_tree, to_tree, proposer, status, and an envelope encrypted to editors of the target tree (brief decision 9).
- `blobs`: r2_key, tree_id, size, created_at.
- `waitlist`: email, created_at, source. This table belongs to the site and is kept apart from the app tables.
- `sessions`: id, account_id, expires_at, device label (ciphertext).

Migrations are plain SQL files in `apps/api/migrations/NNNN_name.sql` and are applied with `wrangler d1 migrations apply`. The rules:

- Every migration must be safe to run before the code that uses it is deployed: expand first, then contract.
- CI applies every migration to an empty local D1 database and runs the API tests.
- Before applying a migration in prod, release.yml records a D1 Time Travel bookmark so the database can be restored to that point.

### R2

| Bucket | Contents | Key format |
|---|---|---|
| `connections-blobs-{env}` | Encrypted photos and encrypted snapshots | `t/<treeId>/b/<random-id>` for photos and `t/<treeId>/s/<seq>` for snapshots. Keys hold no names or meaning |
| `connections-backups-prod` | Nightly exports of D1 and the DO op logs (see Backups) | `d1/<date>.sql.gz` and `do/<treeId>/<date>.ndjson.gz` |

Uploads use short-lived URLs signed by the Worker, or stream through the Worker with a 25 MB cap. Each blob is padded to a size bucket (64 KB, 256 KB, 1 MB, 4 MB…) so its size reveals less about what it is.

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
- **Subresource Integrity:** `vite-plugin-sri3` adds an `integrity` attribute to every script and stylesheet in `index.html`. Dynamic imports are covered by the signed manifest that the service worker checks, because browsers do not apply SRI to `import()`.
- The app may not use third-party origins, and CI enforces this. A Playwright test records every network request during the E2E run and fails on any host other than `app.<domain>`.

## The "server can ship malicious JS" problem

In any web app with end-to-end encryption, whoever controls the server can serve a modified bundle that copies keys as they are typed or unwrapped. A web app cannot fully solve this today. We reduce the risk in layers and state the remaining risk in plain words on the security page.

1. **Reproducible builds.** These require a pinned lockfile, a pinned Node version through mise, a fixed `SOURCE_DATE_EPOCH`, no build-time randomness and sorted chunk names. `mise run verify:build` rebuilds the app from a git tag and must produce byte-identical `dist/`. CI runs the build twice and compares the results on every release.
2. **A published, signed manifest.** `dist-manifest.json` lists the SHA-256 of every file. It is signed with keyless Sigstore cosign, which records the signature in the public Rekor transparency log. The manifest is attached to the GitHub release and mirrored at `<domain>/security/releases`. Anyone can then check that the bytes served at `app.<domain>` match a signed public release.
3. **The service worker pins the bundle.** After the first install, the service worker serves every asset from its own cache. When an update arrives, it fetches the new manifest, checks the signature against a **release public key built into the installed service worker** (trust on first use), checks each new asset's hash, and only then activates the update. Two limits remain:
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

- **Events** go to `/api/telemetry` and into Workers Analytics Engine (binding `EVENTS`, dataset `tawi_events`). `packages/api-contract/src/telemetry.ts` is the allow-list, and the Worker refuses anything else. No ids, names, content or IP addresses are written. The column order is documented at `dataPoint` in `apps/api/src/handlers/telemetry.ts`.
- **Consent:** nothing is sent until the person continues past the switch at sign-up, or turns it on in Me → Privacy.
- **Feedback** goes to `/api/feedback`, limited to 5 a minute per address (`FEEDBACK_LIMIT`). Each message is stored in the D1 table `feedback`, then emailed if `SUPPORT_MAIL` and `SUPPORT_EMAIL` are set. `emailed_at` is NULL when no email went out. Read the stored messages with `wrangler d1 execute tawi-prod --env production --remote --command "SELECT * FROM feedback ORDER BY id DESC LIMIT 20"`.
- **Uptime:** `.github/workflows/uptime.yml` checks the app, the API and the landing page daily.

### Feedback email: not set up yet

Checked on 2026-11-29. Nothing on the Cloudflare account was changed.

- Email Routing on `steekam.me` is off (`enabled: false`, `unconfigured`), and the account has no destination addresses.
- The zone already has an MX record: public DNS answers `10 _dc-mx.f1e994188ee1.steekam.me`, which resolves to `34.67.25.108`. Cloudflare makes up such a name when an MX record points at a proxied hostname.
- Enabling Email Routing needs the MX records `route1`, `route2` and `route3.mx.cloudflare.net` in place of that one, plus an SPF and a DKIM TXT record. Brief 39 says to ask first, so it waits for the owner.
- The zone has no SPF or DMARC record today.

Once the owner agrees that nothing receives mail through the old MX record:

1. In the Cloudflare dashboard, open steekam.me → Email → Email Routing, delete the old MX record and enable routing.
2. Add the `SUPPORT_EMAIL` address as a destination (`wrangler email routing addresses create <address>`) and click the link Cloudflare sends it.
3. Uncomment `send_email` in `env.production` of `apps/api/wrangler.jsonc`, then deploy.

Before the next deploy, also apply migration `0004_feedback.sql` (`mise run deploy:prod` does it). If the deploy says Analytics Engine is not enabled, enable it once in the dashboard under Workers → Analytics Engine.

## Backups of ciphertext

| What | How | Retention |
|---|---|---|
| D1 | Time Travel (built in, point-in-time restore for 30 days). Also a nightly `wrangler d1 export` from a cron Worker or a GitHub Action to `connections-backups-prod` | 30 days of point-in-time restore, plus 90 days of nightly exports |
| DO op logs | A cron Worker walks the active trees each night, calls each DO's `exportSince(lastBackupSeq)` and writes NDJSON to R2 | 90 days |
| R2 blobs | Blobs are content-addressed and never overwritten. Deletes are soft: blobs move to a `trash/` prefix and are purged after 30 days by a lifecycle rule | Covered by the soft delete |
| Off-Cloudflare copy | A weekly `rclone` from the backup bucket to a second provider, such as Backblaze B2. Backups hold only ciphertext, so the second provider learns nothing | 8 weekly copies |

The device of each member also holds a full encrypted copy of the tree, which is the strongest backup we have. A restore drill runs every quarter and is a human checkpoint in the roadmap.

## Observability without logging content

- **Workers Logs and Traces are on, through a redacting logger.** The logger accepts only an allow-listed set of fields: route template, status, duration, tree id hashed with a daily salt, op count, byte size and error code. Request and response bodies are never logged, and neither are the `Authorization` header, email addresses or IP addresses beyond what Cloudflare keeps by default.
- **The DO logs** sequence numbers, op counts, connection counts and hibernation events, never envelopes.
- **Metrics:** Workers Analytics Engine with small, low-cardinality labels: sign-ups per day, sync errors by code, p95 sync latency, and the storage per tree as a histogram.
- **Client errors:** the app posts error reports to `/api/telemetry`, a first-party endpoint, holding only the error code, app version and stack with file and line numbers. Messages are stripped because they could include user text. The user can turn this off in Settings. No Sentry SDK is used, because it would be a third-party script.
- **Alerts:** Cloudflare notifications on Worker error rate and spend thresholds. Set a Workers spending limit as a backstop.

## Cost estimate

Costs are monthly, at Cloudflare list prices as of 2026-11-28. The app has no business model (brief decision 10), so these are running costs only. The detailed breakdown is in `stack.md`.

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
| Worker (app, API, `TreeSync` DO) | `tawi` | https://tawi.steekam.workers.dev |
| Worker (landing page, static assets only) | `tawi-site` | https://tawi-site.steekam.workers.dev |
| Secret | `LOG_HASH_KEY` on `tawi`, set with `wrangler secret put --env production` | value not recorded |
| Secret | `AUTH_PEPPER` on `tawi`, **not yet set**: run `wrangler secret put AUTH_PEPPER --env production` before the next deploy | not set |

- **Routing:** no custom domain yet, so both Workers run on workers.dev and `preview_urls` is off. The landing page is its own Worker, not `/welcome` on the app Worker, because the app's single-page fallback would otherwise have to share one assets folder with the site.
- **Config:** `apps/api/wrangler.jsonc` `env.production` names the Worker `tawi` and points at the resources above. The dev and preview sections keep their placeholders.
- **Deploy:** `mise run deploy:prod` builds, applies D1 migrations to `tawi-prod`, then deploys `tawi` and `tawi-site`.
- **Smoke check (2026-11-29):** `/api/health` returns 200 with `{"ok":true}`. `/` returns the app HTML with a 200. The landing page returns 200, and its stylesheet and fonts load. Both Workers send CSP, HSTS, Referrer-Policy and nosniff headers.
