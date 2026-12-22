# Stack and repository boundaries

What the code is built with, why, and which package may import what. Versions are in each `package.json` and `mise.toml`. Tasks are in `mise.toml` (`mise tasks` lists them). The package list is in the root `README.md`.

## Choices

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript 7, strict | One language from the Worker to the browser |
| App | SolidJS with `@solidjs/router`, built by Vite | Signals suit a tree that redraws from sync updates many times a second |
| Service worker | Our own, with Workbox (`injectManifest`) | We control when a new version is offered. An open app looks for one when it returns to the foreground and every hour; the person accepts it |
| UI behaviour | `@ui-sdk/solid` (beta) under the Pindo design | Focus, dismissal, popups and ARIA without a component library's look |
| Data on the phone | Dexie over IndexedDB, sealed by the vault | A shared phone must not expose a family. The server also holds every family as ciphertext |
| Domain types | Effect Schema in `@tawi/domain` | One definition validates decrypted documents and API payloads |
| Sync | Yjs behind `@tawi/sync` | Merging without a protocol of our own |
| Server | One Cloudflare Worker for app and API, a Durable Object per tree, D1 for metadata, R2 for blobs | One origin means no CORS, one CSP and one deploy |
| HTTP | Effect's HTTP API, contract in `@tawi/api-contract` | A contract change breaks the build on both sides |
| Crypto | `libsodium-wrappers-sumo` | The standard build lacks Argon2id |
| Recovery shares | `shamir-secret-sharing` 0.0.4, pinned | Audited and small. Compare the source again before any upgrade |
| Search | Our own index on MiniSearch's radix tree | MiniSearch's scoring took up to 315 ms on 50,000 people; ours stays under 30 ms (`packages/search/README.md`) |
| Tree layout | dagre in a worker, drawn as our own SVG | Full control of the drawing |
| Site | Astro | Static pages |
| Tests | Vitest, `@cloudflare/vitest-plugin`, fast-check, Flashwright | Worker tests run in workerd with real bindings |
| Lint and format | oxlint with `scripts/lint/tawi.js`, oxfmt | Fast, and our own rules live in the repo |

**Left out on purpose:** third-party scripts, analytics SDKs, CDN fonts and error trackers in the app; any server-side AI or speech service (brief 11); billing (brief 10).

## Boundaries

| Package | Must not import |
|---|---|
| `crypto` | `effect`, the DOM, the network |
| `domain` | crypto, the network, any app |
| `sync`, `search` | any app. `search` also stays off the network |
| `api-contract` | server-only modules, `@tawi/crypto` (it ships to the browser) |
| `apps/api` | anything of `@tawi/crypto` except `@tawi/crypto/wire`. The API never holds key material |
| `apps/site` | the app |

Lint enforces the crypto, contract and API rows, and `apps/api/test/node/lint-rules.test.ts` proves those rules still fail on a deliberate violation. `apps/api` also bans `console`, so all logging goes through the redacting logger.

## CI

`.github/workflows/ci.yml` runs on a push to `main` and by hand. A push that touches only `docs/` or Markdown is skipped, except the site guides. `check` and `build` run side by side; e2e uses the build's output, on Chromium and WebKit, two shards each. `mise run release` waits for the whole run. Nothing deploys from Actions.

## Tests

- A change to a crypto format needs a new version byte and new vectors (`packages/crypto/FORMATS.md`).
- `packages/crypto/test/independent.test.ts` is a second small implementation over Node's crypto, so a bug cannot confirm itself.
- `apps/api/test/worker` checks that the server stores no plaintext.
- Fixtures are invented. Never use a real family.
- Timing suites run by hand: `mise run test:perf`.
