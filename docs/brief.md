# Connections (working name): product brief and decision log

The orchestration thread owns this file. Workers read it first and must not contradict a decision marked **Decided** without flagging it in their output under "Objections".

## Problem

Large, spread-out families lose track of how people are related. Multiple marriages (including polygamous unions), children born outside marriage, migration and lost contact mean you can live near a second cousin for years without knowing. Elders hold most of the knowledge and it dies with them. Two people who want to marry may want to check that they are not closely related.

## Product in one sentence

People sign up, build their family tree (by tapping or by talking), share it privately with chosen relatives or groups, and discover how they connect to people in other trees shared with them. Nobody, including the platform, can read a tree unless its owner shared it with them.

## Users

- **Keeper**: the family member who builds and maintains a tree. Often 30–55, comfortable with phones.
- **Elder**: 60+, holds the knowledge, low tech confidence, may have poor eyesight. Must be able to contribute by talking.
- **Relative/viewer**: receives a shared tree, browses, searches, maybe adds their own branch.
- **Group member**: church, clan association or friend group where several people share trees with each other.
- **Couple checking relation**: two people who share trees to see whether and how they are related.

## Decided

1. **End-to-end encryption.** All tree content (names, dates, photos, notes, voice transcripts) is encrypted on the device. The server stores ciphertext plus the minimum metadata needed to route and authorise (account id, tree id, membership, roles, timestamps, blob sizes).
2. **Private by default.** A tree is visible only to people its owner shared it with. No public trees, no global search across users.
3. **Cross-tree discovery runs on the device.** The app decrypts all trees the user can access and matches people locally. The server never computes matches.
4. **PWA first.** Installable on Android and iOS, works offline, syncs when online. No native app stores for v1.
5. **Elder-friendly is a hard requirement.** Large text and targets, plain words ("Add a child", never "Create node"), one task per screen, undo everywhere, no dead ends.
6. **The family is a graph, not a binary tree.** A person can have several partnerships at once or over time; children link to one or two parents with a relationship type (biological, adopted, step, foster, guardian, unknown); dates can be partial or approximate.
7. **Printing happens on the device.** Print templates render to PDF in the browser. Any print-shop integration must be an explicit user export, never a server-side render.
8. **Stack defaults** (architecture worker may object with reasons): TypeScript end to end; React + Vite PWA; Cloudflare Workers + Durable Objects (sync per tree) + D1 (metadata) + R2 (encrypted blobs); libsodium for crypto; Astro for the marketing site.

9. **Same-person links across trees need approval.** When a user confirms that a person in one tree is the same as a person in another, the app proposes the link to both trees. An editor of each tree must approve it before it is written into that tree. Until then the link stays private to the user who proposed it.
10. **No business model.** This is a utility app to solve a real family problem. Leave out pricing, plans, paywalls and monetisation from specs and the build.
11. **Voice entry is deferred.** Keep it out of the MVP. Design the data model so suggestions from any source (voice later) go through the same review step, but build no voice features now.

12. **"How are we related?" ships in the MVP** for trees the user can see (accepted product objection). Cross-tree matching across many trees and groups follow, after a performance test on a 2 GB phone.
13. **Adopted product defaults (reversible):** any editor of a tree can approve a same-person link, and the first answer decides; the approving editor sees only the proposed person's card; a declined link can be kept private by the proposer; only owners and editors can re-share; viewers see names and relationships of living people but not exact dates or private details unless the owner allows it; "Unknown" placeholders never auto-match, and siblings share one placeholder parent.

14. **Adopted delivery defaults (from docs/delivery):** pnpm workspaces + Node 24 via mise; one Worker serves app and API; dagre + custom SVG for the tree view; @react-pdf/renderer for print; MiniSearch; Dexie with IndexedDB encrypted at rest; Cloudflare Email Service behind an interface; TypeScript 7; Cloudflare Access on preview; Turnstile only on the marketing waitlist; Backblaze B2 for off-Cloudflare ciphertext backups; captions and music in explainer videos, no voiceover. Crypto code gets a review agent pass, then the user, before anything public.
15. **Sync engine is pending** the architecture worker's comparison (delivery recommends its own record-level CRDT). The orchestrator decides once both are in.
16. **Public repo, MIT licence.**
17. **Pilot families are available.** The friend's dad is motivated and will pilot with his own family and others he can reach (WP-19 pilot gate is real, not hypothetical).

