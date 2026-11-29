# Delivery decisions log

Builders record here the choices they made when the docs conflicted or something blocked them. Each entry names the work package, the choice, why, and how to reverse it.

## WP-01 Monorepo scaffold (2026-11-28)

1. **Sync uses Yjs, not the record CRDT.** `repo-layout.md` and `stack.md` still describe our own CRDT. Brief decision 19 wins (decision 24). `packages/sync` depends on `yjs` 13.6.33 and keeps it behind its own interface.
2. **Package scope stays `@tawi/*`.** `repo-layout.md` uses it, and brief decision 18 makes "Connections" the internal codename. The product name Tawi appears in the README, page titles and the root package name. To reverse: find and replace `@tawi/` across `package.json` files, imports, `mise.toml` and `.oxlintrc.json`.
3. **API tests run in Node for now, not in workerd.** `@cloudflare/vitest-pool-workers` 0.23.0 (latest) needs Vitest 4, and the stack pins Vitest 5.1.2. The health test calls the Hono app with `app.request()`. WP-07 must either pin Vitest 4 in `apps/api` only or wait for a pool-workers release that supports Vitest 5.
4. **Libraries have no build step.** Each package in `packages/` exports `./src/index.ts`. Vite, wrangler and Vitest compile it directly. Add a build only if something outside the monorepo needs to consume a package.
5. **Lint ignores live in `.oxlintignore`.** The `lint` task runs `oxlint --ignore-path=.oxlintignore .`. The ignore file skips `**/lint-fixtures/**`, and `apps/api/test/lint-rules.test.ts` lints the fixture with `--no-ignore` and expects `no-restricted-imports` to fail it. Patterns in `.oxlintrc.json` `ignorePatterns` cannot be bypassed that way, so do not move the fixture ignore there.
6. **`apps/api` blocks all of `@tawi/crypto`.** WP-02 has not defined which modules hold keys yet. If the API later needs non-secret helpers (for example, envelope header parsing), export them from a separate subpath and narrow the rule in `.oxlintrc.json`.
7. **`@cloudflare/workers-types` is pinned to 5.20261127.1.** pnpm's minimum release age (one day) blocks the newest daily build, and wrangler 4.169.0 needs at least this version. Bump it with wrangler.
8. **`apps/api` loads both Workers and Node types.** Tests need Node (`node:child_process`), and the Worker needs `Fetcher`. The two `URL` types conflict, so API tests must not pass a WHATWG `URL` to Node APIs. If this gets in the way, split a `test/tsconfig.json`.
9. **Placeholders for later packages.** `scripts/build-manifest.mjs` hashes `apps/app/dist` into `dist-manifest.json` without signing (WP-17 finishes it). `scripts/verify-build.mjs` exits with an error until WP-17. The e2e smoke test uses Playwright's `request` fixture only, so CI installs no browsers yet; WP-10 or WP-15 add the WebKit and Chromium projects and `playwright install --with-deps`. `ci.yml` has no bundle-size check yet because `main` has no baseline. `deploy.yml` and `release.yml` belong to WP-18 and WP-17.
10. **Wrangler telemetry is off.** `mise.toml` sets `WRANGLER_SEND_METRICS=false`, in keeping with the no-third-party-requests rule.

## WP-07 API skeleton (2026-11-29)

1. **Effect replaces Hono and Kysely** (brief 26). `@tawi/api-contract` defines the HTTP API with `effect/http-api`; `apps/api` implements it and queries D1 through `@effect/sql-d1`. `effect/http`, `effect/http-api` and `effect/sql` are marked unstable, so `effect` and `@effect/sql-d1` are pinned to 4.1.7. Upgrade them together.
2. **Two thin adapters stay outside Effect.** `makeApp` sends every path outside `/api/` and `/sync/` straight to the `ASSETS` binding and only adds headers, because the assets need no routing or decoding. `TreeSync` is a plain `DurableObject` class; WP-09 chooses how to run Effect inside it. The sync socket is an `HttpRouter` route, not part of `Api`, because it upgrades the connection.
3. **API tests now run in workerd** with `@cloudflare/vitest-plugin` 1.10.0, which supports Vitest 5. This replaces WP-01 notes 3 and 8: `test/worker` uses Workers types, and `test/node` (config and lint checks) has its own `tsconfig.json`.
4. **The D1 schema follows `data-schema.md` §3.1**, not the table list in `deployment.md`. So `0001_init.sql` has no `email_identities`, `same_person_proposals` or `waitlist` table. WP-08 adds email storage if it keeps email verification; WP-27 adds the waitlist.
5. **R2 keys and padding follow `data-schema.md`:** `blob/<treeId>/<blobId>` and Padmé sizes, not `deployment.md`'s `t/<treeId>/b/<id>` and fixed buckets. Uploads stream through the Worker (25 MB cap) and never overwrite. A client that gets 409 for a new upload should pick a new blob id.
6. **CSP uses `connect-src 'self'`** without a `wss://` host. CSP Level 3 `'self'` covers `wss:` on the same host, so one header value works in every environment.
7. **Workers invocation logs and traces are off.** `deployment.md` turns traces on, but both record full URLs, which hold tree ids. Only the redacting logger writes logs. To reverse: change `observability` in `wrangler.jsonc`.
8. **The contract authenticates with a bearer token**, as `data-schema.md` describes. The roadmap's WP-08 asks for HttpOnly cookies instead. WP-08 must choose before it implements `Authentication` and `SyncGate`; cookies would also solve WebSocket authentication but need CSRF protection.
9. **Rate limits are keyed by client IP only** (`AUTH_LIMIT` 10 a minute, `API_LIMIT` 300 a minute). Per-account and per-tree limits and quotas are not built.
10. **No real resource ids exist.** Domains are `*.example.invalid` and D1 ids are zeros. WP-18 must also run `wrangler secret put LOG_HASH_KEY` for preview and production; without it, blob uploads fail after the object is stored. The `db:migrate:*` mise tasks now name the `DB` binding.
11. **Tree access checks direct membership only.** WP-14 adds `tree_group_grants`.
12. **Lint is stricter:** `apps/api` may not call any `console` method outside the two marked lines in `src/log.ts`, and `packages/api-contract` may not import server-only modules or `@tawi/crypto`.
13. **A truncated upload makes workerd print `Network connection lost`** from inside the runtime. The request still gets a 400, nothing is stored, and the message holds no content.
