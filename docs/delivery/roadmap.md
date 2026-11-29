# Roadmap: work packages for stages 3–5

## How to read this

The work is split into small packages (WPs), each sized for one autonomous coding agent working one to three nights. Each package has:

- **Goal**
- **Inputs:** specs and earlier packages
- **Outputs:** files and features
- **Acceptance:** tests that must pass in CI
- **Depends on**
- **Mode:**
  - 🌙 **Overnight:** can run unattended. CI green means done.
  - 🧑 **Checkpoint:** a human must review before dependent packages start.

Rules for every package:

- Work on a branch, run `mise run ci` locally, and open a PR. The orchestrator merges.
- Tests come first or arrive in the same PR. No package is done with failing or skipped tests.
- Stay inside the package's folders. A change to a shared interface (for example `packages/domain` types) needs a note in the PR.
- Use synthetic fixture data only. Never real families.

The packages follow the brief: no billing or plans (decision 10), and no voice work (decision 11). Same-person links need approval from an editor of each tree (decision 9).

## Lanes at a glance

```
Stage 3  MVP
  Lane A core libs   WP-01 ─┬─ WP-02 crypto ────────────┐
                            ├─ WP-03 domain ─┬─ WP-04 finder
                            │                ├─ WP-05 search
                            │                └─ WP-06 sync core ─┐
  Lane B server             ├─ WP-07 API skeleton ─┬─ WP-08 auth ─┤
                            │                      └─ WP-09 DO sync ┤
  Lane C app                └─ WP-10 app shell ─┬─ WP-12 editor ──┤
                                                ├─ WP-13 tree view│
                                                └─ WP-11 onboarding (needs 08)
                                     WP-14 sharing (08, 09, 12) ─ WP-15 offline E2E
                                     WP-16 search + finder UI (04, 05, 12)
  Lane D ship        WP-17 hardening + release (07, 10) ─ WP-18 environments ─ WP-19 pilot gate
Stage 4  Differentiators
                     WP-20 same-person proposals ─┬─ WP-21 match suggestions
                     WP-23 suggestion review      └─ WP-22 cross-tree finder
                     WP-24 wall chart ┐
                     WP-25 flipbook   ┴─ WP-26 print UI
Stage 5  Go to market
                     WP-27 marketing site + waitlist (can start in stage 3)
                     WP-28 verification page ─ WP-29 walkthrough recordings ─ WP-30 explainer videos ─ WP-31 launch
```

**Maximum parallelism:**

- After WP-01, four agents can run at once: WP-02, WP-03, WP-07 and WP-10.
- After WP-03, WP-04, WP-05 and WP-06 run in parallel.
- WP-12 and WP-13 run in parallel.
- WP-27 can run at any time after the brand is chosen.

## Stage 3: MVP

### WP-01 Monorepo scaffold 🌙
- **Goal:** create a working, empty monorepo that follows `repo-layout.md`.
- **Inputs:** `repo-layout.md`, `stack.md`.
- **Outputs:**
  - `mise.toml`, `pnpm-workspace.yaml`, the oxlint and oxfmt configs and `tsconfig.base.json`.
  - The seven packages, each with a `hello` export and one test.
  - `ci.yml`.
  - `wrangler dev` serving a placeholder app and `/api/health`.
- **Acceptance:**
  - `mise run ci` passes on a fresh clone.
  - `curl localhost:8787/api/health` returns 200.
  - The import-restriction lint rule fails a deliberate violation in a fixture.
- **Depends on:** nothing.

### WP-02 Crypto core 🧑 (checkpoint: crypto review)
- **Goal:** implement the key hierarchy and envelope format from the crypto spec in `packages/crypto`.
- **Inputs:** the crypto spec in `docs/architecture/`, and `stack.md` (libsodium sumo).
- **Outputs:**
  - `init()`, `generateIdentity()` and `deriveFromPhrase()` (Argon2id).
  - `seal()` and `open()` for versioned envelopes, plus `wrapTreeKey()` and `unwrapTreeKey()`.
  - `sign()` and `verify()`, and encoding and decoding of the recovery kit.
  - Test vectors as JSON.
