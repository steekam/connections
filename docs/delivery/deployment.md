# Deployment

How production is set up and the constraints behind it. The commands are in `playbooks.md`. `apps/api/wrangler.jsonc` is the authority for bindings, limits and names.

## Environments

| Env | Address | State |
|---|---|---|
| dev | Vite, proxied to `wrangler dev` on `localhost:8787` | Local data in `.wrangler/state` |
| preview | none | Configured with placeholder ids; no resources exist. When built, put Cloudflare Access in front |
| production | https://app.tawi.steekam.me and https://tawi.steekam.me | Live since 2026-11-29, deployed from a Mac, not from Actions |

Production never gets seed data. Preview must never get real data.

## Production resources

They live in the Cloudflare account "Radical Base".

| Resource | Name |
|---|---|
| Worker: app, API and the `TreeSync` Durable Object | `tawi` |
| Worker: landing page, static files only | `tawi-site` |
| D1 | `tawi-prod` (WEUR) |
| R2 | `tawi-blobs-prod` |
| Secrets on `tawi` | `LOG_HASH_KEY`, `AUTH_PEPPER`, `CF_API_TOKEN`, `CF_ACCOUNT_ID` |

- **Cloudflare never shows a secret again**, so keep a copy of `AUTH_PEPPER` and `LOG_HASH_KEY`. Without the pepper every password sign-in breaks.
- **App and site are separate Workers**, because the app's single-page fallback would otherwise share an assets folder with the site. They share no cookies.
- **Never rename the Durable Object class.** Add classes with a new `migrations` tag.
- **Blob keys** are `blob/<treeId>/<blobId>`, padded, never overwritten.

## Database migrations

`apps/api/migrations/` is the authority for table shapes.

- A migration must be safe to run before the code that needs it: add first, remove later.
- Never edit one that production has run.
- Bookmark D1 Time Travel before applying one (`playbooks.md`).

## Security headers

`apps/api/src/http/security-headers.ts` holds the app's headers, `apps/app/public/_headers` repeats them for static files, and a test keeps them equal.

- `'wasm-unsafe-eval'` is there for libsodium. It does not allow JavaScript `eval`.
- No inline script or style, and no other origin. An e2e test fails on any request to another host.
- `connect-src 'self'` covers `wss:` on the same host.
- `no-transform` on the app's HTML stops Cloudflare adding its own scripts. The site does not set it, so Cloudflare compresses the site and adds a script that the site's CSP blocks.
- The microphone stays off until voice entry ships.

## A server can ship malicious JavaScript

Whoever controls the server of a browser app can serve a changed bundle that copies keys. No web app fully solves this. What we have and what we do not:

| Layer | State |
|---|---|
| Strict CSP, Trusted Types, no third-party code | Built |
| The service worker serves the installed bundle from its own cache; a new version waits until the person accepts it | Built |
| `dist-manifest.json` lists every file's hash, and `smoke` compares the live files with it | Built, not signed |
| Subresource Integrity, reproducible builds (`verify:build` is a stub), a signed public manifest, and a service worker that refuses a mismatch | **Not built.** Decided 2026-12-12 that it is not worth it yet; #40 says when to revisit |

Limits that would remain even then: a malicious server can replace `sw.js` itself, and a first install has nothing to compare with. Watch WAICT, the browser standard for this.

Until the last row exists, do not claim in public that anyone can check the app they load against a published release.

## Email

- **Feedback and alerts** go through Email Routing's `send_email` binding (`SUPPORT_MAIL`) from `support@tawi.steekam.me`. Routing is on for `tawi.steekam.me` only; `steekam.me` mail is untouched. The destination address must be verified once in the dashboard.
- **People get no email.** `apps/api/src/notices.ts` records that a notice was due. A provider (Cloudflare Email Service needs the paid plan) is still to be set up.
- An email must never contain tree data, names from a tree or key material, because the provider can read it.

Read stored feedback:

```
wrangler d1 execute tawi-prod --env production --remote --command "SELECT * FROM feedback ORDER BY id DESC LIMIT 20"
```

## Logging

`apps/api/src/log.ts` accepts only allow-listed fields: route template, status, duration, a salted hash of the tree id, counts, sizes and error codes. It never writes bodies, addresses or credentials. Workers invocation logs and traces stay off, because both record full URLs, which hold tree ids. See `../architecture/telemetry.md`.

`RELEASE` stamps every server record with the git commit. `deploy:prod` passes it. **`deploy:app`, and so `release`, does not**, so those deploys report `dev` or `unknown`.

## Backups

Only D1 Time Travel exists (30 days). **Durable Objects, which hold every family's records, and R2 have no backup.** Each member's phone also holds a full encrypted copy, and people can save a backup file.

Planned, all ciphertext: nightly D1 exports, a nightly export of each tree's envelopes to R2, a weekly copy to Backblaze B2, and a restore drill.

## Free-plan budget

Daily limits reset at 00:00 UTC, and past one that kind of operation fails until then. Alerts warn at 60% (`apps/api/src/alerts/config.ts`).

Estimate for 300 families, all active every day, 20 updates each: Durable Object rows written reach 18% of the daily limit, Worker requests 7%, storage 12% of 5 GB. Durable Object rows are the number to watch. One family's first upload writes about 100 rows.

Move to the $5 plan past about 600 families, when rows written pass 60,000 on an ordinary day, or when people must get email. Prices and the cost of moving accounts are in `../product/costs-2026-12.md`.
