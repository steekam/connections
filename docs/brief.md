# Tawi: product brief and decisions

The numbered decisions here win over every other doc. Code and docs cite them by number ("brief 22"), so never renumber them. Where a later decision changes an earlier one, the earlier one says so.

"Connections" is the internal codename. The product is Tawi.

## Problem

Large, spread-out families lose track of how people are related. Several marriages (including polygamous ones), children born outside marriage, migration and lost contact mean you can live near a second cousin for years without knowing. Elders hold most of the knowledge, and it dies with them. Two people who want to marry may want to check that they are not closely related.

## Product in one sentence

People build their family tree, share it privately with the relatives they choose, and find out how they connect to people in other trees shared with them. Nobody, including the Tawi team, can read a tree unless its owner shared it with them.

## Users

- **Keeper**: builds and maintains a tree. Often 30–55, comfortable with phones.
- **Elder**: 60 or older, holds the knowledge, low confidence with technology, perhaps poor eyesight.
- **Relative or viewer**: receives a shared tree, browses, searches, perhaps adds their own branch.
- **Group member**: a church, clan association or group of friends who share trees with each other.
- **Couple**: two people who share trees to see whether and how they are related.

## Decisions

1. **End-to-end encryption.** The device encrypts all tree content (names, dates, photos, notes, voice transcripts). The server stores ciphertext and the least metadata it needs to route and authorise: account and tree ids, membership, roles, timestamps, blob sizes.
2. **Private by default.** Only people the owner shared a tree with can see it. No public trees and no search across users.
3. **Discovery across trees runs on the device.** The app decrypts every tree the user can open and matches people locally. The server never computes matches.
4. **PWA first.** Installable on Android and iOS, works offline, syncs when online. No native store apps for v1.
5. **Elder-friendly is a hard requirement.** Large text and targets, plain words ("Add a child", never "Create node"), one task per screen, undo everywhere, no dead ends. (44 moves the largest sizes into Simple mode.)
6. **The family is a graph, not a binary tree.** A person can have several partnerships, at once or over time. Children link to one or two parents with a type (biological, adopted, step, foster, guardian, unknown). Dates can be partial or approximate.
7. **Printing happens on the device.** Templates render to PDF in the browser. Any print-shop integration is an explicit export by the user, never a server render.
8. **Stack defaults:** TypeScript end to end, a PWA on Cloudflare Workers, Durable Objects (sync per tree), D1 (metadata) and R2 (encrypted blobs), libsodium for crypto, Astro for the site. (26 replaces React.)
9. **Same-person links across trees need approval.** The app proposes the link to both trees, and an editor of each must approve before it is written there. Until then it stays private to the proposer.
10. **No business model.** No pricing, plans, paywalls or monetisation in specs or the build. (Copy may say "Free", owner 2026-12-16.)
11. **Voice entry is deferred.** Suggestions from any source go through one review step, so voice can use it later.
12. **"How are we related?" ships in the MVP** for trees the user can see. Matching across many trees follows after a performance test on a 2 GB phone.
13. **Product defaults (reversible):** any editor can approve a same-person link and the first answer decides; the approver sees only the proposed person's card; the proposer can keep a declined link privately; viewers see names and relationships of living people but not exact dates or private details unless the owner allows it; "Unknown" placeholders never auto-match, and siblings share one placeholder parent. (30 and 32 replace "owners and editors can re-share".)
14. **Delivery defaults:** pnpm workspaces and Node via mise; one Worker serves app and API; dagre and our own SVG for the tree; `@react-pdf/renderer` for print; Dexie, encrypted at rest; TypeScript 7; Cloudflare Access on preview; Turnstile only on the site's waitlist; Backblaze B2 for off-Cloudflare ciphertext backups; captions and music but no voiceover in explainer videos. An agent and then the user review crypto code before anything goes public.
15. **Sync engine:** settled by 19.
16. **Public repo, MIT licence.**
17. **Pilot families are available.** The client will pilot with his own family and others he can reach.
18. **Name: Tawi** (Swahili for "branch"). **Tagline: "Know your people."** The user clears the trademark and registers tawi.app and tawi.family before public launch. (37 replaces the Kanga visual direction.)
19. **Sync engine: Yjs**, encrypted and signed per update batch. The Durable Object only orders, checks and stores ciphertext; clients compact. Yjs stays behind the `sync` package interface.
20. **Recovery:** passkey for everyday unlock, password optional; a printed recovery page, required before owning a shared tree; a new phone by QR scan; trusted-relative recovery with a delay during which the owner can refuse; prompt until every shared tree has two owners. (The original 3 of 5 and 72 hours became 2 of 3 and 24 hours on 2026-12-06: `architecture/trusted-recovery.md`.)
21. **Architecture defaults:** invites use join mode (single use, 7-day expiry, an owner approves the newcomer); read-only links that carry the key are opt-in and last 24 hours. The timing leak on same-person proposals is accepted. A reviewer sees name, birth-year range and parents' names, which the proposer can trim. Unknown living status counts as living unless born over 100 years ago. Prints show only names for living people. Keep updates 30 days after a snapshot plus the last three snapshots (32: nothing is pruned yet). No duress mode in v1. Match scoring uses hand-set weights and no telemetry. libsodium sumo loads only on the unlock screen.
22. **Finder and sharing rules from research:** the finder lists every path, blood and in-law, and handles double relationships through co-wives. The couple check shows a verdict first, then the relatedness percentage, only after both people opt in. Every share has its own "can see living people's details" switch. Invites support an optional code read aloud over the phone.
23. **The couple check also flags "same clan"** from the `clan` fact, apart from genetic closeness, because Kalenjin and Somali custom forbids marriage within a clan.
24. **This brief wins** over any other doc.
25. **Encrypted backups to the user's own storage.** The app writes a locked file the user saves anywhere. Its key comes from the recovery page or a backup password, never the server. Automatic backup to Google Drive or iCloud comes later.
26. **Stack changes, overriding 8 and 14:**
    - **SolidJS 2 replaces React**, with Solid's own router and stores.
    - **UI SDK** (`@ui-sdk/core`, `@ui-sdk/solid`, beta) provides behaviour: focus, keyboard, popups, ARIA. Tawi's look sits on top.
    - **Effect 4** in the API Worker and in shared packages: `domain` defines its types with Effect Schema, `sync` uses Effect for retries and streams, and the HTTP contract is `@tawi/api-contract`. `crypto` stays plain synchronous TypeScript so the audited surface stays small. CI keeps a bundle budget.
    - **Flashwright replaces Playwright** for end-to-end tests and recordings.
