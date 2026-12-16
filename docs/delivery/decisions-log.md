# Delivery decisions log

Builders record here the choices they made when the docs conflicted or something blocked them. Each entry names the work package, the choice, why, and how to reverse it.

## WP-01 Monorepo scaffold (2026-11-28)

1. **Sync uses Yjs, not the record CRDT.** Brief decision 19 wins over the stack spec's own record CRDT (decision 24). `packages/sync` depends on `yjs` 13.6.33 and keeps it behind its own interface.
2. **Package scope stays `@tawi/*`.** `repo-layout.md` uses it, and brief decision 18 makes "Connections" the internal codename. The product name Tawi appears in the README, page titles and the root package name. To reverse: find and replace `@tawi/` across `package.json` files, imports, `mise.toml` and `.oxlintrc.json`.
3. **API tests run in Node for now, not in workerd.** `@cloudflare/vitest-pool-workers` 0.23.0 (latest) needs Vitest 4, and the stack pins Vitest 5.1.2. The health test calls the Hono app with `app.request()`. WP-07 must either pin Vitest 4 in `apps/api` only or wait for a pool-workers release that supports Vitest 5.
4. **Libraries have no build step.** Each package in `packages/` exports `./src/index.ts`. Vite, wrangler and Vitest compile it directly. Add a build only if something outside the monorepo needs to consume a package.
5. **Lint ignores live in `.oxlintignore`.** The `lint` task runs `oxlint --ignore-path=.oxlintignore .`. The ignore file skips `**/lint-fixtures/**`, and `apps/api/test/lint-rules.test.ts` lints the fixture with `--no-ignore` and expects `no-restricted-imports` to fail it. Patterns in `.oxlintrc.json` `ignorePatterns` cannot be bypassed that way, so do not move the fixture ignore there.
6. **`apps/api` blocks all of `@tawi/crypto`.** WP-02 has not defined which modules hold keys yet. If the API later needs non-secret helpers (for example, envelope header parsing), export them from a separate subpath and narrow the rule in `.oxlintrc.json`.
7. **`@cloudflare/workers-types` is pinned to 5.20261127.1.** pnpm's minimum release age (one day) blocks the newest daily build, and wrangler 4.169.0 needs at least this version. Bump it with wrangler.
8. **`apps/api` loads both Workers and Node types.** Tests need Node (`node:child_process`), and the Worker needs `Fetcher`. The two `URL` types conflict, so API tests must not pass a WHATWG `URL` to Node APIs. If this gets in the way, split a `test/tsconfig.json`.
9. **Placeholders for later packages.** `scripts/build-manifest.mjs` hashes `apps/app/dist` into `dist-manifest.json` without signing (WP-17 finishes it). `scripts/verify-build.mjs` exits with an error until WP-17. The e2e smoke test uses Playwright's `request` fixture only, so CI installs no browsers yet; WP-10 or WP-15 add the WebKit and Chromium projects and `playwright install --with-deps`. `ci.yml` has no bundle-size check yet because `main` has no baseline. `deploy.yml` and `release.yml` belong to WP-18 and WP-17.
10. **Wrangler telemetry is off.** `mise.toml` sets `WRANGLER_SEND_METRICS=false`, in keeping with the no-third-party-requests rule.

## WP-03 Domain model (2026-11-29)

1. **Effect Schema, not Valibot.** The roadmap says Valibot; brief 26 wins. Every stored or sent type is a schema in `@tawi/domain` and its TypeScript type derives from it. Derived, in-memory shapes (`DateInterval`, `ReviewIssue`, `RecordRef`) are plain types.
2. **The Yjs mapping lives in `packages/sync`** (`src/mapping.ts`), not in `domain`, because brief 19 keeps Yjs behind the `sync` interface. `domain` has no Yjs dependency. WP-06 builds on this file.
3. **Writes apply a difference.** `writeTreeChange(doc, before, next)` writes only what changed between two states, so a stale caller does not revert remote edits and fields from newer app versions survive. A document with a higher `schemaVersion` is read-only.
4. **Suggestion sources are `relative`, `match`, `same-as`, `import` and the reserved `voice`.** `relative` replaces the architecture's `viewer-edit`. The roadmap's `manual` is not a suggestion: an editor's own edit runs as a command.
5. **A same-person side is `private`, `pending`, `approved`, `rejected` or `cancelled`.** The roadmap's "proposed" is `pending`. `cancelled` covers losing access before posting.
6. **A same-person summary holds the name, birth year (or year range) and parents' names.** `data-schema.md` allows a death date and an exact birth date; brief 21 does not, so the default leaves them out.
7. **Edit patches merge.** In `PersonPatch`, `UnionPatch` and `ParentLinkPatch` an absent field stays and `null` clears. The `names`, `events`, `facts` and `mediaRefs` maps merge key by key, so a stale suggestion cannot drop what someone else added. Patches cannot set `removed`; use `removeRecord`.
8. **Removing a person also tombstones their unions, parent links and same-person links.** Without this, every removal raised "please review" cards. Those cards now appear only when two offline edits collide.
9. **"0 to 2 known parents" limits birth parents only.** A child may also have adoptive, step, foster, guardian or unknown-type links, as `domain-model.md` says.
10. **The open end of a "before" or "after" date proves nothing.** It raises no review card, and a person born "after 1900" with unknown status counts as living.
11. **Six hand-built families, not 50.** The roadmap asks for 50; the WP-03 brief asked for reusable named cases plus the 5,000-person generator. WP-04 adds golden families as it needs them.
12. **Not built yet:** commands for places, sources, notes and media (WP-12 can add them beside the existing commands), merging duplicate people, and Hebrew date intervals (stored, not converted).
13. **The 5,000-person document is larger than `data-schema.md` §2.7 estimates:** 5.8 MB, 1.2 MB gzipped, against 1.42 MB and 164 KB. The synthetic tree has birth and death events, 7,800 parent links and random ids. WP-06 should measure load and snapshot cost on a low-end phone.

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

## WP-02 Crypto core (2026-11-29)

Byte layouts are in `packages/crypto/FORMATS.md`. To reverse a format choice, add a new version
byte and keep the old reader.

**Differences from the specs**