- **Acceptance:**
  - All vector tests pass.
  - fast-check passes: round-trip, any single bit flip fails, a wrong key fails.
  - Argon2id parameters are benchmarked on a low-end Android profile and take under 1.5 s.
  - No function returns raw secret keys to callers outside the package.
- **Depends on:** WP-01 and the crypto spec.
- **Checkpoint:** a human (or a separate review agent, then a human) reviews primitives, parameters and the envelope format before WP-08 and WP-14 build on them.

### WP-03 Domain model 🌙
- **Goal:** define the types, schemas and graph operations for the family graph.
- **Inputs:** the domain or schema spec, and brief decisions 6, 9 and 11.
- **Outputs:**
  - Person, Partnership (several at once or over time), ParentLink (biological, adopted, step, foster, guardian or unknown; one or two parents) and PartialDate (year only, approximate, or a range).
  - `Suggestion` with a source field (`manual`, `relative`, plus `voice` reserved for later) and `SamePersonLink` (private, proposed, approved or rejected).
  - Valibot schemas, plus graph helpers for parents, children, partners and siblings (full, half or step).
  - Validation that rejects someone becoming their own ancestor.
- **Acceptance:**
  - Unit tests cover every relationship type.
  - Property test: random edits never produce an ancestor cycle.
  - Fixtures load: 50 hand-built families, including a man with three concurrent wives, a remarried widow and children outside marriage.
- **Depends on:** WP-01.

### WP-04 Relationship finder (within the trees a user can see) 🌙, then 🧑 on naming
- **Goal:** given two people, return the shortest kinship path or paths and a plain-English name, such as "second cousin once removed", "half-brother" or "related through Wanjiru".
- **Inputs:** WP-03 and the product spec's list of kinship terms.
- **Outputs:** `findRelationship(graph, a, b)` returns the paths, the common ancestors and a label. It also handles in-laws and step relations.
- **Acceptance:** the properties listed in `repo-layout.md` (symmetry, cousin degree and removal, half vs full siblings, stability, safety on cycles), plus a golden-file suite. Takes under 50 ms on a 5k-person graph.
- **Depends on:** WP-03.
- **Checkpoint:** a human who knows the families checks 30 golden labels for wording. This checkpoint does not block other packages.

### WP-05 Name search 🌙
- **Goal:** fuzzy search across the trees a user can see.
- **Outputs:** `normaliseName()` (folding diacritics and apostrophes, mapping spelling variants), a phonetic key, and a MiniSearch index builder that updates incrementally.
- **Acceptance:** recall fixtures (Wanjirũ/Wanjiru, Ng'ang'a/Nganga, Ochieng/Ocheing), and results under 100 ms on 50k people.
- **Depends on:** WP-03.

### WP-06 Sync core 🌙
- **Goal:** the record CRDT and op log, with no network involved.
- **Outputs:**
  - Hybrid logical clocks and per-field last-writer-wins registers with tombstones.
  - `applyOps()`, `compact()` to produce a snapshot, and the audit trail ("who changed what").
  - Protocol message types.
  - Envelope hooks, using a stub cipher until WP-02 lands.
- **Acceptance:**
  - fast-check: merges are commutative, associative and idempotent, and arrive at the same state for any delivery order.
  - A snapshot plus the ops after it equals the full replay.
  - Undo is expressed as new ops.
- **Depends on:** WP-03 (WP-02 only for the final wiring).
- **Crypto review 3 and pilot scope (brief 32)** (crypto-design §6.2): warn on `ReplayGuard.conflicts` and on a refused closed-epoch envelope from a current member; warn on `foreignKeyRecords` and never show `notMine` writing as the reader's own; persist the `ReplayGuard` even when `openTreeEnvelope` throws; apply every update from the start (never `startFromSnapshot` while nothing is pruned); verify that an update's structs carry only the listed client ids; send small updates.

