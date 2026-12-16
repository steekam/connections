# Repository layout

## Decision

A **pnpm workspaces monorepo**: Node 24 pinned by mise, lint by oxlint, format by oxfmt, tests by
Vitest, end-to-end tests by Flashwright, CI by GitHub Actions. These are the conventions the user
already follows in `nova-takehome-fresh`, `maiven-takehome` and `my-blog-astro-port`. `mise.toml`,
`package.json` and the config files are the authority for versions and task definitions; this file
records the shape and the reasons.

## Tree

```
connections/
├─ mise.toml                 # tools and tasks
├─ package.json              # root scripts alias the mise tasks
├─ pnpm-workspace.yaml       # apps/*, packages/*
├─ tsconfig.base.json        # strict, moduleResolution bundler, verbatimModuleSyntax
├─ .oxlintrc.json  .oxfmtrc.json  .oxlintignore  .editorconfig
├─ .github/workflows/        # ci.yml
├─ docs/                     # specs (this folder)
├─ apps/
│  ├─ app/                   # @tawi/app   SolidJS + Vite PWA, the screens and the service worker
│  ├─ api/                   # @tawi/api   Worker: Effect HTTP API, TreeSync DO, app's static assets
│  └─ site/                  # @tawi/site  Astro marketing site
├─ packages/
│  ├─ api-contract/          # @tawi/api-contract  the HTTP API, shared by app and Worker
│  ├─ crypto/                # @tawi/crypto  libsodium wrapper, keys, envelopes, membership log
│  ├─ domain/                # @tawi/domain  document types, commands, relationship finder
│  ├─ illustrations/         # @tawi/illustrations  built at build time, vendored drawing kit
│  ├─ print-templates/       # @tawi/print-templates  stub until printing is built
│  ├─ search/                # @tawi/search  on-device name search, spelling variants
│  ├─ sync/                  # @tawi/sync   Yjs document per tree, encrypted updates, protocol
│  └─ tokens/                # @tawi/tokens  colour and type tokens and fonts, shared by app and site
├─ e2e/                      # Flashwright specs and fixtures
└─ scripts/                  # build-manifest, check-bundle, verify-build, lint/tawi.js
```

Three packages deploy (`app`, `api`, `site`), so they live in `apps/`. The rest are libraries.
`crypto`, `domain`, `sync` and `api-contract` are real boundaries; `search`, `tokens` and `illustrations` earn
their place; `print-templates` is a one-line stub that should be built or deleted
(`stack.md` records the choices behind each).

## What each package owns

| Package | Owns | Depends on | Must not depend on |
|---|---|---|---|
| `crypto` | Keys, Argon2id derivation, the envelope format, key wrapping, signatures, the membership log, the recovery-kit encoding | libsodium-wrappers-sumo, shamir-secret-sharing | `effect`, DOM, network |
| `domain` | Document types and Effect schemas, person and relationship commands, partial dates, the relationship finder and namer | `effect` | crypto, network, `apps/*` |
| `sync` | Yjs document per tree, envelopes, the membership-aware client, protocol decoders, reconnect backoff | `yjs`, `effect`, `@tawi/crypto`, `@tawi/domain` | `apps/*` |
| `search` | Name normalisation, spelling variants, phonetic matching, fuzzy search | MiniSearch, double-metaphone, `@tawi/domain` | network |
| `api-contract` | The `HttpApi` definition, its errors and payload schemas | `effect` | `@tawi/crypto`, `cloudflare:*`, `@effect/sql-d1`, `effect/sql` |
| `api` | The HTTP handlers, auth, D1 queries through `@effect/sql-d1`, the `TreeSync` DO, migrations, the app's assets | `effect`, `@simplewebauthn/server`, `@tawi/crypto/wire` | the rest of `@tawi/crypto` |
| `app` | Screens, the vault and Dexie schema, the tree renderer, the service worker, PWA install | everything above | server-only code |
| `site` | Marketing pages | `@tawi/tokens` | app |
| `tokens` | `tokens.css` (colour, type, light and dark through `light-dark()`) and `fonts.css` (Archivo, IBM Plex Sans, the hooked letters) | the two fontsource packages | app code |
| `illustrations` | The twelve isometric drawings and their build scripts | — | app at runtime |
| `print-templates` | Intended: wall chart, flipbook, recovery kit | `@tawi/domain` | app internals |

`apps/api` must never hold key material: it imports only `@tawi/crypto/wire` (parsing, no keys) and
oxlint enforces this.

## Tasks

`mise.toml` defines every task; `pnpm <script>` and `mise run <task>` are interchangeable.