1. **Formats are a fixed binary layout, not CBOR** (`crypto-design.md` §3, `data-schema.md` §2.3). This keeps one encoding per value and no CBOR dependency in the audited code.
2. **The envelope header has a `counter`** (per kind, stream and device) and a zero `flags` byte. The counter lets a receiver reject replayed and reordered envelopes. WP-06 and WP-09 must persist it.
3. **The crypto package does not compress snapshots.** The envelope body is opaque; WP-06 deflates snapshots before sealing.
4. **The key bundle uses `kdf(UMK, 4, "bundle__")`**, not the UMK itself, so each use of the UMK has its own key.
5. **Invite links are `#1.<inviteId>.<secret>`** (`1c.` with a spoken code), so the format can change later. The binding MAC also covers the invitee's account id.
6. **Documents store the blob key sealed under the tree key** (`sealBlobKey`), not raw, so callers never hold key bytes. `MediaAsset.blobKey` in `@tawi/domain` is a `Uint8Array` and fits the sealed value, but its comment says "32-byte secretstream key". WP-12 should update the comment. The reviewer may prefer raw keys, which would need an export function.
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
15. **`apps/api` still cannot import any of `@tawi/crypto`.** `@tawi/crypto/wire` is server-safe. WP-08 or WP-09 should narrow the rule in `.oxlintrc.json` when the Worker needs it.

**Where the merged API contract (WP-07) needs to change in WP-08**

- `NewDevice.certificate` is typed as a 64-byte `Signature`. `issueDeviceCertificate` returns the signed fields followed by the signature (about 150 bytes), so a client can verify it without rebuilding the fields.
- The login, account and kit payloads call the field `authVerifier`. The client must send `authKey` and the server must store and compare `SHA-256(authKey)`. If the client sent the verifier itself, a leaked database would be enough to log in.
- Blob uploads fit the contract: a whole encrypted blob has a Padmé length, and a test checks this against `isPadmeSize`.

**Design gaps for the crypto review**

16. **A malicious server can forge a whole trusted-relative recovery.** It knows the request's public key, and sealed boxes are anonymous, so it can send shares of a secret it chose, with matching wrapped keys and identity keys. Suggested fix for WP-11: after recovery, show the safety code and have a trustee confirm it matches the one they already hold.
17. **A 6-digit spoken code does not resist offline guessing** by someone who holds both the link and the sealed payload: 10^6 Argon2id runs at about 80 ms each is roughly a day on one core.

## WP-10 App shell (2026-11-29)

1. **Solid equivalents for the React libraries in the original stack spec** (brief 26). `@solidjs/router` 2.0.1 replaces TanStack Router, and Solid signals replace Zustand. `dexie-react-hooks` has no replacement yet; WP-12 should wrap Dexie's `liveQuery` in a signal. Long lists and tree layout libraries wait for the packages that need them. Primitive behaviours come from `@ui-sdk/solid` and `@ui-sdk/core` 0.1.0-beta.17 (beta, pinned exactly; the agent skill is recorded in `skills-lock.json`).
2. **Fonts are Archivo and Atkinson Hyperlegible Next** (brand). Noto Sans was the original recommendation. Both are self-hosted through `@fontsource-variable`.
3. **Sizes follow the brand tokens.** *(Superseded 2026-12: the default is now 18/24/28 px text and 48 px targets; 20 px text and 56 px targets are Simple mode.)* Body text is 20/24/28 px (Normal, Bigger, Biggest) and targets are 56 px. This replaces the roadmap's 48 px targets and the 18/20 px pair in `screens.md`. The header and tab captions stop growing at 21 px so that four tabs still fit a 390 px phone.
4. **The CSP now names a Trusted Types policy, `tawi`.** WP-07's policy requires Trusted Types but named only `default dompurify react-pdf`, which would leave the app blank in Chrome. `apps/app/src/pwa/trusted-types.ts` creates `tawi`, gives it to Solid for compiled templates, and lets it sign only `/sw.js`. I changed `apps/api/src/http/security-headers.ts` and `_headers`. `deployment.md` still shows the old line. We did not use a `default` policy, because it would apply to every string sink on the page. WP-18 or the API owner can drop `react-pdf` and `default` once print no longer needs them.
5. **The app registers the service worker itself.** `virtual:pwa-register` passes a plain string, which Trusted Types refuses. A new version waits until the person taps "Update now". Signature checks in `sw.ts` stay stubbed until WP-17.
6. **The offline page is cached as `/`, not `/index.html`.** Workers Static Assets redirects `/index.html`, and the redirect made the service worker's install fail on localhost.
7. **Nothing can be stored unencrypted.** `data/vault.ts` is the seam for `@tawi/crypto`. Until WP-08 supplies a real vault, `lockedVault` refuses every write. The Dexie stores follow `data-schema.md` 2.8.
8. **Settings live in `localStorage`** (writing size, light or dark, less movement, simple mode). They are device preferences, never family data. `public/boot.js` reads them before the app starts.
9. **Simple mode is partial.** It cuts the tabs to Family and Me, opens Family as a list, and makes Home the list too, with a search field and "How are we related?". Connections and Couple check are not reachable in Simple mode.
10. **`@solidjs/web` templates and UI SDK styles work under `style-src 'self'`.** The empty `<meta property="csp-nonce">` in `index.html` makes UI SDK use constructed stylesheets. `vite.config.ts` excludes `@ui-sdk/core` from dev pre-bundling so there is one copy of it.
11. **Lint no longer loads the `react` plugin.** Nothing in the repo uses React, and its immutability rule rejects Solid refs.
12. **End-to-end tests.** Flashwright runs Chromium against `http://localhost:8787` and WebKit against `https://localhost:8788`, because WebKit applies `upgrade-insecure-requests` to localhost. Accessibility checks use `axe-core` directly instead of `@axe-core/playwright`. A test measures every target instead of the roadmap's component tests. Lighthouse was not run.
13. **Illustrations have a slot but are not wired.** `ui/illustration.tsx` holds one empty map. `@tawi/illustrations` landed on `main` while WP-10 was in progress.
14. **`sharp` 0.35.5** (already locked for the site) renders the PWA icons, so no package needs an exception to pnpm's minimum release age.

## WP-04 Relationship finder (2026-11-29)

The finder is `packages/domain/src/relationship/`, not a new `kinship` package. `repo-layout.md` gives
the finder to `domain`, it needs only `TreeIndex`, and `domain` is marked `sideEffects: false`, so
bundles that do not import it do not carry it.