### WP-07 API skeleton 🌙
- **Goal:** the Worker shell, with no auth logic yet.
- **Outputs:**
  - The Hono router, D1 migration `0001_init.sql` (tables listed in `deployment.md`) and Kysely types.
  - The R2 binding and a padded-size blob upload endpoint.
  - The rate-limit binding, the redacting logger, security headers on API responses and the `_headers` file for static assets.
- **Acceptance:**
  - vitest-pool-workers tests pass. Migrations apply to an empty database.
  - The logger drops any field that is not on its allow-list.
  - The "server sees no plaintext" test scaffold is in place.
- **Depends on:** WP-01.

### WP-08 Auth and accounts 🧑 (checkpoint: security)
- **Goal:** sign up and sign in with a passkey, with a password fallback, plus email verification.
- **Outputs:**
  - Passkey registration and login through SimpleWebAuthn, and PRF key unlock where the platform supports it.
  - OPAQUE password registration and login, if WP-02 and the crypto spec keep a password.
  - Storage for the wrapped key bundle, sessions in HttpOnly SameSite=Strict cookies, email verification codes through the `Mailer` interface, and "add another device".
- **Acceptance:**
  - Worker tests cover each flow, including a bad credential, replayed counters and an expired code.
  - Rate limits trigger.
  - No password or key material appears in D1 rows, which the plaintext test checks.
- **Depends on:** WP-02 and WP-07.
- **Crypto review 3 and pilot scope (brief 32)** (data-schema §4): `checkDeviceRegistration` for enrol and certify; `checkLogAppend` over every request's entries; the fresh proof **and** identity signature for the master key, with an email afterwards; show a new identity QR only after the server has saved the bundle; no trusted-relative recovery.

### WP-09 Tree sync Durable Object and client transport 🌙
- **Goal:** realtime and catch-up sync of encrypted ops per tree.
- **Outputs:**
  - The `TreeSync` DO: hibernated WebSockets, capability check, sequence assignment, `since(seq)`, snapshot pointers and pruning.
  - `SyncClient` in `packages/sync`: a Dexie outbox, reconnection with backoff and resumption from the last sequence number.
- **Acceptance:**
  - Worker tests: two clients converge, a client offline for 1,000 ops catches up, the DO hibernates, and an unauthorised socket is rejected.
  - A test confirms the DO stores envelopes unchanged, byte for byte.
- **Depends on:** WP-06 and WP-07.
- **Crypto review 3 and pilot scope (brief 32)** (data-schema §2.4.1 and §2.6): hold the people a rotation names before comparing `seenSeq`; refuse a rotation that leaves a stream out unnamed; mark cut-off envelopes and delete nothing; run `checkLogAppend` in the Worker; **no pruning** (this replaces "pruning" under Outputs), which makes review 3's M4 moot. Fix M4 and L1 before pruning is ever switched on.

### WP-10 App shell 🧑 (checkpoint: look and feel)
- **Goal:** an installable, offline-capable shell with the elder-friendly design system.
- **Outputs:**
  - The Vite PWA in `injectManifest` mode, a custom `sw.ts` (with update verification stubbed until WP-17) and TanStack Router routes.
  - The Dexie schema, encrypted at rest if the user approves that decision.
  - Design tokens: base type of 20px or larger, 48px targets, high contrast, plus a Simple mode and a Larger text setting.
  - The undo stack infrastructure, an install prompt helper and a `storage.persist()` request.
- **Acceptance:**
  - Lighthouse PWA checks pass.
  - The app loads offline after the first visit.
  - axe reports no violations.
  - Component tests enforce minimum sizes.
- **Depends on:** WP-01 (and WP-02 for Dexie encryption).
- **Checkpoint:** a human reviews screenshots at 390px and 768px in both modes.

