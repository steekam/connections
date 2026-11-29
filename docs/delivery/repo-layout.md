# Repository layout

## Decision

The repo is a **pnpm workspaces monorepo**, with Node 24 pinned by mise, lint by oxlint and format by oxfmt. These are the conventions the user already follows in `nova-takehome-fresh`, `maiven-takehome` and `my-blog-astro-port`. Those repos use pnpm workspaces with `apps/*` and `packages/*`, `mise.toml` with `node = "24"`, oxlint and oxfmt with a 100-column width, no semicolons and single quotes, and a GitHub Actions `ci.yml`. Bun appears only in `bun-playground`, a scratch project, so we do not use Bun.

## Tree

```
connections/
├─ mise.toml                 # tools and tasks (below)
├─ package.json              # root scripts call mise tasks; devDeps: oxlint, oxfmt, typescript
├─ pnpm-workspace.yaml       # apps/*, packages/*
├─ tsconfig.base.json        # strict, moduleResolution bundler, verbatimModuleSyntax
├─ .oxlintrc.json  .oxfmtrc.json  .editorconfig
├─ .github/workflows/ci.yml  deploy.yml  release.yml
├─ docs/                     # specs (this folder)
├─ apps/
│  ├─ app/                   # @tawi/app   React + Vite PWA
│  ├─ api/                   # @tawi/api   Worker: Hono API, Durable Objects, static assets of app
│  └─ site/                  # @tawi/site  Astro marketing site + waitlist form
├─ packages/
│  ├─ crypto/                # @tawi/crypto      libsodium wrapper, key hierarchy, envelopes
│  ├─ domain/                # @tawi/domain      types, validation, relationship calc, name search
│  ├─ sync/                  # @tawi/sync        record CRDT, op log, client + protocol types
│  └─ print-templates/       # @tawi/print-templates  react-pdf templates + layout reuse
├─ e2e/                      # Playwright tests, fixtures, walkthrough scripts
├─ videos/                   # HyperFrames projects for explainer videos
└─ scripts/                  # build-manifest, verify-build, seed fixtures
```

The brief names seven packages. Three of them (`app`, `api`, `site`) can be deployed, so they live in `apps/`. The other four are libraries in `packages/`.

## What each package owns

| Package | Owns | Depends on | Must not depend on |
|---|---|---|---|
| `crypto` | Key generation, derivation (Argon2id), the envelope format (XChaCha20-Poly1305 with a versioned header), wrapping tree keys for members (sealed boxes and `crypto_kx`), signatures, the recovery-kit encoding, and constant-time comparison helpers | libsodium-wrappers-sumo | DOM, React, network |
| `domain` | Types for Person, Partnership, ParentLink, Suggestion and SamePersonLink. Partial dates. Valibot schemas. The relationship finder (kinship path and naming). Name normalisation and the search index builder | — | crypto, network |
| `sync` | Hybrid logical clock, per-field last-writer-wins merge, the op log, snapshot compaction, and the wire protocol types shared by the client and the DO. A `SyncClient` that persists ops to Dexie and talks WebSocket | domain, crypto | React |
| `print-templates` | Wall chart, flipbook and the recovery-kit PDF. Templates are pure functions from domain data to a react-pdf document | domain, @react-pdf/renderer | app internals |
| `app` | Screens, the service worker, the Dexie schema, the tree renderer, PWA install, and the unlock flow | everything above | — |
| `api` | The Hono router (auth, accounts, trees, membership, invites, blobs, same-person link proposals as opaque envelopes, waitlist), the `TreeSync` DO class, D1 migrations, and serving the app's static assets | sync (protocol types only), domain (schemas only) | crypto key material, because the API never decrypts |
| `site` | Marketing pages, the waitlist form that posts to `api`, and docs pages for security and verification | — | app |

The `api` package must not import key-handling code from `@tawi/crypto`. An oxlint `no-restricted-imports` rule enforces this, so a future change cannot quietly decrypt anything on the server.

## mise.toml