| Task | What it does |
|---|---|
| `dev`, `dev:site` | Vite, the Worker on `wrangler dev`, and the Astro site |
| `format`, `format:check` | oxfmt |
| `lint` | oxlint, including the repo rules in `scripts/lint/tawi.js` |
| `typecheck` | `tsc` in every workspace |
| `test`, `test:vectors`, `test:perf` | Vitest: unit and property tests, the crypto vectors, the timing suites |
| `build` | Apps and Worker bundle, then the asset manifest and the bundle-size check |
| `verify:build` | Rebuild from clean and compare hashes with the published manifest |
| `db:migrate:local`, `db:migrate:preview`, `db:migrate:prod` | D1 migrations |
| `deploy:prod` | Build, migrate `tawi-prod`, deploy `tawi` and `tawi-site` |
| `test:e2e`, `ci`, `ci:full` | Build then Flashwright; the fast gate; the fast gate plus build and end-to-end |

## Lint and format

`.oxfmtrc.json` sets a 100-column width, no semicolons, single quotes and trailing commas.

oxlint loads the `eslint`, `typescript`, `unicorn`, `oxc` and `import` plugins with `correctness` as
error, plus a local plugin, `scripts/lint/tawi.js`:

- `tawi/no-local-result` fails a hand-rolled `{ ok: true } | { ok: false }` union. Return
  `effect/Result` instead.
- `tawi/no-tag-sniff` fails `'_tag' in value` outside the one place that reads Effect's tag.

Import restrictions narrow each boundary: `apps/api` cannot import key modules,
`packages/api-contract` cannot reach server-only code, `packages/crypto` cannot import `effect`, and
`apps/app` cannot use `eval` or `Function`. `apps/api` also bans `console`, so logging goes through
the redacting logger. `apps/api/test/node/lint-rules.test.ts` runs deliberate violations from
`.oxlintignore` against the rules, so a rule cannot silently stop working.

The judgement calls no rule can make are in `../coding-standards.md`.

## CI

**`ci.yml`** runs on pushes to `main` and by hand (`gh workflow run CI --ref main`). A push that
touches only `docs/` or Markdown is skipped, except the site guides in `apps/site/src/guides/`,
which are built pages. Every run runs every job.

1. `check` runs format, lint, typecheck and unit tests.
2. `build` builds the app, the API and the landing site, and uploads `apps/app/dist`,
   `apps/api/dist` and `dist-manifest.json`.
3. `e2e` waits for `build` only, downloads its output, and runs Flashwright on Chromium and WebKit,
   each split into two shards. `mise run release` waits for the whole run, so a red `check` blocks a
   deploy.

The finder, village and search timing suites run by hand: `mise run test:perf`. No workflow runs
on a schedule.

Deployment is `mise run deploy:prod` from a machine, not from Actions; `deployment.md` records the
production resources and why the pilot works this way.

## Tests

| Layer | What | Where |
|---|---|---|
| Crypto vectors | Fixed vectors for the formats in `packages/crypto/FORMATS.md`; a format change needs a version byte and new vectors | `packages/crypto/test/vectors.json` |
| Crypto independence | A second small implementation of the formats over Node's crypto, so a bug cannot confirm itself | `packages/crypto/test/independent.test.ts` |
| Crypto properties | Encrypt/decrypt round trips, a flipped bit fails, wrong keys fail, membership log replay and anchors | `packages/crypto/test` |
| Domain | Golden families in `test/golden/`, the relationship properties (symmetry, cousin degree, half siblings, no loop on cycles), partial dates, commands | `packages/domain/test` |
| Timing | Finder, village and search suites with thresholds; run by hand with `mise run test:perf` | `*.perf.test.ts`, `packages/search` benches |
| Sync | Protocol decoders, envelope handling, ordering, reconnect and backoff | `packages/sync/test` |
| API and DO | Auth, membership, invites, rate limits, headers, migrations, telemetry, and "the server stores no plaintext", in workerd with real bindings | `apps/api/test/worker` |
| App | Vault, undo, chart layout, forms, settings, and the local store under `fake-indexeddb` | `apps/app/test` |
| End to end | Sign-up, family data, tree, relations, sharing, accessibility, keyboard, PWA and the API, as separate specs | `e2e/tests` |

Fixtures are synthetic and must never come from real families (`e2e/tests/family-data.ts`).

## Decisions needed

1. **Licence.** The repo is MIT today. AGPL would stop closed forks of a hosted service; MIT is
   simpler and keeps the "anyone can rebuild and check" promise easy to make. *Recommendation: keep
   MIT unless a hosted business is planned.*
2. **Public repo.** Reproducible builds and published hashes mean little unless anyone can rebuild
   from source. *Recommendation: public before real families join, since the pilot data is real.*