### WP-11 Onboarding, first-tree wizard and recovery kit 🧑 (checkpoint: test with one elder)
- **Goal:** take a new user from sign-up to a 3-generation tree in under 3 minutes, with a recovery kit saved.
- **Outputs:**
  - The sign-up screens and the first-tree wizard (product flow 2).
  - A recovery-kit PDF template in `print-templates`, and an "I have saved it" confirmation step.
- **Acceptance:** a Playwright E2E test completes the wizard in under 40 steps, and the recovery kit restores the account on a fresh browser context.
- **Depends on:** WP-08 and WP-10.
- **Checkpoint:** a human watches one real elder try the flow.
- **Crypto review 3, deferred with trusted-relative recovery (not in the pilot):** M6: helpers post a signed acceptance and the app shows "2 of 5 helpers ready"; identities are not retired while a held share needs them; keep the list of trees in the vault before retiring anything. N1: two helpers send identical check codes, so the screen must ask for two separate calls. Also give `configureSocial` the M5 checks.

### WP-12 Tree editor and list view 🌙
- **Goal:** the core data entry screens.
- **Outputs:**
  - The person page, add and edit person (partial dates, other names, "Unknown" placeholders), add partner, and add child with one or two parents and a link type.
  - The simple list view and "Recently removed".
  - Undo everywhere.
- **Acceptance:**
  - E2E: build fixture family #7 (polygamous) from scratch through the UI, then undo 10 steps.
  - Every screen has one primary action and a way back.
- **Depends on:** WP-03, WP-06 and WP-10.

### WP-13 Tree view (graph) 🌙, then 🧑 on visuals
- **Goal:** a read-mostly graph around a focus person.
- **Outputs:**
  - Layout with dagre and union nodes in a Web Worker if profiling shows it is needed.
  - An SVG renderer with large cards, shown 3–4 generations either way.
  - Pan, pinch and zoom through d3-zoom, and tap to refocus.
  - Partnerships drawn side by side, in order.
- **Acceptance:**
  - Snapshot tests of the layout for 10 fixtures.
  - The layout takes under 50 ms for 300 visible nodes on a CPU-throttled profile.
  - A man with three wives renders without crossing edges in fixture #7.
- **Depends on:** WP-03 and WP-10. Can run in parallel with WP-12.

### WP-14 Sharing, roles and revoke 🧑 (checkpoint: security)
- **Goal:** share privately by link with See or Edit, and revoke access.
- **Outputs:**
  - The invite API and UI, and acceptance with inline sign-up.
  - Key hand-off: an online editor wraps the tree key to the invitee, with the safety code from `deployment.md`.
  - Management of members and roles.
  - Revoke, which rotates the tree key and re-wraps it for the remaining members.
- **Acceptance:**
  - E2E with two users.
  - A revoked user's client cannot decrypt ops written after the revoke (tested at the crypto level).
  - Emails contain no tree data (a snapshot test of the templates).
- **Depends on:** WP-08, WP-09 and WP-12.
- **Crypto review 3 and pilot scope (brief 32):** owners invite, join mode only; "give someone new keys" is remove and invite again; show the `OmittedStreams` refusal and let the owner sync or drop; require two owners. **Deferred with editor invites:** L5: show only attestations that have a pending redemption, and word the screen "Call Brian and ask for the code". **Deferred:** view links.

### WP-15 Offline and sync E2E 🌙
- **Goal:** prove the offline promise end to end.
- **Outputs:** Playwright scenarios where two users edit offline at the same time, then reconnect, and where a tab is closed mid-sync.
- **Acceptance:** both users converge to the same state with the audit trail intact, and no op is lost across 20 randomised runs.
- **Depends on:** WP-09, WP-12 and WP-14.

### WP-16 Search and "How are we related?" UI 🌙
- **Goal:** let users find people by name and see how two people are related, across every tree they can see.
- **Outputs:** a search screen across the visible trees, and a finder screen showing the path as a simple chain of cards and a sentence that can be read aloud.
- **Acceptance:** E2E tests on the fixtures, and the screen-reader text matches the visible sentence.
- **Depends on:** WP-04, WP-05 and WP-12.