27. **Isometric illustrations** live in `packages/illustrations`. (37 limits where they appear.)
28. **Sessions and notices:**
    - Sessions use an HttpOnly, Secure, SameSite=Strict cookie, never a bearer token. State-changing routes also require a custom header.
    - The server may store an account email for security notices only. It is account metadata, optional, and shared with no one but the mail provider. Emails never contain tree data or key material.
29. **Crypto review 1 decisions:**
    - **Encryption enforces living people's privacy, not screens.** Each tree has a second "details" key, given only to members whose share includes living people's details. Exact dates, places, contacts and private notes of living people, and hidden people, live in a separate encrypted document under it.
    - **No public key directory.** Recipient keys come only from the verified membership log, a verified invite binding or a QR scan.
    - Trusted-relative recovery follows the review's H1 fix in full. Safety codes are 30 digits plus a QR code.
    - `shamir-secret-sharing` 0.0.4, pinned.
30. **Editors can invite, owners admit.** An editor may create a join invite, but only an owner signs the newcomer into the membership log. (Deferred by 32: only owners invite today.)
31. **Crypto review 2 decisions:**
    - **Replace identity keys whenever access must be revoked**: a lost phone, a leaked password, a removed trustee, a replaced recovery page, and after any recovery. Rotating only the master key is hygiene and is never presented as revoking anyone.
    - Editor invites follow the review's design: the editor vouches with a signed inbox item, an owner compares the safety code, and the newcomer gets at most what the editor holds.
