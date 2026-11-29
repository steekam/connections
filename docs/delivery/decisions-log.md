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

## WP-02 Crypto core (2026-11-29)

Byte layouts are in `packages/crypto/FORMATS.md`. To reverse a format choice, add a new version
byte and keep the old reader.

**Differences from the specs**

1. **Formats are a fixed binary layout, not CBOR** (`crypto-design.md` §3, `data-schema.md` §2.3). This keeps one encoding per value and no CBOR dependency in the audited code.
2. **The envelope header has a `counter`** (per kind, stream and device) and a zero `flags` byte. The counter lets a receiver reject replayed and reordered envelopes. WP-06 and WP-09 must persist it.
3. **The crypto package does not compress snapshots.** The envelope body is opaque; WP-06 deflates snapshots before sealing.
4. **The key bundle uses `kdf(UMK, 4, "bundle__")`**, not the UMK itself, so each use of the UMK has its own key.
5. **Invite links are `#1.<inviteId>.<secret>`** (`1c.` with a spoken code), so the format can change later. The binding MAC also covers the invitee's account id.
6. **Documents store the blob key sealed under the tree key** (`sealBlobKey`), not raw. `MediaAsset` holds that sealed value.
7. **`unwrapTreeKey` requires a tree-key commitment.** A sealed box is anonymous, so without it a server could hand a member a key it knows. **WP-08 and WP-14 must put the commitment in the `MemberAdded` and `KeyRotated` log events**, which `data-schema.md` §3.1 does not yet mention.
8. **The safety code carries about 40 bits, not 60** (`crypto-design.md` §4). 60 bits do not fit in the 12 digits the same sentence asks for. The reviewer should pick one.
9. **Function names differ from the roadmap**: `derivePasswordUnlock` for `deriveFromPhrase`, `sealEnvelope` and `openEnvelope` for `seal` and `open`.

**Choices**

10. **Shamir uses `shamir-secret-sharing` 0.0.4** (Privy, Apache-2.0, no dependencies, pinned). Its README links audits by Cure53 and Zellic. Nobody here has read those reports yet; `crypto-design.md` §1 asks for that before adoption. Its last npm release was in early 2025.
11. **The recovery kit is 24 BIP39 English words plus a QR code**, and accepts four-letter prefixes. The kit also keys backups (brief 25).
12. **`crypto` is plain TypeScript, no Effect** (brief 26). Secret keys are opaque handles; callers never get the bytes. Values that must leave the device (recovery words, invite fragment, auth keys, invite proof) are returned on purpose.

**Not done**

13. **Argon2id is not benchmarked on a low-end Android phone** (roadmap WP-02 asks for under 1.5 s). On an M-series Mac in Node, 64 MiB with 3 passes takes about 190 ms. Test on real devices before WP-08 ships.
14. **Group keys (`crypto-design.md` §10) and sealed same-person references (§8) are not implemented.** They belong to later packages. The `ref` subkey is reserved.
15. **`apps/api` still cannot import any of `@tawi/crypto`.** `@tawi/crypto/wire` is server-safe. WP-07 or WP-09 should narrow the rule in `.oxlintrc.json` when the Worker needs it.

**Design gaps for the crypto review**

16. **A malicious server can forge a whole trusted-relative recovery.** It knows the request's public key, and sealed boxes are anonymous, so it can send shares of a secret it chose, with matching wrapped keys and identity keys. Suggested fix for WP-11: after recovery, show the safety code and have a trustee confirm it matches the one they already hold.
17. **A 6-digit spoken code does not resist offline guessing** by someone who holds both the link and the sealed payload: 10^6 Argon2id runs at about 80 ms each is roughly a day on one core.