### WP-17 Hardening and release pipeline 🧑 (checkpoint: security)
- **Goal:** put in place the CSP, SRI, reproducible builds, the signed manifest and service worker update verification.
- **Outputs:**
  - Final headers, `vite-plugin-sri3`, and the third-party request test.
  - `scripts/build-manifest.mjs`, `verify-build.mjs` and `release.yml` with cosign.
  - The service worker checks the manifest signature before it activates an update, and shows a "New version" notice.
- **Acceptance:**
  - Two clean builds produce identical hashes.
  - A tampered asset is refused by the service worker in an E2E test.
  - The CSP evaluator reports no unsafe directives other than `wasm-unsafe-eval`.
- **Depends on:** WP-07 and WP-10.

### WP-18 Preview and prod environments 🧑 (checkpoint: a human creates cloud resources)
- **Goal:** create the real Cloudflare resources.
- **Outputs:**
  - D1, R2 and DO resources for preview and prod, the custom domains and Access on preview.
  - Email Service onboarding with SPF, DKIM and DMARC.
  - The backup cron Worker, alerts and the spending limit.
  - `deploy.yml`.
- **Acceptance:**
  - Preview deploys from `main`.
  - Smoke E2E tests pass against preview.
  - A backup lands in R2 and a test restore succeeds.
- **Depends on:** WP-17. Needs the domain name decision and account access.
- **Note:** agents prepare the config and runbooks. A human runs the commands that create resources and spend money.

### WP-19 MVP pilot gate 🧑
- **Goal:** decide whether the MVP is ready to pilot with 3–5 families.
- **Outputs:**
  - A performance report on a 5k-person tree.
  - An accessibility audit.
  - A restore drill.
  - A threat-model walk-through against the crypto spec.
  - A pilot runbook.
- **Acceptance:** the human signs off.
- **Depends on:** WP-11 through WP-18.

## Stage 4: Differentiators

### WP-20 Same-person proposals and approval 🧑 (checkpoint: UX and security)
- **Goal:** implement brief decision 9. A user marks two people in different trees as the same person. The link stays private to that user until an editor of each tree approves it.
- **Outputs:**
  - A private `SamePersonLink` stored in the user's own encrypted space.
  - "Propose to both trees", which sends an envelope encrypted to each tree's editors through `same_person_proposals`.
  - An approval inbox for editors.
  - Approval writes the link into that tree's op log. Rejection notifies the proposer without revealing who rejected it.
- **Acceptance:**
  - E2E with three users and two trees: the link stays private until approved, is written to one tree after one approval, and is written to both after both approvals.
  - The server stores only ciphertext and status (plaintext test).
- **Depends on:** WP-14 and WP-16.

### WP-21 Cross-tree match suggestions (on the device) 🌙
- **Goal:** suggest probable same-person pairs across the trees a user can see.
- **Outputs:** candidate scoring that combines name similarity, date overlap, parent and partner overlap and place. Suggestions appear as review cards that feed WP-20.
- **Acceptance:**
  - Precision of at least 0.8 at the top 5 on a synthetic duplicate set.
  - No network calls during matching (a Playwright request assertion).
  - Matching 10k × 10k people takes under 3 s in a Worker.
- **Depends on:** WP-05 and WP-20.

### WP-22 Cross-tree relationship finder 🌙
- **Goal:** answer "how are we related?" across trees, such as "Wanjiru is your second cousin once removed".
- **Outputs:** the finder walks approved same-person links between trees, and private links for the user's own view, labelled "based on your private link".
- **Acceptance:** golden cases spanning two and three trees, and the finder never uses links the user cannot see.
- **Depends on:** WP-04 and WP-20.