```toml
[tools]
node = "24"
pnpm = "12.23.0"

[settings]
idiomatic_version_file_enable_tools = ["node"]

[tasks.install]
run = "pnpm install --frozen-lockfile"

[tasks.dev]
description = "App (Vite) + API (wrangler dev with local D1/R2/DO)"
run = "pnpm --parallel --filter @tawi/app --filter @tawi/api dev"

[tasks."dev:site"]
run = "pnpm --filter @tawi/site dev"

[tasks.lint]
run = "oxlint ."

[tasks.format]
run = "oxfmt"

[tasks."format:check"]
run = "oxfmt --check"

[tasks.typecheck]
run = "pnpm -r typecheck"

[tasks.test]
description = "Unit + property + worker tests"
run = "pnpm -r test"

[tasks."test:vectors"]
run = "pnpm --filter @tawi/crypto test -- vectors"

[tasks."test:e2e"]
depends = ["build"]
run = "pnpm --filter e2e exec playwright test"

[tasks.build]
run = "pnpm -r build && node scripts/build-manifest.mjs"

[tasks."verify:build"]
description = "Rebuild from clean and compare asset hashes with the published manifest"
run = "node scripts/verify-build.mjs"

[tasks."db:migrate:local"]
run = "pnpm --filter @tawi/api exec wrangler d1 migrations apply connections --local"

[tasks."db:migrate:preview"]
run = "pnpm --filter @tawi/api exec wrangler d1 migrations apply connections --env preview --remote"

[tasks."db:migrate:prod"]
run = "pnpm --filter @tawi/api exec wrangler d1 migrations apply connections --env production --remote"

[tasks."video:walkthroughs"]
depends = ["build"]
run = "pnpm --filter e2e exec playwright test --project=walkthrough"

[tasks.ci]
depends = ["format:check", "lint", "typecheck", "test", "test:e2e"]
```

The root `package.json` scripts are thin aliases, such as `"test": "mise run test"`, so `pnpm test` also works.

## Lint and format

- Copy `.oxfmtrc.json` from `nova-takehome-fresh`: printWidth 100, no semicolons, single quotes, trailing commas.
- oxlint uses the plugins `eslint`, `typescript`, `unicorn`, `oxc`, `import` and `react`, with `correctness` set to error. It adds these rules:
  - `no-restricted-imports` in `apps/api`, blocking the crypto key modules.
  - `no-restricted-globals` in `apps/app`, blocking `eval` and `Function`.
  - A ban on `console.log` in `apps/api`, so logging goes through the redacting logger (see `deployment.md`).
- There are no pre-commit hooks at the start. CI is the gate. Add husky and lint-staged later if agents keep pushing unformatted code.

## CI (GitHub Actions)

**`ci.yml`** runs on pull requests and pushes to `main`. A change that touches only `docs/` or Markdown files skips it.

1. `plan` reads the changed files. A pull request runs the packages changed since `origin/main` and their dependents. A change outside `apps/`, `packages/`, `e2e/` and `docs/` (root config, lockfile, scripts), or a push to `main`, runs everything.
2. The fast gate runs in parallel: `format:check` with `lint`, `typecheck`, and unit tests. Each job uses `.github/actions/setup`, which installs the mise tools and the workspace from a pnpm store cached on the lockfile.
3. `build` runs once and uploads `apps/app/dist`, `apps/api/dist` and `dist-manifest.json`. The bundle-size check runs after it: fail if the app's first-load JS, not counting libsodium WASM, grows more than 10% over the size recorded on `main`. The landing site builds with `build:site` on `main` and when `apps/site/` changes.
4. `e2e` waits for the fast gate and the build, and runs only when `apps/`, `packages/` or `e2e/` changed. It downloads the build output rather than rebuilding. Pull requests run Chromium. `main` runs Chromium and WebKit in separate jobs. The Playwright browser is cached per Flashwright version. The report is uploaded when a test fails.

**`perf.yml`** runs `mise run test:perf` nightly and on pushes to `main`. The finder perf test, the village test and the search benchmarks run there, one package at a time, with their thresholds unchanged.

