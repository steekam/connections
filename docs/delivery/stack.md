# Stack

Versions and licences were checked against the npm registry on 2026-11-28. Prices come from Cloudflare, Railway and Supabase pricing pages on the same date.

## Decision

**I confirm the default stack in the brief** (decision 8) and add two changes:

1. **The sync engine is our own small CRDT for records, not Yjs, Automerge or Loro.** The tree is a few thousand small records (people, partnerships, parent links), not a shared text document. A last-writer-wins register per field, with hybrid logical clocks and tombstones, fits that shape, matches the product spec ("last-writer-wins per field with an audit trail"), and keeps every operation a small encrypted envelope that the Durable Object can store without reading it. The general CRDT libraries would cost 300 KB–1 MB of WASM or JS and would still need us to build encrypted transport and compaction ourselves.
2. **One Worker serves both the app and the API from the same origin** (`app.<domain>`), using Workers Static Assets. Serving both from one origin removes CORS, lets one CSP cover everything, and gives one deploy unit to hash and publish (see `deployment.md`). The marketing site is a separate Worker on the apex domain.

| Layer | Choice | Version | Licence |
|---|---|---|---|
| Language | TypeScript | 7.0.2 (native compiler) | Apache-2.0 |
| Runtime and tools | Node 24 LTS via mise, pnpm workspaces | pnpm 12.23.0 | MIT |
| App framework | React | 19.3.1 | MIT |
| Bundler | Vite | 8.4.0 | MIT |
| PWA | vite-plugin-pwa (`injectManifest` mode, with Workbox inside) | 2.0.0 / workbox 7.4.1 | MIT |
| PWA icons | @vite-pwa/assets-generator | 2.0.0 | MIT |
| Routing | TanStack Router, with file routes via @tanstack/router-plugin | 1.170.46 | MIT |
| UI state | Zustand | 5.1.0 | MIT |
| Local data | Dexie and dexie-react-hooks (`useLiveQuery`) | 4.4.7 / 4.4.0 | Apache-2.0 |
| Crypto | libsodium-wrappers-sumo | 0.8.4 | ISC |
| Password auth (if a password is used) | @serenity-kit/opaque (OPAQUE aPAKE) | 1.1.0 | MIT |
| Passkeys | @simplewebauthn/browser and @simplewebauthn/server | 14.0.0 / 14.1.0 | MIT |
| Search on the device | MiniSearch, plus our own name normalisation | 7.2.0 | MIT |
| Tree layout | @dagrejs/dagre, using "union" nodes | 3.1.4 | MIT |
| Tree rendering | Our own SVG React components, with d3-zoom for pan and pinch | 3.0.1 | ISC |
| Long lists | @tanstack/react-virtual | 3.14.28 | MIT |
| PDF | @react-pdf/renderer, run in a Web Worker | 4.9.2 | MIT |
| PDF post-processing (optional) | @cantoo/pdf-lib, a maintained fork of pdf-lib | 2.11.1 | MIT |
| Fonts | Noto Sans through @fontsource, self-hosted | 5.3.0 | OFL-1.1 |
| Validation (shared by app and API) | Valibot | 1.5.0 | MIT |
| API | Hono on Cloudflare Workers | 4.13.23 | MIT |
| Metadata DB | D1, with plain SQL migrations and Kysely for typed queries | kysely 0.29.9 | MIT |
| Sync per tree | Durable Objects (SQLite storage, WebSocket Hibernation API) | — | — |
| Blobs | R2 (encrypted photos and snapshots) | — | — |
| Email | Cloudflare Email Service (sending is in beta), with Postmark as the fallback | postmark 5.1.1 | MIT |
| Marketing site | Astro | 7.4.13 | MIT |
| CLI | Wrangler | 4.169.0 | MIT OR Apache-2.0 |
| Unit tests | Vitest | 5.1.2 | MIT |
| Worker tests | @cloudflare/vitest-pool-workers | 0.23.0 | MIT |
| Property tests | fast-check | 4.11.0 | MIT |
| E2E and video capture | Playwright | 1.65.1 | Apache-2.0 |
| Accessibility checks | @axe-core/playwright | 4.14.1 | MPL-2.0 (dev only, so this licence is fine) |
| Lint and format | oxlint and oxfmt (the user's existing convention) | 1.95.0 / 0.80.0 | MIT |
| Explainer videos | HyperFrames CLI | 0.9.104 | Apache-2.0 |

All runtime dependencies are MIT, ISC, Apache-2.0 or OFL. None is copyleft.

## Comparison with alternatives

I compared three options. All costs are monthly and in USD. They exclude the domain and assume these usage figures:

- **1k users:** about 300 trees, an average of 300 people per tree, 15 GB of encrypted photos, and 10 GB of photo downloads a month.
- **100k users:** about 30k trees, 1.5 TB of photos, 2 TB of photo downloads a month, and about 100M API and sync requests.

| | **A. Cloudflare (default)** | **B. Railway + Postgres + Node** | **C. Supabase** |
|---|---|---|---|
| Cost at 1k users | **≈ $5** (the Workers Paid minimum; everything fits within the included usage) | ≈ $25–40 (Hobby $5 plus one small service and Postgres; Railway charges $20 per vCPU-month and $10 per GB-month of RAM) plus object storage | ≈ $25–35 (the Pro base fee; the free tier pauses idle projects, so it is not usable in production) |
| Cost at 100k users | **≈ $120–350** (see the breakdown below) | ≈ $600–1,500. Compute and Postgres cost about $400–900. Photo egress at $0.05/GB adds about $100, or more if photos are not served through a CDN. A Redis pub/sub is needed to run WebSockets on more than one instance | ≈ $300–700. Base plus compute is about $150–400. Egress is $0.09/GB beyond 250 GB, so about $160 for photos. Realtime includes 500 concurrent connections, and more costs extra |
| Offline sync | We build it in every option. A DO per tree gives one place that orders the encrypted op log for that tree, which keeps the protocol simple | We build it, and we must order operations per tree ourselves (Postgres advisory locks or sequences) | We build it. Postgres rows and Realtime can relay ciphertext. Row-level security does not help, because the server cannot read the content anyway |
| Realtime collaboration | Native. Hibernated WebSockets in each tree's DO cost nothing while idle | Our own WebSocket server, sticky sessions, and Redis once there is more than one instance | Supabase Realtime broadcast can relay ciphertext, but connection limits apply |
| Ops burden | **Lowest.** No servers, patching or connection pools. Migrations run through `wrangler d1 migrations` | Medium. We manage containers, Postgres backups and upgrades, and WebSocket scaling | Low to medium. It is managed, but it bundles Auth, which we would mostly bypass, so it adds surface we do not use |
| Lock-in | High for the DO API. Mitigation: `packages/sync` defines a transport-agnostic protocol, and the DO is a thin relay plus log store (about 300 lines) | Low | Medium |
| Latency for East African users | Workers run at the Nairobi PoP. Each DO is placed near the first client that calls it, which may be in Europe, so expect about 150 ms round trips for sync. That is acceptable for local-first editing | Depends on the region chosen (likely the EU) | EU region |

**Breakdown for A at 100k users** (published rates):

| Item | Cost |
|---|---|
| Workers base | $5 |
| Workers requests (100M, minus 10M included, at $0.30/M) | ≈ $27 |
| Workers CPU time (7 ms on average) | ≈ $13 |
| DO requests (WebSocket messages are billed 20:1, so about 50M billable) | ≈ $7 |
| DO duration with hibernation | ≈ $5–60, depending on how long connections stay busy |
| DO SQLite storage (about 150 GB of encrypted op logs, at $0.20/GB) | ≈ $30 |
| R2 storage (1.5 TB at $0.015/GB) | ≈ $22 |
| R2 Class A operations (writes) | ≈ $5–15 |
| R2 egress | $0 |
| D1 | ≈ $0–5 (almost all usage fits within the included amount) |
| Email (about 100–200k a month at $0.35/1k, after 3k included) | ≈ $35–70 |

The real risk on every option is photo egress, and R2 charges nothing for it. That one line is why I keep Cloudflare. Brief decision 10 means the app makes no money, so running costs have to stay at hobby scale. Only option A stays there until well past 10k users.

**Conclusion:** keep Cloudflare. Choose Railway only if the DO lock-in becomes unacceptable. Rule out Supabase, because its main value (Auth, row-level security, PostgREST) does not apply when the server stores only ciphertext.

## Library choices and reasons

### PWA: vite-plugin-pwa in `injectManifest` mode
- We write our own service worker (`app/src/sw.ts`) and use Workbox modules for precaching. We need our own service worker because it must check a signed asset manifest before it activates an update (see "Code integrity" in `deployment.md`). The `generateSW` mode does not let us do that.
- iOS evicts storage for Safari sites that have not been used for 7 days unless the app is installed to the home screen. The app must call `navigator.storage.persist()`, nudge users to install the app, and treat the server's ciphertext as the copy it can always recover from.

### Routing: TanStack Router
- Its typed search parameters (focus person, generation depth, view mode) hold the tree view state in the URL. That makes deep links from search results and the relationship finder simple. React Router 8 would also work; neither choice is critical.

### State: Zustand for UI state, Dexie for domain data
- Domain records live in IndexedDB through Dexie, and components read them with `useLiveQuery`. Zustand holds only short-lived UI state, such as the open sheet or the undo stack cursor.
- **Encryption at rest on the device belongs to the crypto spec.** My recommendation is to store records in Dexie encrypted under a device key that is a non-extractable WebCrypto key. The app decrypts them into an in-memory index after unlock. That keeps a stolen or shared phone from exposing the tree without an unlock. This choice is listed under "Decisions needed".
- TanStack Query is not needed. The few plain HTTP calls (auth, invites, blob URLs) are simple `fetch` wrappers in `packages/sync`.

### Crypto: libsodium-wrappers-sumo
- We need the sumo build for `crypto_pwhash` (Argon2id), which derives keys from the recovery phrase or password. It also provides XChaCha20-Poly1305, sealed boxes, Ed25519 and `crypto_kx`. Its audit history and the cross-language test vectors support this choice.
- Cost: about 600 KB of WASM, gzipped to about 230 KB. We load it once and the service worker caches it. Start loading it in parallel with the first screen so the elder flow does not wait on it.
- `@noble/*` (MIT, audited) is a backup if bundle size ever matters more than libsodium compatibility. Do not mix the two libraries for the same primitive.
- `@serenity-kit/opaque` is needed only if we keep a password fallback. OPAQUE lets the server check a password without ever seeing it or a hash it could attack offline. The crypto worker owns this decision.

### Tree layout and rendering: dagre with union nodes, drawn in our own SVG
- Model each partnership as a small **union node**. A person links to each union they belong to, and each union links to its children. A person with three spouses then has three union nodes, so the polygamous family becomes a directed acyclic graph that a layered layout can handle.
- **dagre** (MIT) assigns generations to rows and orders nodes within each row. We draw the SVG ourselves, so we fully control the elder-friendly styling: large cards, plain labels and focus rings.
- **The renderer never draws the whole family.** It draws the focus person with 3–4 generations around them, as the product spec says. Each layout stays under about 300 nodes, so layout takes under 50 ms on a mid-range phone. Run the layout in a Web Worker if profiling shows the main thread stalls.
- **Options I rejected:**
  - **elk.js:** it lays out better, but its licence is EPL-2.0 OR GPL-3.0. EPL is weak copyleft, which is fine to use unmodified, but it needs a legal note. It is also about 1.5 MB. Keep it as an upgrade path if dagre's crossing reduction looks poor.
  - **d3-hierarchy:** it assumes each node has one parent, so it cannot model two parents or several partnerships.
  - **family-chart** (ISC, 0.9.0, last released Oct 2025) and **topola** (Apache-2.0, built around GEDCOM): both are tied to d3's DOM handling and their own data models, and both are hard to make elder-friendly.
  - **relatives-tree** (MIT): its last release was March 2025, and it supports only limited multiple partnerships.
  - **React Flow / @xyflow** (MIT): it is built for node editors. We would turn off most of its features and still ship its weight.

### Print and PDF: @react-pdf/renderer in a Web Worker
- Each print template is a React component that uses react-pdf primitives and an SVG subset. Templates reuse the layout code from the tree view. Output is vector, so it prints sharply at A2 for wall charts, with embedded subset fonts. Rendering runs entirely on the device (decision 7).
- **pdf-lib:** the original has had no release since May 2022. Use the maintained fork `@cantoo/pdf-lib` only for post-processing, such as joining pages or adding a cover.
- **Paged.js:** it depends on the browser's print dialog, which behaves differently on iOS PWAs and differs between browsers. Its last release was October 2024. I rejected it.
- Fonts must cover Latin Extended for names such as Wanjirũ, Ng'ang'a and Nyokabi. Use Noto Sans, self-hosted.

### Search: MiniSearch plus name normalisation
- Fuzzy and prefix search runs over the decrypted in-memory index. The `domain` package provides a `normaliseName()` function that folds diacritics and apostrophes and maps common spelling variants (such as Wanjiru and Wanjirũ, or Kamau and Kamao). A small phonetic key adds recall. MiniSearch indexes about 50k people in under 1 s.

### Testing
- **Vitest** runs in every package. `@cloudflare/vitest-pool-workers` runs API and DO tests inside workerd with D1, R2 and DO bindings available.
- **fast-check** runs property tests for relationship calculation and the CRDT merge rules.
- **Playwright** runs E2E tests in mobile viewports with WebKit and Chromium. The same scripts produce the walkthrough recordings.

### Things this stack does not include, and why
- **Analytics SDKs, error trackers, CDN fonts or Turnstile inside the app.** The app may load no third-party scripts (see `deployment.md`).
- **A server-side AI or speech service.** Voice entry is deferred (brief decision 11).
- **Billing.** The app has no business model (brief decision 10).

## Objections to the brief

- **None that contradicts a Decided item.** One note on decision 8: because "libsodium for crypto" means the sumo build, the bundle is about 230 KB larger. I accept that.

## Decisions needed

1. **Sync engine: our own record CRDT (recommended) or Loro.** Our own CRDT is about 600 lines, which property tests can prove. Loro (MIT, 1.19.1) is a mature library but larger, and we would still build encrypted transport. *Recommendation: our own CRDT.* Revisit Loro only if rich text notes become a requirement.
2. **Encrypt the local IndexedDB at rest (recommended) or store records decrypted.** Encryption costs an unlock step and about 200 ms to rebuild the in-memory index at start-up. It protects shared family phones. *Recommendation: encrypt, and let the crypto worker define the device key.*
3. **Email provider: Cloudflare Email Service (recommended) or Postmark.** Cloudflare's service keeps the whole stack on one bill and one data processor, but sending is in beta. Postmark is proven. *Recommendation: Cloudflare, behind a small `Mailer` interface so we can switch to Postmark in one file.*
4. **TypeScript 7 (recommended) or 5.9.** TypeScript 7 typechecks about 10 times faster, and Vite, Vitest and oxlint do not depend on `tsc`. If a tool breaks on TypeScript 7, pin 5.9 for that package only.