18. **Name: Tawi** (Swahili for "branch"); "Connections" is only the internal codename. **Visual direction: Kanga** (docs/brand/identity.md). **Tagline: "Know your people."** Trademark clearance and domain registration (tawi.app, tawi.family) are for the user to do before public launch.

19. **Sync engine: Yjs**, one document per tree, encrypted and signed per update batch; the Durable Object only orders, checks and stores ciphertext; clients compact. Chosen over the delivery worker's own CRDT because the architecture worker prototyped it (5,000 people: 164 KB gzipped, 65 ms load). Keep Yjs behind the `sync` package interface.
20. **Recovery: all of it in the MVP** (user decision). Passkey for everyday unlock (password optional); printed recovery kit, required before owning a shared tree; add a new phone by QR scan; trusted-relative recovery (3 of 5, Shamir) with a delay the owner chooses (default 72 h) during which the owner can refuse, Bitwarden-style; prompt until every shared tree has two owners. Roadmap packages WP-08 and WP-11 grow to include this.
21. **Adopted architecture defaults (from docs/architecture):** invites default to join mode (single use, 7-day expiry, owner approves the newcomer); read-only view links that carry the key are opt-in and last 24 h. Accept the timing leak on same-person proposals. A reviewer sees name, birth-year range and parents' names, which the proposer can trim. Unknown living status counts as living unless born over 100 years ago; prints show names only for living people. Keep updates 30 days after a snapshot plus the last three snapshots. No duress mode in v1. Match scoring uses hand-set weights and no telemetry. libsodium sumo build, loaded only on the unlock screen.
22. **Adopted research ideas (from docs/research):** the relationship finder lists every path, blood and in-law, and handles double relationships through co-wives; the couple check shows a verdict first, then the relatedness percentage, only after both people opt in; every share has a separate "can see living people's details" switch; invites support an optional code read aloud over the phone.
23. **The couple check also flags "same clan"** from the `clan` fact, shown separately from genetic closeness (Kalenjin and Somali custom forbids marriage within a clan).
24. **Precedence for builders:** where docs/delivery/roadmap.md disagrees with this brief, the brief wins. Changes since the roadmap was written: the within-tree finder is in the MVP (12), sync uses Yjs (19), full recovery is in the MVP (20).

25. **Encrypted backups to the user's own cloud storage, like WhatsApp** (user idea). The app writes an encrypted backup file that the user saves to Google Drive, iCloud or anywhere else; the cloud provider sees only ciphertext. The backup key comes from the recovery kit (or a separate backup password), never from the server. MVP: "Save a backup" through the share sheet or a file download, plus "Restore from backup" during sign-in and recovery. Later: automatic scheduled backup to Google Drive or iCloud.

