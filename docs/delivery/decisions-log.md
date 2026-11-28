# Delivery decisions log

Builders record here the choices they made when the docs conflicted or something blocked them. Each entry names the work package, the choice, why, and how to reverse it.

## WP-01 Monorepo scaffold (2026-11-28)

1. **Sync uses Yjs, not the record CRDT.** `repo-layout.md` and `stack.md` still describe our own CRDT. Brief decision 19 wins (decision 24). `packages/sync` depends on `yjs` 13.6.33 and keeps it behind its own interface.
2. **Package scope stays `@connections/*`.** `repo-layout.md` uses it, and brief decision 18 makes "Connections" the internal codename. The product name Tawi appears in the README, page titles and the root package name. To reverse: find and replace `@connections/` across `package.json` files, imports, `mise.toml` and `.oxlintrc.json`.
3. **API tests run in Node for now, not in workerd.** `@cloudflare/vitest-pool-workers` 0.23.0 (latest) needs Vitest 4, and the stack pins Vitest 5.1.2. The health test calls the Hono app with `app.request()`. WP-07 must either pin Vitest 4 in `apps/api` only or wait for a pool-workers release that supports Vitest 5.
4. **Libraries have no build step.** Each package in `packages/` exports `./src/index.ts`. Vite, wrangler and Vitest compile it directly. Add a build only if something outside the monorepo needs to consume a package.
5. **Lint ignores live in `.oxlintignore`.** The `lint` task runs `oxlint --ignore-path=.oxlintignore .`. The ignore file skips `**/lint-fixtures/**`, and `apps/api/test/lint-rules.test.ts` lints the fixture with `--no-ignore` and expects `no-restricted-imports` to fail it. Patterns in `.oxlintrc.json` `ignorePatterns` cannot be bypassed that way, so do not move the fixture ignore there.
6. **`apps/api` blocks all of `@connections/crypto`.** WP-02 has not defined which modules hold keys yet. If the API later needs non-secret helpers (for example, envelope header parsing), export them from a separate subpath and narrow the rule in `.oxlintrc.json`.
7. **`@cloudflare/workers-types` is pinned to 5.20261127.1.** pnpm's minimum release age (one day) blocks the newest daily build, and wrangler 4.169.0 needs at least this version. Bump it with wrangler.
8. **`apps/api` loads both Workers and Node types.** Tests need Node (`node:child_process`), and the Worker needs `Fetcher`. The two `URL` types conflict, so API tests must not pass a WHATWG `URL` to Node APIs. If this gets in the way, split a `test/tsconfig.json`.
9. **Placeholders for later packages.** `scripts/build-manifest.mjs` hashes `apps/app/dist` into `dist-manifest.json` without signing (WP-17 finishes it). `scripts/verify-build.mjs` exits with an error until WP-17. The e2e smoke test uses Playwright's `request` fixture only, so CI installs no browsers yet; WP-10 or WP-15 add the WebKit and Chromium projects and `playwright install --with-deps`. `ci.yml` has no bundle-size check yet because `main` has no baseline. `deploy.yml` and `release.yml` belong to WP-18 and WP-17.
10. **Wrangler telemetry is off.** `mise.toml` sets `WRANGLER_SEND_METRICS=false`, in keeping with the no-third-party-requests rule.