### WP-23 Suggestion review pipeline 🌙
- **Goal:** create one review step for changes that do not come from the tree's editors: relatives with the "suggest" role now, and voice later.
- **Outputs:** the "See and suggest changes" role, a suggestion inbox and a review card with accept, edit or reject. Accepting applies the change as normal ops.
- **Acceptance:** E2E tests where a suggester proposes three edits and an editor accepts two and rejects one. The audit trail shows the source of each change.
- **Depends on:** WP-12 and WP-14.

### WP-24 Print: wall chart template 🌙, then 🧑 on visuals
- **Goal:** a poster-size chart of a branch, rendered on the device.
- **Outputs:** a react-pdf template that reuses the WP-13 layout, with A3, A2 and A1 sizes, a choice of root and generations, and embedded Noto fonts.
- **Acceptance:**
  - The PDF has the expected page size.
  - The text can be extracted, which shows it is vector.
  - Rendering fixture #7 takes under 5 s in a Worker.
  - Rendering makes no network requests.
- **Depends on:** WP-13. Can run in parallel with WP-25.

### WP-25 Print: flipbook template 🌙, then 🧑 on visuals
- **Goal:** a multi-page A5 or A4 family book with one family unit per spread and an index of names.
- **Acceptance:** the page count is deterministic for the fixtures, and the index links resolve.
- **Depends on:** WP-03 and the print-templates base from WP-11.

### WP-26 Print UI and export 🌙
- **Goal:** let the user preview, choose options and save or share the PDF. Brief decision 7 requires any print-shop path to be an explicit export by the user.
- **Outputs:** the print screen, Web Share or download, and a plain-words warning that "a printed copy is not encrypted".
- **Acceptance:** E2E tests export both templates on WebKit and Chromium.
- **Depends on:** WP-24 and WP-25.

**Later, not scheduled:** voice entry (deferred by brief decision 11). It will feed WP-23's review step through `source: 'voice'`.

## Stage 5: Go to market

### WP-27 Marketing site and waitlist 🧑 (checkpoint: copy and brand)
- **Goal:** an Astro site that explains the product and collects sign-ups.
- **Outputs:**
  - Pages: Home, How it works, Privacy and security, FAQ, and Privacy policy. The site has no pricing page, because the app has no business model.
  - A waitlist form that posts to `api` `/api/waitlist`, with Turnstile, double opt-in email and unsubscribe.
  - The site's CSP and an Open Graph image.
  - After launch, the call to action changes to "Start your family tree" and links to `app.<domain>/signup`.
- **Acceptance:**
  - Lighthouse scores 95 or above for performance and accessibility.
  - The form works with JavaScript disabled, through a progressive-enhancement POST.
  - Waitlist rows hold only the email address, the source and a timestamp.
- **Depends on:** the brand output (name, palette and type), and WP-07 for the endpoint. It can start during stage 3.

### WP-28 Verification page 🌙
- **Goal:** `/security/releases` lists every release with its manifest hash, cosign bundle and rebuild instructions.
- **Outputs:** a step in `release.yml` that commits release data to the site and redeploys it.
- **Acceptance:** the page lists the latest tag, and following the documented steps reproduces the hash.
- **Depends on:** WP-17 and WP-27.

### WP-29 Walkthrough recordings from the real app 🌙 (after the first run is approved)
- **Goal:** produce screen recordings of the real app that can be regenerated whenever the UI changes.
- **Outputs:**
  - A Playwright project `walkthrough` in `e2e/walkthroughs/`. It runs against **preview** with synthetic families, `viewport 390×844`, `deviceScaleFactor: 2`, `recordVideo` at 1170×2532, and `page.clock` fixed to a set date.
  - A `step(caption, action)` helper that paces each action at 600–900 ms, shows a visible tap indicator and records the start and end time of each step. The indicator is injected through `addInitScript` in a separate context that is used only for this project.
  - For each flow, the helper writes a WebVTT caption file and a JSON of chapter times next to the `.webm`.
  - Recorded flows: first tree in 3 minutes, sharing with a relative, "How are we related?", same-person approval, and printing a wall chart.
  - `ffmpeg` converts each recording to MP4 at 30 fps. Run everything with `mise run video:walkthroughs`.