26. **Stack changes from the user (2026-11-28), overriding items 8 and 14 and docs/architecture/stack.md:**
    - **SolidJS replaces React** for the PWA (`solid-js` 2.x). Routing and state follow Solid's own tools (e.g. @solidjs/router, signals/stores) instead of TanStack Router and Zustand unless a Solid version of those is clearly better.
    - **Vercel Labs UI SDK** (`@ui-sdk/core` + `@ui-sdk/solid`, https://ui-sdk.dev, Apache-2.0, beta) provides the primitive behaviours (focus, keyboard, selection, popups, dismissal, ARIA). Tawi's design system is built on those primitives with the Kanga tokens.
    - **Effect** (`effect` 4.x) for backend pieces: the API Worker, the sync Durable Object, server-side validation (Effect Schema) and typed errors. **Revised 2026-11-28:** Effect is used in shared packages too. Measured: Effect + Schema costs about 21 KB gzipped in a Vite/Rollup production build (core alone about 10 KB). So `domain` defines its types with Effect Schema (one source of truth for validation of decrypted documents and API payloads), `sync` uses Effect for retries, backoff and streams, and the HTTP API contract lives in a shared package (`@tawi/api-contract`) that the Worker implements and the app uses as a typed client. `crypto` stays plain TypeScript with a small synchronous API, to keep the audited surface small. Import from `effect` normally; check that production bundles tree-shake (add a size budget in CI).
    - **Flashwright replaces Playwright** for end-to-end tests and walkthrough recordings (`flashwright`, a drop-in Playwright fork; import from `flashwright/test`, config in `e2e/flashwright.config.ts`).

27. **Isometric illustrations add character** (user request). Built with the Anatomy agent skill (github.com/wheresryan22/anatomy) with Overflow Design's isometric set (overflow.design/isometric) as the visual reference: each illustration is a physical object whose form explains the idea, with one camera, scale, line weight and shading across the set, Kanga palette, light and dark themes, calm eased motion that respects reduced motion. They live in `packages/illustrations` as SVG plus Solid components and are used for onboarding, empty states, feature highlights, the relation reveal and the marketing site.

28. **Sessions and notices (orchestrator, from WP-07 questions):**
    - **Sessions use an HttpOnly, Secure, SameSite=Strict cookie**, not a bearer token, so the WebSocket sync route can authenticate and scripts can never read the session. The app and API share one origin, so CSRF risk is limited to same-site; state-changing routes also require a custom header. Update `@tawi/api-contract` and data-schema.md accordingly in WP-08.
    - **The server may store an account email for security notices only** (verification, "someone asked to recover your account", new device added). The owner must hear about a trusted-relative recovery request during its delay, or the refusal window is useless. Email is account metadata, never tree content; it is never sent to third parties beyond the mail provider, and emails never contain tree data or key material. Email is optional for elders who use a relative's help, but then recovery notices go to their other devices only. WP-08 adds the table and migration; threat-model.md gets a note.
    - **WP-08 adds the missing migration** for the owner-chosen recovery delay (item 20), plus passkey registration, recovery-kit and share storage, device listing and QR pairing endpoints.

29. **Crypto review #1 must be fixed before WP-06, WP-08, WP-09 and WP-11** (docs/architecture/crypto-reviews.md: 0 critical, 6 high, 10 medium). Orchestrator decisions on its open points:
    - **Living-person privacy is enforced by encryption, not only by screens (M10).** Each tree has a second "details" key, given only to members whose share includes living people's details. Restricted fields (exact dates, places, contacts, private notes of living people, and hidden persons) live in a separate encrypted Yjs document under that key. Viewers without it cannot read them even with a modified app.
    - **No public key directory (H3).** Recipient keys come only from the verified membership log, a verified invite binding or a QR scan. `publicKeys` leaves the API contract.
    - **Trusted-relative recovery follows the review's H1 fix in full**, including the out-of-band identity fingerprint check and owner-signed share records. Safety codes become 30 digits plus a QR code (H2).
    - **Adopt `shamir-secret-sharing` 0.0.4, pinned** (N1: audited).

30. **Editors can invite, owners admit (from crypto fixes).** An editor may create a join invite, but the newcomer is admitted only when an owner signs them into the membership log (join mode already needs owner approval, item 21). This replaces "owners and editors can re-share" in item 13. A second crypto review (#2) checks the fixes before WP-06, WP-08 and WP-09 build on them.

31. **Crypto review #2 decisions** (docs/architecture/crypto-reviews.md: round 2):
    - **F5: identity keys are replaced whenever access must be revoked**: removing a lost or stolen device, a leaked password, removing a trustee, replacing the recovery kit, and after any recovery. Master-key-only rotation is kept for routine hygiene and never presented as revoking anyone. This needs F4 (certificate history; keep the old identity until every tree has moved).
    - **F8: editor invites follow the review's suggested design**: the invite carries the inviter's log head; the editor posts a signed inbox attestation with the newcomer's keys (never the link secret); an owner admits after comparing the safety code; the owner caps the newcomer's role and details access at what the editor holds.
    - Everything on review #2's "must fix" lists is fixed in one round (WP-02c) before WP-06, WP-08 and WP-09 start.

32. **Pilot scope after crypto review #3 (user decision, 2026-11-29)**, overriding items 20 and 30 for the pilot only:
    - **In the pilot:** two owners per tree, editors and viewers, owners invite (join mode with owner approval), the printed recovery kit, passkey/password unlock, add a phone by QR, encrypted backups to the user's own cloud.
    - **After the pilot:** trusted-relative recovery (item 20), editor invites (item 30), read-only view links that carry the key (item 21), and in-place identity change (remove the member and invite again instead).
    - **No pruning of old updates in the pilot** (orchestrator): the sync server keeps every encrypted update; snapshots are only a cache. This removes review #3's M4 and lowers the stakes of H1. WP-06 must first make edits produce small updates (see Risks).
    - The deferred code stays in `@tawi/crypto` with its tests but is not wired into the app or the API for the pilot. A short check of the round-3 fixes (H1, M1, M2, M3) replaces a full fourth review.

33. **Shared trees need two owners in the pilot (from crypto fixes round 3).** A sole owner cannot get new keys into their own tree, because nobody can remove and re-invite them. So a tree can be shared only after a second owner is added; the app guides the keeper to pick one (often a sibling or adult child). Private, unshared trees may have one owner. Account key replacement stays possible; only the in-tree `identity changed` entry is disabled.

34. **Rescoped to ship a pilot within the remaining usage budget (user decision, 2026-11-29).** Remaining work, in order:
    - Running: WP-13 tree view, WP-06 sync core.
    - **A. Accounts and on-phone encryption** (WP-08 + WP-11): passkey/password sign-up, printed recovery kit, encrypted local vault, add a phone by QR, backup save/restore. Starts after WP-06.
    - **B. Sharing and server sync** (WP-09 + WP-14): Durable Object relay, owner invites with approval, two-owner rule, remove/revoke. After A.
    - **C. Search and "How are we related?" screens** (WP-16), incl. the couple check within a shared tree. After WP-13, alongside A.
    - **D. Deploy and one-page site** (WP-18, cut down): Cloudflare resources under the user's already-authenticated account (wrangler on this Mac, or the executor connection), workers.dev address, a landing page with sign-up, live smoke tests.
    - **Cut until after the pilot:** print/flipbook templates, cross-tree same-person linking, groups, video walkthroughs, crypto review #4 (required before any public launch), signed reproducible releases (WP-17), and the short round-3 check.
    - **Working rules:** workers run on Sonnet at medium effort, at most two at once, one browser test pass per package, no separate review rounds. Mechanical, well-specified work (deploy setup, the static landing page, config, small fixes) may run on Haiku; security, crypto, sync, auth and design-heavy work stays on Sonnet.

35. **Living/hidden status is not retroactive (orchestrator, from WP-06).** The server keeps every encrypted update in the pilot, so marking a person living or hidden later does not erase values already written to the main document; a member with only the main key and a modified app could recover them. For the pilot: restricted fields of people marked living (the default for anyone not known to be dead, item 21) go to the details document from the first entry, and the app warns when an owner marks someone hidden that earlier members may already have seen their details. Proper erasure (re-keying the main document) comes after the pilot.

36. **Visual redesign and a proper landing page are back in scope (user, 2026-11-29).** The current look reads as child-targeted: elder-friendly was taken to mean big and bright instead of legible and calm. A design worker produces an impeccable critique and three directions (docs/design/); the user picks one; then one worker applies it to the app tokens and components and builds a full landing page (replacing the one-page site).

37. **Visual direction: Pindo (docs/design/README.md) with Direction 1's thin-ruled tree and relationship layouts (user, 2026-11-29).** Replaces the Kanga visual direction of item 18 (name, Fork mark and tagline stay). All co-wives' house headers share one colour so colour never ranks wives. The isometric illustrations (item 27) stay, restyled to the Pindo palette with thin lines and muted shading, and used only on the landing page and a few empty screens. The landing page becomes a full page built from the Direction 3 mockup.

38. **Proof on the real platform after each production deploy (user, 2026-11-29).** Passing tests are not enough: after deploying, drive the live app (https://tawi.steekam.workers.dev) on a real iOS Simulator (Safari, installed to the home screen) and a real Android emulator (Chrome), through the T3 device tools. Walk the pilot flows: sign up, recovery kit, add a three-wife family, tree view, search, "How are we related?", lock and unlock, offline use, and (once B ships) share between the two devices and watch an edit sync. Save screenshots and a screen recording per flow, plus a short pass/fail report, in docs/delivery/proof/<date>/. The Swahili saying is dropped from the app and site (user); the band shows the tagline instead. CI is optimised for speed (fast gate first, affected-only on PRs, build once, e2e only when app code changes, perf tests nightly).

39. **Telemetry, error reports and feedback for the pilot (user, 2026-11-29).** All first-party and on Cloudflare's free tier; no third-party scripts in the app; no Cloudflare Web Analytics for now.
    - **Events:** `/api/telemetry` writes a fixed allow-list of events (app version, screen template reached, sign-up finished, sync failures, error codes, rounded timings) to Workers Analytics Engine. No account, device or tree ids; no names or content. Plain-sentence consent at sign-up.
    - **Error reports:** the app catches errors and sends the error type, code location and app version through the same endpoint; messages that could hold family data are dropped.
    - **"Something's wrong?" and feedback:** one in-app form (problem / idea / question, optional 1–5 rating, free text) that attaches safe context automatically: app version and build, browser and OS, installed or in-browser, screen template (no ids), online/offline, sync status, recent error codes, storage use, text-size setting, language, time. No screenshots and no family data; the form says plainly that what the person types goes to the Tawi team by email.
    - **Delivery:** submissions go to kamauwanyee+tawi-support@gmail.com (a Worker variable, not hard-coded) using Cloudflare Email Routing's free `send_email` binding if the account has a domain on Cloudflare; this needs the address verified once in Email Routing. Every submission is also stored in D1 so nothing is lost if mail fails. Fallback with no domain: store in D1 and offer the person a prefilled email or WhatsApp message.
    - **Uptime:** a GitHub Actions cron job checks the app, API health and landing page daily and on each deploy. Removed 2026-12-09 (user): testing on release is enough for now.
    - **Domain for sending:** steekam.me (on the user's Cloudflare account). Email Routing is enabled on the `tawi.steekam.me` subdomain only (user choice, so existing @steekam.me mail is untouched); the Worker sends from `support@tawi.steekam.me` via the `send_email` binding to the destination kamauwanyee+tawi-support@gmail.com, which the user verifies once.
    - Built after package B by one worker.

40. **Light proof run plus walkthrough guides (user, 2026-11-29; replaces the simulator part of item 38).** After each production deploy: (1) drive the full pilot flow on the live site in desktop Chrome at phone width (agent-browser), saving screenshots; (2) the user tests on their own phone using the guides. Simulators are dropped. The guides serve two purposes from one source: step-by-step help for families (published as Help pages on the landing site, plain words, one screenshot per step, large type) and a test script for the user (the same steps with an "expected result" and a pass/fail box per step, in docs/guides/). Guides cover: install Tawi to the home screen (iPhone, Android), create an account and save the recovery page, add your family (incl. several wives and their children), find a relative, "How are we related?" and the couple check, invite a relative and approve them (second owner first), add a second phone, save and restore a backup, get back in with the recovery page, and send feedback ("Something's wrong?"). Screenshots come from the live app during the proof run, using invented families only.

41. **Status at end of 2026-11-29 (pilot build deployed).** Production at https://tawi.steekam.workers.dev and https://tawi-site.steekam.workers.dev runs main with packages A (accounts, on-phone encryption, recovery page, second phone, backups), B (sharing, invites with owner approval, server sync), telemetry/feedback, search and the relationship finder, the tree view and the Pindo redesign. Live smoke check passed (health, app, site, security headers, auth rejection, telemetry allow-list). **Not yet done:** the light proof run on the live site and the dual-purpose guides (item 40), which are next when usage allows. Known pilot gaps from package B: a second phone of the same account does not receive shared trees; backups cannot be restored over a shared tree; only the inviting phone can approve; the first publish of a very large tree may not fit.

42. **Proof run done 2026-11-30; guides still owed.** The light proof run (item 40, part 1) was driven on the live site at phone width with agent-browser: sign-up, recovery page, a two-wife family, tree, search, finder, couple check, feedback, invite and approval, shared tree, edit sync, backup, restore up to the 24 words, the new-phone QR, and the recovery entry. Most passed; the report is `docs/delivery/proof/2026-11-29/REPORT.md`. Three fixes: "Start my family" opens the `/welcome/who` placeholder; the tree opens clipped at 390 px until "Smaller" is tapped; two duplicate `client-id` warnings appear after re-unlocking with a second phone in the family. Printing, cross-tree links and groups remain placeholders. The dual-purpose guides (item 40, part 2) are not written. Handover: `docs/handover.md`.

42. **Read-aloud removed (user, 2026-12-05).** The "Read this to me" / "Read this page to me" feature (browser speech synthesis) is removed from the app: no menu item, no button, no `state/read-aloud.ts`. It had no tests of its own. The axe accessibility and 56px tap-target tests stay, since they check contrast, labels and target size rather than voice. Guides and the landing page must not mention read aloud. The spoken invite code (a code read over the phone) is a different thing and stays.

43. **Client feedback and roadmap ideas (2026-12-05).** Eight ideas from the client are triaged in `docs/product/client-feedback-2026-12.md`: authoritative values when sources disagree, collection forms, per-person submit links, sub-tree viewing, text extraction, age validation, a canvas editor and entity resolution. Principle adopted: anything arriving from a form, pasted text or another family is a proposal with a source, matched against existing people first and reversible; nothing writes itself into the tree. The canvas editor is research and prototype only until its verdict.

44. **Polish pass: two profiles (user, 2026-12-06; `feat/impeccable-polish`).** After the impeccable critique (`docs/delivery/proof/2026-12-review/impeccable-critique-2026-12.md`), the default interface is for the keeper (18px body, 48px targets, IBM Plex Sans body, Archivo at 100% width and weight 640 for titles, 16px dates on chart cards) and the elder accommodations move into Simple mode (Atkinson, 20px, 56px targets, words under icons, add-relative chooser page, list first), offered at first run and in "Writing size". Contrast, reduced motion and screen-reader support stay on for everyone. Copy: "Deceased", "Sex: Female / Male", "Approximate", "Save your recovery page". The canvas editor is a separate prototype and is not part of this pass. See `docs/design/README.md`.

45. **Adding a person asks for less (2026-12-17).** Every add form (parent, partner, child, sibling) asks for a first name, a family name, sex (Female or Male) and whether they have died. The year born, and the year died, sit in a closed "Add a year, if you know it" fold: they are kept because the age checks at entry and cross-family matching use them. A year box takes "about 1950", so the Approximate box is not needed. The account holder is asked once, on the sign-up screen: first name, sex and Simple mode. After the recovery page, one tap on "Add my name" makes the person (the button stays, instead of making the family at sign-up, so a new account can still restore a backup into an empty phone). Other names, month and day, places, clan, who told you, Intersex and the family name for yourself are on **Change details** only. How a child or parent belongs (adopted, step, foster) and how a couple are together are folded away, with Born to them and Married the traditional way as the defaults. The question "Are they a couple with a parent already here?" no longer blocks saving: it starts on "No, or not sure". Nothing the model can hold was removed.
46. **Landing page redesign (user, 2026-12-22; `design/landing-redesign`).** The page speaks to the keeper first, and to a relative who was sent a link second. It leads with "how are we related", then why to start now, several wives, relatives answering from a link, who can open the family, and Simple mode. It shows pictures of the real app, drawn by `mise run screens` from one invented family, instead of describing features. Copy has no slogans apart from the tagline and ranks no family. The Pindo brand (item 37) stays. Rules: `docs/design/site-rubrics.md`; claim evidence: `docs/design/site-claims.md`; decisions awaiting the user: `docs/delivery/site-redesign-2026-12.md`.

## Open decisions

None right now. New questions go here.

## Risks to watch

- **The app rewrites the whole tree document on every change (found in WP-12)**, and the first-load JavaScript grew to about 307 KB gzipped. WP-06 must make edits produce small Yjs updates (use `writeTreeChange` diffs end to end), since each update is encrypted, signed and synced. A bundle-size budget belongs in CI.

- **Relationship finder slows down in intermarried villages (found in WP-04):** path enumeration takes about 20 ms at 9 generations, 100 ms at 10 and over 1 s at 12+ in a 1,000-person tree where villages of 20 marry among themselves. Before WP-16 ships the finder UI, compute `r` with a memoised kinship-coefficient recursion (independent of path count) and enumerate only the top few shortest paths for display; run it in a Web Worker.

- **Tree document size (found in WP-03):** a 5,000-person Yjs document is 5.8 MB (1.2 MB gzipped), about 7x the architecture estimate; it reads in 170 ms on a Mac. WP-06 must slim the Yjs layout (fewer nested maps, shorter keys, snapshots) and measure load on a low-end Android phone before WP-09 builds on it.

## Stages

0. Brief and decisions (this file).
1. **Specs, in parallel**: product/UX, domain model and data schema, crypto and security, brand, stack and deployment, roadmap.
2. **Review gate**: orchestrator consolidates, resolves conflicts, lists decisions for the user.
3. **MVP build**: monorepo, crypto core with tests, account + tree editor, sharing, offline sync, fuzzy search.
4. **Differentiators**: cross-tree relationship finder ("Wanjiru is your second cousin once removed"), print/flipbook templates. Voice entry comes later (deferred).
5. **Go-to-market**: marketing site with sign-up, video walkthroughs recorded from the real app.

## Working conventions

- Project root: `/Users/steekam/sandbox/connections`. Each worker writes only to its own folder under `docs/` unless told otherwise.
- Write plain, clear English. Lead with decisions, then reasons. Mark anything needing a human choice under a heading "Decisions needed".
- Do not commit; the orchestrator commits.