32. **Pilot scope (2026-11-29):** two owners per shared tree; editors and viewers; owner invites with approval; the recovery page; passkey or password; a second phone by QR; backup files. **Deferred:** editor invites, view links that carry the key, changing identity keys in place (remove and invite again instead), and pruning. The server keeps every encrypted update; snapshots are only a cache. (Trusted-relative recovery has since been built and is switched off.)
33. **A shared tree needs two owners.** A sole owner cannot get new keys into their own tree, because nobody can remove and re-invite them. The app guides the keeper to pick a second owner before anyone else joins. A private tree may have one.
34. **Work cut from the pilot (2026-11-29):** print and flipbook, cross-tree links (since built), groups, video walkthroughs, signed releases. A further crypto review is required before any public launch. Still owed: a short check of the round-3 fixes (H1, M1, M2, M3), which no review has covered.
35. **Marking someone living or hidden is not retroactive.** The server keeps every update, so a member with only the main key and a modified app could recover values written before the mark. Restricted fields of anyone not known to be dead go to the details document from the first entry, and the app must warn when an owner hides someone earlier members have seen. Proper erasure (re-keying the main document) comes later.
36. **Legible and calm, not big and bright.** The first look read as made for children; the redesign and a full landing page followed.
37. **Visual direction: Pindo** (`DESIGN.md`), with thin-ruled tree and relationship layouts. It replaces Kanga; the name, Fork mark and tagline stay. All co-wives' house headers share one colour, so colour never ranks wives. Illustrations use the Pindo palette and appear only on the landing page, the recovery page and a few empty and error screens.
38. **Passing tests are not proof.** Check the live app after each production deploy. (40 sets how.)
39. **Telemetry, error reports and feedback:** first-party only, on Cloudflare's free tier, with no third-party scripts in the app and no Cloudflare Web Analytics there.
    - Events come from a fixed allow-list, with no account, device or tree ids and no names or content. Nothing is sent before consent at sign-up.
    - Error reports carry type, code location and version. Messages that could hold family data are dropped.
    - One feedback form attaches safe context and says plainly that the text goes to the Tawi team. D1 stores every message; email goes out through Email Routing on `tawi.steekam.me` only, so other @steekam.me mail is untouched.
    - No uptime job (user, 2026-12-09).
40. **Proof after a deploy:** drive the live site at phone width, then the user tests on their own phone with the guides. Guides have one source and two outputs: Help pages for families and a test script in `docs/guides/`. Pictures use invented families only.
41. **Pilot deployed 2026-11-29.** Current state: `handover.md`.
42. Two decisions carry this number:
    - **Proof run done 2026-11-30.** What is still open is in `handover.md`.
    - **Read-aloud removed (user, 2026-12-05).** No menu item, button or mention in guides or on the site. The spoken invite code is a different thing and stays.
43. **Anything that arrives is a proposal (client feedback, 2026-12-05).** Data from a form, pasted text or another family arrives with a source, is matched against existing people first, can be undone, and never writes itself into the tree.
44. **Two profiles (user, 2026-12-06).** The default interface is for the keeper: 18px body, 48px targets, IBM Plex Sans. Simple mode holds the elder accommodations: Atkinson, 20px, 56px targets, words under icons, a chooser page for adding a relative, list first. It is offered at first run and in "Writing size", and it keeps every feature (#67). Contrast, reduced motion and screen-reader support stay on for everyone. Copy says "Deceased", "Sex: Female / Male", "Approximate", "Save your recovery page".
45. **Adding a person asks for less (2026-12-17).** Every add form asks for a first name, a family name, sex and whether they have died. Years sit in a closed "Add a year, if you know it" fold, kept because age checks and matching use them; a year box takes "about 1950". The account holder is asked once, at sign-up, and then taps "Add my name" (the button stays so that a new account can still restore a backup into an empty phone). Everything else is on **Change details**. "Born to them" and "Married the traditional way" are the folded defaults. "Are they a couple with a parent already here?" starts on "No, or not sure" and never blocks saving. Nothing the model can hold was removed.
46. **Landing page (user, 2026-12-22).** It speaks to the keeper first and to a relative who was sent a link second. It leads with "how are we related", then why to start now, several wives, relatives answering from a link, who can open the family, and Simple mode. It shows pictures of the real app, drawn by `mise run screens` from one invented family. Copy has no slogans apart from the tagline and ranks no family. Rules: `design/site-rubrics.md`. Evidence: `design/site-claims.md`.

New questions for the owner go in `handover.md`.