- **Acceptance:**
  - Each flow produces an MP4, a VTT and a chapters JSON.
  - Re-running produces videos of the same length to within 2%.
  - The recordings contain no real data, because the seed is checked.
- **Depends on:** the features shown, WP-18 for preview, and the brand for the app's final look.
- **Checkpoint:** a human approves the first set of cuts. Later re-records run overnight on each release.

### WP-30 Explainer videos with HyperFrames 🧑 (checkpoint: creative review)
- **Goal:** polished, captioned explainers of 45–90 s for the site and social posts: "What it is", "Your tree stays private", and "Find out how you're related".
- **Inputs:** the WP-29 MP4s, VTTs and chapter times, the brand kit, and a script for each video written from the product spec.
- **Outputs:**
  - One HyperFrames project per video in `videos/<slug>/`, created with `npx hyperframes init`, with the app recordings as `<video>` clips inside a device frame.
  - Title cards and a simple animated diagram of how encryption works ("only your family has the key").
  - Captions that follow the HyperFrames `embedded-captions` and `captions-overlay` rules, with the verbatim caption track built from the script.
  - Exports at 1920×1080 for the site and 1080×1920 for social posts.
  - Music and voiceover only if the user approves them (see Decisions needed).
- **Acceptance:**
  - `npx hyperframes check --json` reports no violations.
  - Renders are deterministic.
  - Captions are readable at a phone viewing size.
  - A human approves the cut.
- **Depends on:** WP-29 and the brand.

### WP-31 Launch 🧑
- **Goal:** open sign-up in waves from the waitlist.
- **Outputs:**
  - Invite batches, for example 100 a week, sent through the Mailer.
  - A status page and a support inbox, routed through Email Routing.
  - Monitoring dashboards from `deployment.md`.
- **Acceptance:** the human gives the go-ahead after the WP-19 pilot learnings are folded in.
- **Depends on:** WP-19, WP-27, WP-28 and WP-30.

## Overnight vs checkpoint summary

| Mode | Packages |
|---|---|
| 🌙 Overnight (unattended; CI green means done) | 01, 03, 05, 06, 07, 09, 12, 15, 16, 21, 22, 23, 26, 28, plus 29 after its first approval |
| 🌙 then 🧑 (runs unattended, but a human checks wording or visuals before release) | 04, 13, 24, 25 |
| 🧑 Checkpoint before dependent packages start | 02 (crypto review), 08 and 14 and 17 (security), 10 (look and feel), 11 (test with an elder), 18 (creating cloud resources), 19 (pilot gate), 20 (UX and security), 27 (copy), 30 (creative review), 31 (launch) |

## Decisions needed

1. **Is the within-tree relationship finder part of the MVP? (recommended: yes).** The brief puts the finder in stage 4. The product MVP scope makes "How are we related?" within the visible trees the core value moment. I scheduled the within-tree finder (WP-04 and WP-16) in stage 3 and the cross-tree finder (WP-22) in stage 4. *Recommendation: keep this split.*
2. **Who reviews crypto at WP-02, WP-08 and WP-14.** *Recommendation: a separate review agent with the crypto spec, then the user. Before a public launch, pay for an external audit of `packages/crypto` and the invite and key hand-off flow.* An audit is a cost, not a business model, so it does not conflict with decision 10.
3. **Voiceover on the explainer videos: none, synthetic, or a recorded human voice.** *Recommendation: captions-first with music and no voiceover for v1. Many viewers watch muted, and it avoids a voice-licensing decision. Add a human voice in Swahili and English later.*
4. **Pilot families for WP-11 and WP-19.** The user must recruit 3–5 families, including at least one elder of 60 or older and one polygamous family structure.