**`deploy.yml`** runs on push to `main` and on PR labels:

- PRs labelled `preview` deploy to the preview environment, using a Worker preview version and its preview URL.
- Pushes to `main` deploy to **preview**.
- **prod** deploys only from `release.yml`.

**`release.yml`** runs when a `v*` tag is pushed:

1. Build in a pinned container image.
2. Run `verify:build` twice in separate jobs and compare the hashes, to prove the build is reproducible.
3. Sign `dist-manifest.json` with Sigstore cosign, using keyless GitHub OIDC.
4. Attach the manifest and signature to the GitHub release.
5. Run `wrangler deploy --env production`.
6. Run D1 migrations. Migrations must be backwards-compatible: expand first, contract in a later release.

Secrets are `CLOUDFLARE_API_TOKEN`, scoped to Workers, D1 and R2 on one account, and `CLOUDFLARE_ACCOUNT_ID`. Both are stored per GitHub environment, and the `production` environment requires a reviewer.

## Test strategy

| Layer | What | Tool | Where |
|---|---|---|---|
| Crypto vectors | Fixed vectors for each primitive: our envelope format, key wrapping, Argon2id parameters and the recovery-kit encoding. The vectors are generated once with libsodium's reference CLI or PyNaCl and checked in as JSON. Any change to the format needs a new version byte and new vectors | Vitest | `packages/crypto/test/vectors/*.json` |
| Crypto properties | `decrypt(encrypt(x)) == x`. Flipping any one bit makes decryption fail. A wrong key fails. Wrapping and unwrapping round-trips for N members | fast-check | `packages/crypto` |
| Relationship finder | Properties checked: (1) the relation is symmetric under inversion (A is B's aunt ⇔ B is A's niece or nephew); (2) generated cousin graphs produce the expected degree and removal; (3) half and full siblings are classified by how many parents they share; (4) adding unrelated people never changes an existing answer; (5) the finder never loops on cycles created by bad data. A golden-file suite of 50 hand-written polygamous families covers cases with kinship names | fast-check + Vitest | `packages/domain` |
| CRDT | Merge is commutative, associative and idempotent. Any delivery order of the same ops gives the same state. Compacting to a snapshot and replaying later ops equals replaying every op | fast-check | `packages/sync` |
| Search | Recall fixtures for spelling variants and diacritics. Results stay under 100 ms for 50k people | Vitest bench | `packages/domain` |
| API and DO | Auth flows, membership checks, invite lifecycle, op log ordering, hibernation and reconnect, blob upload limits. A "the server sees no plaintext" test asserts that every D1 row and R2 object contains no known plaintext marker from the fixtures | vitest-pool-workers | `apps/api` |
| Components | Elder-mode rules: minimum font size, 48px targets, no icon-only buttons. The undo stack | Vitest + Testing Library | `apps/app` |
| E2E | Sign up → first tree → invite → second user accepts → offline edit → reconnect → both see the merge. Revoke access. Print a PDF and check its page count. Each run also runs axe accessibility checks | Playwright (WebKit iPhone and Chromium Pixel) | `e2e/` |
| Walkthroughs | The same flows, with `video: 'on'` and paced steps (see `roadmap.md`) | Playwright project `walkthrough` | `e2e/walkthroughs/` |

**Fixtures:** `scripts/seed.mjs` generates realistic families, including polygamous unions, partial dates, adoptions and 5k-person trees for performance tests. The names are synthetic and must never come from real families.

## Decisions needed

1. **pnpm (recommended) or Bun workspaces.** The user's real projects use pnpm, and Bun is used only in a scratch repo. Bun's runtime adds nothing here, because the Workers run on workerd. *Recommendation: pnpm.*
2. **The GitHub repo is public from the first commit (recommended) or at launch.** Reproducible builds and published hashes mean little unless anyone can rebuild from source. *Recommendation: make it public from day one, with an MIT or AGPL licence decided by the user. AGPL stops closed forks of the hosted service. MIT is simpler.*
