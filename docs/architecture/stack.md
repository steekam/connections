# Stack

What the code is built with and why. Versions live in each `package.json` and in `mise.toml`; this
file records the choices, not the numbers. BRIEF decisions 19 and 26 are the authority, and they
reversed two early recommendations: Yjs instead of a hand-rolled record CRDT, and SolidJS instead of
React. `../delivery/decisions-log.md` records those reversals.

## What runs where

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript 7, strict, `verbatimModuleSyntax` | One language from the Worker to the browser; the native compiler keeps `mise run typecheck` fast |
| Runtime and tools | Node 24 via mise, pnpm workspaces | The user's existing toolchain; `apps/*` and `packages/*` |
| App | SolidJS with `@solidjs/router`, built by Vite | Signals suit a tree that re-renders from CRDT updates many times a second; no virtual DOM between the data and the SVG |
| App shell | `vite-plugin-pwa` in `injectManifest` mode, Workbox inside | We write the service worker so the update offer is ours to control. An open app asks for a new version when it comes back to the foreground and every hour, at most once in five minutes (`apps/app/src/pwa/update-check.ts`); the new version waits until the person accepts it. A signed-manifest check on updates is not built (decided 2026-12-12: not worth it yet, see GitHub issue 40) |
| UI primitives | `@ui-sdk/solid` (beta, pinned exactly) plus the Kanga design system | Focus, dismissal, popups and ARIA behaviour without adopting a component library's look |
| On-device data | Dexie over IndexedDB, encrypted by the vault on unlock | A family tree is the most private document a household holds; a shared phone must not expose it. This is the working copy: the server also holds every family as ciphertext, so a lost phone loses nothing |
| Domain types | Effect Schema in `@tawi/domain` | One definition validates decrypted documents and API payloads |
| Sync | Yjs, one document per tree, behind `@tawi/sync` | CRDT merge without a protocol of our own; updates are encrypted and signed in batches before they leave the device |
| Server | Cloudflare Workers: one Worker serves the app and the API, with Durable Objects per tree, D1 for metadata, R2 for ciphertext blobs | One origin removes CORS and gives one CSP and one deploy unit; the Durable Object orders and stores ciphertext without reading it |
| HTTP | Effect's HTTP API, contract in `@tawi/api-contract`, implemented in `apps/api` | The app gets a typed client; a contract change breaks the build on both sides |
| Errors | Effect `Result` for returned failures, `Data.TaggedError` inside fibres, `HttpApiError.Problem` at the HTTP edge | See `../coding-standards.md` |
| Crypto | `libsodium-wrappers-sumo` | Argon2id, XChaCha20-Poly1305, sealed boxes, Ed25519; loaded on the unlock screen only |
| Recovery shares | `shamir-secret-sharing` | Audited and small; see `crypto-design.md` §5 |
| Search | MiniSearch with the name pipeline, in `@tawi/search` | On-device fuzzy and phonetic search over decrypted names; no server query |
| Tree layout | dagre with union nodes, drawn as our own SVG | Layered layout for a graph, with full control of the elder-friendly drawing |
| Marketing site | Astro in `apps/site` | Static pages, no client JavaScript beyond what a page needs |
| Email | Cloudflare Email Service behind a `Mailer` interface | One provider, switchable in one file |
| Tests | Vitest everywhere, `@cloudflare/vitest-plugin` for the Worker and Durable Objects, fast-check for properties, Flashwright for end-to-end | Worker tests run in workerd with real bindings; property tests cover relationship math and CRDT merge |
| Lint and format | oxlint (with `scripts/lint/tawi.js` for repo rules), oxfmt | Fast, and the repo rules are documented in `../coding-standards.md` |

## Not in the app, and why

- **No third-party scripts, analytics SDKs, CDN fonts or error trackers.** The CSP allows none, and
  the privacy claim would be weaker. Feedback goes through our own endpoint; telemetry is a small
  allow-listed event endpoint (see `deployment.md`).
- **No server-side AI or speech service.** Voice entry is deferred (BRIEF 11).
- **No billing.** The app has no business model (BRIEF 10).
- **No print library yet.** `@tawi/print-templates` is a stub until printing is built; the plan is
  a vector PDF rendered on the device (BRIEF 7).

## Where the detail is

`../delivery/deployment.md` (environments, domains, secrets, headers), `../delivery/repo-layout.md`
(folders, tasks, CI),
`data-schema.md` (documents, streams, D1), `crypto-design.md` (keys and envelopes) and
`../coding-standards.md` (the conventions a check cannot make).