**Differences from `domain-model.md` §6 and the roadmap**

1. **The API is `findRelationships(index, a, b)` and `checkCouple(index, a, b)`**, not `findRelationship(graph, a, b)`. A cross-tree merged graph (WP-22) only has to provide a `TreeIndex`.
2. **Blood, marriage, step and foster routes are always searched together** (brief 22 beats §6.4's "only if no blood tie").
3. **A couple of common ancestors needs no union.** Two ancestors reached by identical paths are both parents of the same two people. Without this, children of parents who never married came out "may be half".
4. **A step relationship needs the marriage to overlap the child's life.** A husband who died, or a wife divorced, before the child was born is "mother's husband" or "father's former wife", not a step-parent.
5. **Co-wives need marriages that may have overlapped.** When dates or deaths show they did not, the label is "other wife of the same husband".
6. **Unmarried partners get no in-law or step words**: "father's partner", "daughter's fiancé".
7. **`great-uncle` and `great-nephew`**, not `grand-uncle` and `grandnephew`, so the two ends match. Two generations further is `great-great-uncle`.
8. **Three or more birth parents share the child's genes** (1/3 each for three), so `r` stays at or below 1. An `unknown` link gets only what the birth links leave: nothing when two birth parents are recorded. The report lists these children in `conflicts`.
9. **The list holds at most 100 entries of each type**, closest first, besides the 64 paths per ancestor. `r` counts every route found.
10. **Added:** "child's mother" (or father) for people with a child and no union; a "connected through other family members" chain when nothing else matches; foster siblings from either end.
11. **"Double" applies only to relationships with no shared ancestor.** Two in-law routes with one name stay two entries.

**Decisions needed (defaults chosen, easy to change)**

12. **The couple check says "Related" up to third cousins** (`CLOSE_RELATIVE_R` = 1/128) and "Not closely related" beyond, while still listing the distant tie. A "may be half" tie is judged as if full. Some families forbid any known relative; the user or a pilot elder should confirm the line.
13. **Clan is compared only when both people have a `clan` fact.** It is not inherited from a parent, because the rule differs between communities.
14. **40 golden labels await a human who knows the families** (roadmap checkpoint): `packages/domain/test/golden/kinship-labels.txt`.

**Not done**

15. **Swahili and Kikuyu namers.** `naming/locales.ts` has one empty slot per concept and `namerFor` falls back to English. Both need native speakers, and both will need a function over the path, not a word list.
16. **Heavy intermarriage can exceed 50 ms.** The synthetic tree answers in under 5 ms. A 1,000-person tree where villages of 20 marry each other takes about 20 ms at 9 recorded generations, 100 ms at 10 and over 1 s at 12 or more. WP-16 should run the finder in a Web Worker.

## WP-05 Name search (2026-11-29)

Rules, ranking and timings are in `packages/search/README.md`.

**Differences from the specs**

1. **Search is its own package, `packages/search` (`@tawi/search`).** `repo-layout.md` and the roadmap put `normaliseName()` and the index builder in `domain`. A separate package keeps MiniSearch out of bundles that only need types. `normaliseName` is exported from `@tawi/search`.
2. **Only MiniSearch's radix tree (`minisearch/SearchableMap`) is used, not its `MiniSearch` class** (`search-and-matching.md` §1 and §2.6). The package keeps the postings and ranks hits itself. With `MiniSearch.search()`, a query on 50,000 people took 45–315 ms, because it scores and allocates a result for every match; now the slowest takes under 30 ms. Strict exact > prefix > phonetic > fuzzy tiers leave no use for its BM25 score or field boosts. To reverse: rewrite `postings.ts` and `match.ts` over `MiniSearch`.
3. **The saved index is the package's own JSON, not `MiniSearch.toJSON()`.** It holds each person's strings; keys are recomputed on load. `INDEX_VERSION` must be bumped when folding, keys, aliases or entry contents change.
4. **Caching the index (`search-and-matching.md` §2.7) buys little.** Loading (1.1–1.6 s for 50,000) costs nearly as much as building (1.3–1.9 s), and the app still calls `setTree` afterwards. No state vectors are needed: `setTree` compares entries and re-indexes only what changed.
5. **Incremental updates go through `setTree(treeId, wholeState)`**, not per-person add and remove calls. `sync` reads a fresh tree after each change, and a rename also changes the relatives' entries. An update costs about 35 ms at 5,000 people and 350 ms at 50,000, so run it in a Web Worker.
6. **Particles are kept and made optional in queries**, not dropped (§2.1.6), because Ben, Le and Wa are also names.
7. **Typos allowed:** 1 for words of 4–5 letters and 2 from 6, plus swapped letters, instead of `fuzzy: 0.2` for words over 4 letters.
8. **A spelling-variant key was added above the African consonant key** (§2.3). The consonant key is built from it and needs 3 letters. Double Metaphone codes need 3 letters too.
9. **No `any-ascii` and no Wade–Giles rules** (§2.1.5, §2.4). `createSearchIndex({ transliterate })` accepts a transliterator, so the app can load one lazily. Alias clusters cover common surnames.
10. **Years** are the written birth years plus the years of an approximate range and of death, not `b1938` and decade tokens.

**Not done**

11. **The alias clusters need review by native speakers.** Pairs that were doubtful were left out.
12. **Not measured on a low-end phone.** At 50,000 people the index alone takes about 100 MB of heap on a Mac; check this on a 2 GB Android phone with brief 12's test.

## Crypto review #1 fixes (2026-11-29)

The design is in `crypto-design.md`, the layouts in `packages/crypto/FORMATS.md`, and the finding-by-finding status in `crypto-reviews.md`. Choices that differ from the review's wording:

1. **Format version stays 1.** Many layouts changed, but nothing was ever stored in them.
2. **The log chain hashes with SHA-256**, not BLAKE2b, so the Worker can check `prevHash` with WebCrypto and no libsodium.
3. **Log entries carry the signer's device certificate**, so a replay needs nothing from the server but the log.
4. **Removals stay separate from rotations** (as the review lists them); replay rejects a log that ends before the rotation.
5. **Cutoffs name device signing keys**, not device ids, which two accounts could share.
6. **The recovery requester proves possession with a secret derived from the request key** (server stores its hash), not by opening a challenge sealed to them, so the Worker needs no libsodium. Only the holder of the request's secret key can derive it.
7. **Request words: six words**, not commit-then-reveal.
8. **The details key rotates with the tree key**, same epoch numbers, and has its own envelope kinds, including `details-inbox`.
9. **The passkey PRF salt is one fixed app-wide value**, so `createPrfSalt` is gone.
10. **`devices.add` became `devices.enrol`**, which takes the short-lived enrolment session every sign-in now returns.
11. **OPAQUE is deferred** again (crypto-design §3.3).
12. **WP-02 note 8 is settled:** the safety code is 30 digits. Notes 16 and 17 are addressed (H1, M3).

## WP-12 Tree editor and simple list view (2026-11-29)

Screenshots from this work were retired in the 2026-12-01 docs cleanup. `docs/design/screens/` holds the current screens.

**Storage**

1. **Dexie, not y-indexeddb.** y-indexeddb writes Yjs updates itself, so it has no place to encrypt them. The app seals the whole document state into `docs`, and the account id, tree id, "which person is me", recent people and hidden cards into `device`. Each save merges the stored state first, so two tabs do not erase each other. Every change rewrites the whole document; WP-06 and WP-09 should store updates instead.
2. **Nothing is encrypted yet.** `apps/app/src/data/vault.ts` sets `deviceVault = plaintextVault`. No real family may use a build until WP-11 replaces it, and WP-11 must migrate or discard the plain rows.
3. **Restricted fields (brief 29) go through `packages/domain/src/details.ts`.** Screens read dates, places, notes and cited sources through `personDetails` and `unionDetails`, and write life events through `setLifeMoment`. Union dates and citations are still written with `editUnion` and `editPerson`. `validateTree`, the finder and search read events directly, which works if the details document is laid over the main one as `data-schema.md` 2.2 describes.
4. **Undo writes the opposite difference.** Undoing an addition marks the added people and links removed instead of deleting them (`data-schema.md` 2.2); an undone addition does not show in "Recently removed", only a deliberate removal does. Places, notes and sources are deleted. Only the newest message has an Undo button; "Undo the last change" in the header menu walks further back. The undo stack lasts until the app closes.
5. **A production build starts empty** ("Add my name"). Only the dev server seeds the polygamous sample family. The e2e tests write that family straight into IndexedDB (`e2e/tests/family-data.ts`), so WP-11 must update them when the vault encrypts.
6. **"Me" is a device setting**, not part of the tree. A person's menu has "This is me".

**Screens**

7. **A year is typed, with an "About that year" switch**, instead of the year picker in `screens.md` 8. "Before", "after" and "between" dates are shown and kept, but cannot be made here.
8. **A new partnership defaults to "Married, the traditional way", status "Not sure".** The status and start year are folded away.
9. **Not built:** relatives' suggestions (screen 10, needs sharing, WP-23), photos, the "Private details" section, free-text gender, and editing a person's second and later name records (they are shown). The duplicate warning only compares first names among one parent's children. Sources are a single "Who told you this?" box.
10. **"Please check" cards come from `validateTree`.** "This is right" hides a card on this phone only.
11. **Domain additions:** place, note, source and media-reference commands, `restoreRecord`, "add a relative" commands (`relatives.ts`) that keep partners ranked, and the violation codes `record-in-use`, `blank-text` and `place-cycle`.

**Fixes and limits**

12. **WebKit "Importing a module script failed".** `@ui-sdk/core` imports its bottom sheet from an idle callback with no `.catch`. WebKit has no `requestIdleCallback`, so the import starts at once on every page, and rejects if the page is left before it loads. `vite.config.ts` now puts the UI SDK in a chunk loaded with the app, so that import needs no request. Other lazy chunks still split. We did not patch the dependency; the library should handle the rejection upstream.
13. **Bundle:** about 307 KB of gzipped JavaScript on first load, up from about 135 KB, from Yjs, Dexie, the domain with Effect Schema, five illustrations and the screens. CI still has no size budget.
14. **A second Save is ignored while the form is closing**, because a double tap could add a person twice.
15. **E2E tests choose from the header menu with the keyboard.** On phones the menu is a sheet, and a scripted tap during its slide is ignored or drags it closed.
16. **Open: the WebKit offline test failed twice** in early full-suite runs ("FetchEvent.respondWith received an error"). It did not fail in later runs, including 40 parallel repeats, and the cause is not known.
17. **The finder's 50 ms timing test (WP-04) is sensitive to load.** `relationship.perf.test.ts` failed twice in `mise run test` with the machine's load average near 20 (50.4 ms), then passed. WP-12 did not change the finder.

## WP-06 Sync core (2026-11-29)

**Scope**

1. **Yjs sync, not the roadmap's op log** (brief 19 and 24): no hybrid logical clocks, `applyOps` or `compact`. `packages/sync` now has the document layout (`.`), the engine (`./engine`: replica, session, client), the wire messages (`./protocol`, Effect Schema, binary frames) and an in-memory server with a test family (`./testing`).
2. **The app does not use the engine yet.** It has no accounts or keys before WP-08/WP-11. It uses the two documents and stores each change as a small update (Dexie version 2, table `updates`, folded into `docs` after 100 rows). WP-11 or WP-09 implements `SyncStore` over IndexedDB.

**Documents**

3. **New layout, no schema version bump** (`data-schema.md` 2.2 and 2.7). Nothing real is stored in the old one. A development phone with a tree from an earlier build shows an empty family: clear the site data.
4. **What counts as private** for a living person is listed in `data-schema.md` 2.2. The choices the spec left open: only `clan`, `ageSet` and `totem` facts are public; gender and imported extensions are private; portraits and photos are public, documents and recordings private; parent-link dates and sources are private when either end is living; places, sources and media that nothing uses sit in the details document.
5. **`Person.hidden` added** to `@tawi/domain`. No screen sets it yet.
6. **Not built:** a birth year in the main document if the owner allows it (no setting exists); resealing a blob key under the details key when media moves (no photos yet).
7. **Marking someone living or hidden does not erase history.** The server keeps every update (brief 32), so someone who joins later with only the main key could recover the earlier values with a modified app. A new snapshot does not help. This needs a decision before pruning or hidden people ship.
8. **An app with details access should call `settleDetails` after catching up**, to move what an editor without details access could not (for example someone they recorded as dead).
9. **An editor without details access** gets `needs-details` when a change adds an exact date, place or note of a living person, including for a new person whose status is "not sure".

**Engine**

10. **Client ids are stricter than crypto-design 6.4.** A device claims its session's client id before sending anything, and every struct of an update must be under an id its sender owns. An update that continues changes this device never got is refused as `incomplete`, not blamed on spoofing.
11. **A gap is fetched again from the start**, once per connection, before it is reported.
12. **`role` rejections are handled like `epoch-stale`.** Updates a device may no longer send go back to pending, so they do not block the rest; a snapshot or inbox item it may no longer send is dropped with a warning.
13. **`rebuild()` is not automatic.** After a `work-left-out` or `history-conflict` warning, a phone that held the dropped change refuses that author's later changes until the app calls `rebuild()` and reconnects. The author's own phone starts a new client id, so new phones read its later changes. A later edit of a field the dropped change had set can still stay pending elsewhere.
14. **Snapshots** can be written and shown (`writeSnapshot`, `openSnapshot`), but nothing triggers them and the engine never applies one.
15. **Access changes need a new replica:** a `reopen` event follows a gain or loss of details access.

**Measured limits**

16. On the 5,000-person tree a change takes 60 to 80 ms to write (the split walks the whole tree) and the app then rereads the tree in about 180 ms, on a Mac. Expect several times that on a cheap phone; incremental reading is the next thing to do if it hurts.
17. **Two phones adding a birth to one person leaves two birth events**, and `checkPerson` then refuses most edits of that person (`duplicate-life-event`). Found by the interleaving test; the domain or the app should offer a way to pick one.

## WP-13 Tree view (2026-11-29)

Screenshots from this work were retired in the 2026-12-01 docs cleanup. `docs/design/screens/` holds the current screens.

**Layout**

1. **Dagre places blocks, not single people** (`apps/app/src/chart/`). A couple is one block, so partners always stand side by side. A person with several partners stands above them, with one block per household, in rank order. Brothers and sisters with no family of their own stack in one column. We then draw our own lines.
2. **Each household has its own saffron-banded panel** that holds the partner, that household's children and their descendants. The band says "First wife", "Second wife". In a wide household the band's title slides to stay on screen and adds the partner's name.
3. **Dagre's rows are moved up after layout** (`closeUp`), because a tall column of one mother's children would otherwise push everyone else's grandchildren far down.
4. **What is drawn:** 2 generations up and down (1 to 4 from the menu, "Generations shown"), partners, brothers and sisters, and co-wives with their children. Hidden relatives show as a "+ 4 children" button under the card. At most 300 people are drawn.
5. **A child's line** is solid when born to both parents, dashed and labelled for adopted, step, foster or guardian, and dotted for "not sure". A dashed saffron partner line means no marriage is recorded.

**Screen**

6. **Our own pointer, wheel and keyboard handling instead of d3-zoom** . It is about 100 lines and nothing but Solid touches the SVG.
7. **Layout always runs in a Web Worker** (`chart/layout.worker.ts`). `pwa/trusted-types.ts` now signs the worker's address as well as `/sw.js`, and `vite.config.ts` builds workers as ES modules.
8. **The bottom bar has four buttons** (Find, Me, Smaller, Bigger) instead of one primary button (screens.md rule 1). "Add someone" moved to the header menu. The `/family/tree` placeholder left `screens/registry.ts`.
9. **Tap opens the person's page.** To centre someone else, use Find, "Show in the tree" on their page, or "Show the tree" from the list. Back returns to the same view.
10. **Opening zoom is 85% to 100%**, so names stay near full size; a large family does not fit the screen. The writing-size setting also enlarges the cards.
11. **One person alone** is offered "Add a parent", "Add a partner" and "Add a child"; screens.md asks for separate mother and father cards, but the parent form already asks.
12. **Cards show no photo**, since photos are not built.
13. **Not an ARIA tree.** A child has two parents, so tree roles would mislead. Each card is a link with a spoken description of its ties; one card is in the Tab order and arrow keys move to relatives. The list view is the parallel structure.

**Checks and fixes**

14. **Bundle budget:** `scripts/check-bundle.mjs` runs in `mise run build` and fails above 320 kB of gzipped first-load JavaScript, or if the tree view joins the first load. Today it is 304.4 kB. The tree view is 9 kB plus a 54 kB (about 17 kB gzipped) worker, loaded on demand.
15. **Chrome draws an inherited SVG fill black on visited links.** Set `fill` on the text itself.
16. **Timings on this Mac** (5,000-person synthetic tree, 390px, production build): the widest 2-generation view (118 people) is on screen 343 ms after navigation; layout 19 to 28 ms in the worker; 60 fps while dragging, 95th percentile frame 16.7 ms. 4 generations (264 people): layout 18 ms. With the main thread slowed 4 times: 1.1 s to the chart, 60 fps. The slowdown does not reach the worker. Not measured on a real low-end phone.
17. `home.spec.ts` now matches "Back" exactly, because "Back to me" also contains it.
18. **The WebKit offline test (WP-12 item 16) is a hang under load.** With the 18 new tree tests, the service worker's install stopped on one fetch that never returned, in 3 of 6 full runs (0 of 6 on `main`, and 0 of 6 without `tree.spec.ts`). Every test context was installing the service worker, so `tree.spec.ts` now stubs `register()`. After that the offline test passed 8 of 8 full runs. The root cause in WebKit or `wrangler dev` is still unknown; new e2e files that do not test offline use should stub it too.
19. **Rare end-to-end failures under heavy machine load** (load average 20 to 55): of 16 full runs after item 18, 14 were clean. `family.spec.ts` "a second wife" failed once, then passed 24 of 24 repeats. `home.spec.ts` "the pictures draw" failed once, then passed 30 of 30. The last 5 full runs were clean.

## WP-16 Search and "How are we related?" (2026-11-29)

Screenshots from this work were retired in the 2026-12-01 docs cleanup. `docs/design/screens/` holds the current screens.

**Finder**

1. **`r` is a memoised kinship recursion** (`relationship/coefficient.ts`), so it no longer depends on how many paths join two people. It now counts every path, including those the old 64-path cap dropped. A tree where someone is their own ancestor falls back to the sum over listed paths.
2. **At most 8 paths per ancestor are listed** (was 64). In heavily intermarried families `truncated` is set sooner, and `rUpperBound` adds only the listed "may be half" ties.
3. **Timings on this Mac,** 1,000 people, 12 generations, villages of 20 (`fixtures/village.ts`): 1 to 22 ms per query. With the load average near 26 the same queries took up to 131 ms and the 100 ms test failed once. Not measured on a low-end phone.
4. **One worker** (`apps/app/src/finder/`) runs search, the finder, the couple check and the "your grandmother" labels. The labels now appear a moment after the row. The worker gets the whole tree again before the first question after any change.

**Screens**

5. **No "Check" button:** the finder answers as soon as two people are chosen.
6. **No tree filter or tree name in search results,** and no photos: the app holds one tree and no photos.
7. **Living relatives:** results and chains show years only, never exact dates or places.
8. **The couple check is its own screen** (`/connections/couple`). "Both opt in" is one button pressed on one phone, which trusts that both are present.
9. **Not built:** "unconfirmed match" and "waiting for approval" badges (cross-tree linking is cut), the empty-state suggestion to ask a relative to share more, and Swahili kinship words.
10. **Needs a human:** the clan and percentage wording in `finder/sentences.ts` and `screens/relations/couple.tsx`, written to avoid medical advice.
11. **First-load JavaScript** is 307.4 kB of the 320 kB budget.

## WP-08 and WP-11 Accounts and on-phone encryption, pilot package A (2026-11-29)

**Before the next production deploy:** run `wrangler secret put AUTH_PEPPER --env production`
(32 random bytes or more; changing it later breaks every password sign-in). `deploy:prod` then
applies migration `0003_accounts`.

**Server**

1. **Sessions are cookies** (`__Host-tawi_session`, and `__Host-tawi_enrol` for the ten-minute enrolment). Every request that changes something needs the `x-tawi-request` header and, when the browser sends one, the same `Origin`. The sync socket takes the cookie and the exact `Origin`.
2. **New: `POST /api/sessions/device`.** An enrolled phone signs a single-use challenge with its device key. Only the unlocked app can use that key, so a month-old session does not force a second passkey or password sign-in, and phones that arrived by QR or recovery page need no server credential.
3. **WebAuthn is checked with SimpleWebAuthn** with attestation "none" and user verification required.
4. **Password `authKey` is stored as HMAC-SHA256 under `AUTH_PEPPER`**, not plain SHA-256. Recovery kit and pairing secrets are 256-bit and stored as SHA-256.
5. **Guessing limits:** five wrong guesses per login (known or not), per account proof and per kit, then a wait that doubles from one minute to a day; plus 10 auth requests a minute per address. Pairing collection is only under the API-wide limit, because the new phone polls it.
6. **No mail is sent.** `notices.ts` records that a notice was due. There is no email verification and no "This wasn't me" link. A mail provider is a deploy task. Email is kept only when the password login is an email address.
7. **OPAQUE is not used** (as WP-02 decided).

**App**

8. **Rows written by earlier builds are deleted** by Dexie version 3, not re-sealed. No real family used them.
9. **The recovery page's code is kept sealed in the vault**, so "Save a backup" needs no typing. Anyone who can unlock already holds the master key. A phone that arrived by QR has no page code and asks for a backup password.
10. **A phone added by QR, password sign-in or recovery page chooses its own way to unlock.** A new password chosen there opens only that phone.
11. **Keys stay on the main thread**, not in a crypto worker. "Lock Tawi" reloads the page, which drops them. There is no automatic lock; opening the app always asks.
12. **The recovery page is printed or saved as a text file.** The PDF template in `print-templates` is not built.
13. **Not built:** rotating the master key after "Remove this phone" (the endpoint exists; the app does not call it, so a removed phone keeps the keys it had), changing the password, adding a passkey later, deleting the account, and the "helping someone" path at sign-up.
14. **`SyncStore` and `MembershipSource` are built and unit-tested but not wired**; package B wires them.
15. **Two births or deaths from two phones no longer block edits.** They show under "Please check", and setting the date again keeps one.
16. **First-load budget raised from 320 to 335 kB** (329 kB now). The typed API client adds about 20 kB of Effect to the first load; a hand-written client would save it.
17. **Tests:** WebKit has no virtual passkey authenticator, so the passkey flow runs in Chromium only. The add-a-phone test replaces the camera with a canvas, and the backup test takes the download path, not the share sheet. No real phone was tried.
18. **`log-wire.ts` uses `crypto.subtle`** without `globalThis`, so that the Worker's types accept `@tawi/crypto/wire`.
19. **`failFastWhenIdle` is off in the end-to-end config:** Flashwright gave up on unlocks that were still stretching the password on a busy machine. The WebKit offline test of WP-12 note 16 still hangs now and then under load.

## CI speed-up (2026-11-29)

Timings are from this Mac. Another worker shared the CPU, with load between 30 and 77, so treat them as rough. Before is current `main` (6cfb73c), after is this branch merged with `main`. Both ran the same tasks.

| Task | Before | After |
|---|---|---|
| install, warm pnpm store | 3.8 s | 0.5 s |
| lint | 0.6 s | 0.3 s |
| typecheck, all packages | 4.3 s | 2.7 s |
| test, all packages | 35.7 s | 18.5 s |
| build, apps and API | 3.8 s | 2.5 s |
| build:site (now separate) | 0.7 s | 2.2 s |
| e2e, Playwright, both projects | 90.4 s | 84.7 s |
| test:perf (new job, not in the default run) | none | 18.3 s |
| ci (format, lint, typecheck, test) | none | 19.7 s |

e2e time barely moves, because its work is the same. The CI savings come from running Chromium only on pull requests, caching browsers, and not building twice.

1. **Unit tests run with `pnpm -r --no-sort`.** Topological order made packages wait for packages they do not need. The api package waited for app, which waited for sync. Two interleaved rounds on the same machine: 29.2 s to 16.8 s, and 22.3 s to 15.1 s. Build keeps the topological order, because `apps/api` reads `apps/app/dist`.
2. **Timing tests moved to `test:perf`.** The finder perf test, the village test (renamed to `relationship.village.perf.test.ts`) and the search benchmark run one package at a time, nightly and on pushes to `main`. Thresholds are unchanged. The default run skips them through `vitest.config.ts`.
3. **TypeScript is incremental.** A warm typecheck took 0.9 to 1.0 s against 2.3 s cold, locally. CI does not cache the `.tsbuildinfo` files: a cache restore costs more than the 1.3 s it saves.
4. **`build` skips `apps/site`.** `build:site` builds it, and `deploy:prod` depends on both, so the production deploy is unchanged.
5. **CI shape.** A `plan` job reads the changed files. A pull request runs the packages changed since `origin/main` and their dependents; a change outside `apps/`, `packages/`, `e2e/` and `docs/`, or a push to `main`, runs everything. Format, lint, typecheck and unit tests run in parallel. The build runs once and uploads `apps/app/dist`, `apps/api/dist` and the manifest, and e2e downloads them. e2e waits for the fast gate and runs only when app code changed. Pull requests run Chromium; `main` runs Chromium and WebKit as separate jobs. The Flashwright browser download is cached on its version. `.github/actions/setup` holds the one install step, with the pnpm store cached on the lockfile.
6. **e2e is not sharded.** The whole suite takes about 85 s for both projects. Shards would each start their own `wrangler dev` pair, which costs more than it saves.
7. **Source maps.** Vite's production build already leaves them off, and the Worker dry run does not emit them, so there was nothing to turn off.
8. **`ci` is the fast gate.** `ci:full` adds e2e. `check` runs format, lint, typecheck and the tests of packages changed since `main`.

**Known, not changed**

- Some load-sensitive tests use Vitest's default 5 s timeout and failed once each under load of 30 to 80: `relationship.properties.test.ts` (domain, a property test that took 5.97 s), `membership.test.ts` (crypto), and the WebKit tests `family.spec.ts` "a second wife" and `pwa.spec.ts`. Each passed when rerun alone. Raising their timeouts or moving them to `test:perf` is a follow-up.
- A workflow with `paths-ignore` reports no check on a docs-only pull request. If the branch protection requires these checks, the merge waits forever. Mark them as not required, or add a no-op job that always reports.
- Line 269 of this file, `||||||| 5491581`, is a merge-conflict marker left in `main` before this change. It is not part of this change.

## Telemetry, error reports and feedback (brief 39, 2026-11-29)

1. **Feedback email is not live.** `steekam.me` already has an MX record, so Email Routing was not enabled (deployment.md, "Feedback email"). Messages are stored in D1 until the owner decides. The `send_email` binding is commented out in `env.production`.
2. **Built before package B finished**, against the brief's "after package B", on the orchestrator's instruction. `reportSyncFailure` and the `sync_failure` event exist but nothing calls them yet: sync should call it where a push or pull fails.
3. **`/api/telemetry` changed shape.** The stub's `{code, appVersion, frames}` became a union of named events, each refusing unknown fields.
4. **The consent switch starts on at sign-up**, and nothing is sent until the person continues. Phones that already have an account send nothing until the switch in Me → Privacy is turned on.
5. **The offline fallback needs an address in the app**, so `apps/app/vite.config.ts` puts the support address into the public bundle. The WhatsApp link has no number: the person chooses who gets it.
6. **A locked phone cannot open the form**, because the lock screen has no menu. A person who cannot unlock has no in-app way to report it.
7. **Plain names live in `@tawi/api-contract/names`**, a module with no imports, so that first load stays inside the 335 kB budget (333.5 kB now).
8. **App version** is `apps/app/package.json` (0.0.0) and the build is the short git commit.
## WP-09 and WP-14 Server sync and sharing, pilot package B (2026-11-29)

**Before the next production deploy:** `deploy:prod` applies migration `0005_invite_guesses`. No
new secret or binding.

**Server**

1. **The tree's Durable Object holds the membership log, key wraps and keyrings** in its SQLite
   storage, not D1 (`data-schema.md` 2.4.1 and 3.1). D1 mirrors only who is in the tree. A
   rotation is therefore checked and stored with no `await` in between, so no push can slip in:
   there is no `rotating` flag and no recovery step after a restart. The D1 tables
   `membership_log`, `tree_key_wraps` and `tree_keyrings` are unused. Holds (L4) are kept. To
   reverse: move the three writes into one D1 batch and add the flag.
2. **Updates and inbox items share one `envelopes` table.** Nothing is pruned.
3. **The Worker only authenticates and forwards.** All signature checks run in the Durable Object.
4. **`POST /trees/:id/membership-log` takes only `role changed`.** `member added` comes only from
   approving an invite, and removals only from `/epochs`.
5. **Invites may carry the owner role**, to make the second keeper. Until a tree has two owners,
   the server refuses any other invite and admission. Removing a keeper may leave one keeper.
6. **An invite takes one redemption.** Redeeming again with the same account returns the answer
   (`pending`, `approved` or `declined`). Ten wrong proofs end the invite. Losing owner rights
   revokes that person's invites.
7. **Review items closed:** H1 (cutoff at every stream's end or `dropped`), M3 (`checkLogAppend`),
   L4 (holds), L6 (socket `Origin`), `uncertified` pushes, invites by owners only. M4 does not
   apply, since nothing is pruned.

**App**

8. **Only the phone that made an invite can approve it**, because only it keeps the link secret.
9. **The owner compares the safety code and presses a button** instead of typing the 30 digits
   (`confirmSafetyCode` is not used). The link's MAC has already tied the keys to the link.
10. **Member names are a `memberNames` map in the main document.** The server holds none. Any
    editor with a modified app could rename someone.
11. **A shared tree syncs in one tab.** A second tab shows the stored copy read-only.
12. **One family per phone:** joining is refused on a phone that already has people in a tree.
13. **Not built:** changing someone's role in the app; the warning about hiding a person (no screen hides one);
    a list of an owner's invites made on another phone.
14. **First publish sends each document as one envelope**, and the server accepts 1.9 MB. A tree
    of a few thousand people would not fit. Split the first publish before such a tree is shared.
15. **No per-tree quota.** A member can fill a tree's storage.
16. **Tests:** the Durable Object tests sign real log entries and envelopes but use random
    ciphertext, because libsodium cannot load in workerd. The end-to-end test covers the engine
    against the real server with two browser contexts. The spoken-code path and the WhatsApp and
    SMS links have no end-to-end test. `E2E_PORT` moves the end-to-end servers and gives them their own databases. The screen sweep
    in `home.spec.ts` now ignores 401s, which "My phones" gets for the made-up test account.

17. **First-load budget raised from 335 to 340 kB** (336.7 kB now). Sharing adds about 3 kB.

18. **`sync_failure` telemetry** is sent for a stopped client, a failed local write and a refused
    push. Being offline is not reported.

**CPU per request**, measured in local workerd on an M-series Mac. Expect Cloudflare to be slower.
These run inside the Durable Object, whose CPU limit is far above the Worker's 10 ms.

| Work | CPU |
|---|---|
| Push of a one-field edit (720 B), relayed to 4 sockets | 0.26 ms |
| Push of a 128 KiB envelope, relayed to 4 sockets | 2.1 ms |
| Log append onto 9 entries | 0.7 ms |
| Log append onto 49 entries | 1.8 ms |
| Log append onto 199 entries | 6.6 ms |

## 2026-12-05: shared-family limits

1. **The QR link carries the log head of the shared family**, so a second phone of the account opens
   it. No keys travel (the server holds them wrapped to the account key). See crypto-design §3.4.
2. **A backup restored over a shared family adds what is missing, as one ordinary edit; a backup of
   another family is refused.** See crypto-design §11.
3. **A device claims the client ids in its own envelopes** (crypto-design §6.4).

## 2026-12-09: no scheduled GitHub jobs (user)

Removed `uptime.yml`, `nightly-webkit.yml` and `perf.yml`. Testing before a release is enough for
now. What is no longer covered: nothing reports an outage, and timing suites run only by hand
(`mise run test:perf`). Both browser engines stay: `@multi` tests, which WebKit skipped before a
release, now run there too.

## 2026-12-10: relatives describe their side of the family (spec #1)

Decided in the spec before building. Built since (tickets #2 to #10); where the build differs, the
item says so.

1. **One branching walkthrough from one person**: husband or wives, children under each wife,
   parents, siblings. Every branch can be skipped, at most 30 people per answer. No template
   picker and no message from the keeper on the page. An optional note travels in `Evidence.text`.
2. **The server never touches the tree.** It stores a hashed token, the sealed answer and the expiry
   (14 days by default, 30 at most), and nothing about the person the link is about. The link's
   public key and the person's first name travel after the `#`, which is never sent to the server.
   As built, every link lasts 14 days, and an answer is kept until the keeper's phone has collected
   it, or for 30 days from when it was sent, even after its link expires.
   Answers are sealed with `seal()` from `packages/crypto/src/primitives.ts`.
3. **The link's secret key, tree and person stay sealed on the keeper's phone.** Second-phone support
   will use a blob on the drop-box row, sealed with the vault key under its own format. The account
   vault format gets no new field: its decoder rejects trailing bytes, so an old phone could not
   open it.
4. **An answer only creates new people.** "Same as someone already in the tree?" is asked at review,
   not stored in the suggestion. Changes are ordered people, then unions, then parent links.
5. **A `'form'` suggestion is proposed by the keeper's account**, with the typed name in `Evidence`.
   Only `addPerson`, `addUnion` and `addParentLink` are accepted from it. The keeper's phone derives
   the suggestion id from the link secret and the answer id.
6. **Form suggestions go to the `details-inbox`**, never the main inbox, which viewers can read.
   Only owners and editors may ask, collect or review; viewers see no controls.
7. **Undo does not change**: the review record is posted on accept, and after Undo the people are removed
   again but do not show in "Recently removed".
8. **The feature stays behind a build flag** until cancel, expiry and rate limits are in.

## 2026-12-11: telemetry is sent in batches

1. **The phone queues telemetry and sends up to 10 events per request** to `POST /api/telemetry/batch`:
   on the tenth event, 15 s after the first, when the page hides, and at once for an error. One
   request per event (about 36 in an end-to-end test) caused 429s and used the free Workers-request
   budget, and families on one wifi share an address.
2. **`TELEMETRY_LIMIT` stays at 30 requests a minute.** Per address that is at most 300 events a
   minute. The Analytics Engine write budget relies on the usage alert `usage_aeWrites` (warns at 60,000 of 100,000 a day).
3. **The old single-event `POST /api/telemetry` was removed** (2026-12-12). There are no active users, so no phone runs an older cached app.
4. **Each item is checked against the shared schema on the phone before it is sent**, and dropped and
   counted locally if it fails. The check lives in the lazy runtime; first load grew by 0.2 kB.

## 2026-12-12: CI runs everything, e2e is sharded

This replaces points 5 and 6 of the CI speed decisions above.

1. **The pull-request path and the `plan` job are gone.** The last 50 runs were all pushes.
2. **Format, lint, typecheck and unit tests share one `check` job.** e2e waits for `build` only.
3. **Each browser's e2e runs in two shards.** At 2 workers a browser's suite took 5 to 7 minutes on a runner.

## 2026-12-12: passkeys stay the default before release

1. **Passkey sign-up stays the default** where the phone supports it. A passkey is bound to the domain
   (`app.tawi.steekam.me`), so one made during testing stops working when the domain changes.
2. **Only the owner's and the client's test accounts are affected.** On release or migration they create their passkeys again.
   There are no other users, so no code handles the move.

## 2026-12-12: no daily digest, alerts only on thresholds

1. **The 07:00 UTC summary email is gone.** The owner wants mail only when a threshold is crossed.
   The 30-minute check is unchanged.
2. **The unused-photo purge moved to the 30-minute cron.** It shared the digest's 07:00 trigger,
   which is removed. It does nothing until a photo has been unused for 30 days.

## 2026-12-16: the owner's decisions after the cohesion pass

1. **Simple mode keeps every feature (#67).** It keeps all four tabs and the tree. It still opens Family as a list and adds the search field, "How are we related?", "Share with a relative" and the recovery and answers notices to Home.
2. **Welcome shows a thread, not the portrait tree (#61).** `WelcomeTree` is gone from `@tawi/illustrations`; Welcome draws `apps/app/src/ui/welcome-thread.tsx`.
3. **Copy may say "Free" (owner, 2026-12-16).** It still never mentions plans, prices or upgrades.
4. **The step-parent words stay (#59).** "Your step-mother" and "half-brother" are unchanged.
5. **Reports start on at sign-up (#60).** The "Send reports" switch is on when the page opens; nothing changed in the app.
6. **An undone add carries `undone: true` on its removal mark (#53).** It replaces the old 1970 date, and "Recently removed" skips it.
