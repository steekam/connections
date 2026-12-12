# Handover, 2026-11-30 (updated 2026-12-10)

Where Tawi stands after the live proof run, and what is left. Start with `docs/brief.md` for the
decisions; this page is the short version.

## Update, 2026-12-11 (photos)

Each person can have a photo, shown on the tree, lists, search and their page. A relative can send
photos through "Ask for their side", and backups include them. The phone shrinks every photo before
locking it (at most about 130 kB a person); the server allows 100 MB a family. A removed photo is
deleted after 30 days. Switch off with `TAWI_PHOTOS=0`. Needs migrations 0013 and 0014.

Known limits: only the keeper who made the link can review an answer that has photos; a family that
is full waits 30 days for removed photos to free space; nothing here has been tried on a real phone.
On one, check a large camera photo (including an iPhone's) and whether the tree's text is still
easy to read now that cards are wider.

## Update, 2026-12-10 (release core done)

Everything on the release list (`docs/product/spec-gap-audit.md` §3) is live except the pass on real
phones, which a person has to do:

1. Open an "Ask for their side" link from WhatsApp at the largest text size, type a name, a husband
   and two children, use other apps for five minutes, then come back. The typing should still be there.
2. Link a second phone by QR, install Tawi, and complete a recovery, on an iPhone and an Android.

New today: any keeper can let an invited relative in, not only the phone that sent the invite
(crypto-design §7). Usage alerts and the daily summary email are switched on. (The summary email was removed on 2026-12-12.)

## Update, 2026-12-09 (UX audit fixes)

The nine "Fix before this release" findings of `docs/design/ux-audit-2026-12.md` are fixed on
`main`, not pushed or deployed. Screenshots are in `docs/design/ux-audit-2026-12/fixed/`.

- A new family opens on the tree with the person's own card chosen and one hint line that can be
  dismissed. Simple mode opens the person page instead, with no hint.
- The recovery page keeps the same 24 words until it is saved. The draft is sealed in the device
  record, as the saved page already is.
- "I cannot get in" on a locked phone reopens the family on that phone with the recovery page or
  another phone. Deleting the copy is offered only when the server had everything it held.
- Home tells the person who sent an invite that a relative is waiting (in the app only), and a
  relative who is let in is asked which person they are.

Trusted people stays switched off (`TAWI_TRUSTED_RECOVERY`); its guide is parked in
`apps/site/src/guides-off/`. The repo has only `main`. The paused Google Drive backup and the two
canvas prototypes are kept as local tags: `archive/backup-google-drive`, `archive/canvas-v2` and
`archive/canvas-editing`. No GitHub jobs run on a schedule.

## Update, 2026-12-05 (every family on the server)

Branch `everything-on-server`, not deployed. Needs migration `0006_account_vaults.sql`.

- **Every family is on the server from creation**, as a one-owner tree with its keys wrapped to the person's own identity key, through the ordinary sync path (`apps/app/src/sharing/auto.ts`, `publishFamily`). A family made earlier uploads once at the next unlock (up to 8 s, skipped offline). What was typed meanwhile moves into the engine's documents (`carryOver` in `packages/sync/src/doc.ts`), and Undo keeps working across the switch (`session.moveTo`).
- **Account vault** (`packages/crypto/src/account-vault.ts`, `apps/api/src/handlers/vault.ts`, `apps/app/src/sharing/server-vault.ts`): one sealed record per account with each tree's newest verified log head, which person is "me", and the open tree. Compare-and-set on a version number. A recovered phone replays the server log against it and refuses forks and older versions. Design in `docs/architecture/crypto-design.md` §6.1.1.
- **Recovery** by recovery page, password or passkey restores the account, then `bringFamilyBack` (`apps/app/src/sharing/restore.ts`) downloads and opens the family, shared or not. With no family on the server it falls back to the backup file.
- **Passkey is the default** on sign-up where the platform has PRF (`canUsePasskey`).
- **Copy and docs** say the family is kept on the server, locked. Free-plan arithmetic is in `docs/delivery/deployment.md`.

Known limits: a phone opens one family at a time (the vault names which); a vault rollback or fork is refused and logged to the console but the screen does not yet explain it; a brand-new phone cannot tell an old vault from a current one; the e2e suite now registers a real account per test, so each test uses a random `cf-connecting-ip` (`e2e/tests/fixtures.ts`). Tests: `packages/crypto/test/account-vault.test.ts`, `apps/api/test/worker/vault.test.ts`, `apps/app/test/server-vault.test.ts`, e2e `server-copy` and `account`.

## Update, 2026-12-05 (shared-family limits)

Three known limits of package B are closed (branch `fix/shared-trees-limits`, not deployed):

1. **Second phone gets shared families.** The QR link now carries the shared tree's id, the newest
   verified log head and who the holder is; the new phone fetches the log and keys from the server,
   checks the log holds that head and opens the family without a backup. Phones that sign in by
   password, passkey or recovery page now open them too, through the account vault (see the entry above).
2. **Restore over a shared family.** Same family: the backup's missing records are added as one
   ordinary, undoable edit; another family: refused. Rules in `docs/architecture/crypto-design.md` §11.
3. **Duplicate conflict warning (P3).** Root cause was in the engine: a phone refused its own first
   upload (written under pre-engine client ids) once per document. Fixed in `replica.ts`; the screen
   no longer groups warnings.

Tests: `packages/sync/test/engine.test.ts` ("client ids"), `packages/crypto/test/recovery.test.ts`
(trees in the link), `apps/app/test/vault.test.ts`, `apps/app/test/restore-merge.test.ts`, and e2e
`shared-warnings`, `shared-second-phone`, `shared-restore`. Still open: a backup of a shared family
restored on a phone with no family creates an unshared local copy (it should open the shared tree).

## Update, 2026-12-05

- **Screen-load flake fixed at the cause and deployed** (commit `068714b`). Every lazy screen was a bare
  `import()`: one dropped fetch left a blank page, and Safari/WebKit remembers a failed script until
  the page reloads, which is why the WebKit sign-up test sometimes never saw its first field. Screens
  now retry once, and if that fails the app shows "This page did not load" with **Try again** (a
  reload). Tests: `apps/app/test/retry-import.test.ts` and `e2e/tests/screens-load.spec.ts`.
- **Re-verified, not trusted:** after the interrupted run, format, lint, typecheck, unit tests and
  build were re-run clean, and the e2e suite five times (4 of 5 fully green; the one failure was the
  undo test below). The live bundle hash equals the tested build.
- **Undo flake: fixed by removing read-aloud** (2026-12-05, brief item 42). That WebKit test failed 4 of
  40 repeats before the removal and 0 of 40 after, run on identical code otherwise. In WebKit the
  read-aloud item was the first entry of the header menu and changed the menu while the test
  navigated it. The feature, its menu item and its list-screen button are gone.
- **CI, first real run on GitHub (2026-12-05):** the format and lint job failed because `oxfmt` and
  `oxlint` were bare commands and CI has no `node_modules/.bin` on PATH; fixed in `mise.toml`
  (`_.path`). All jobs then passed except one WebKit run of `sharing.spec.ts` "invite, approve, sync
  both ways, then remove", which timed out filling the search box ("element was detached from the
  DOM, retrying" for 3 minutes). The failure snapshot shows the page on "Share this family" with the
  "claimed to come from another phone" warning, so the screen changed under the test. It passed on
  re-run, so it is a timing flake on the slow runner, but it may hide a real loop between the sync
  warning and navigation. If it recurs, capture a trace (`--trace on`) before touching the test.
- **Guides are written and live:** ten guides at `/help/` on the landing site (sources in
  `apps/site/src/guides/`), with tester copies in `docs/guides/` (`mise run guides`). The recovery
  page and pairing QR images are blurred, including the copies under `docs/delivery/proof/`.

## Live now

- App: https://app.tawi.steekam.me
- Landing page: https://tawi.steekam.me
- Code: the last `mise run release` of `main`, which prints `RELEASE PASS <commit>` and applies any
  new database migrations.

Production runs accounts, on-phone encryption, the recovery page, second phone, backups, sharing
with invites and owner approval, sync, telemetry and feedback, fuzzy search, the relationship
finder, cross-family matching, adding relatives on the tree, a hint line for a first family and the
Pindo design. Trusted-people recovery is built but switched off. Alerts are on
(see `docs/delivery/playbooks.md`).

## Asking a relative about their side

A keeper taps **Ask for their side** on a person's page and sends the link. The relative opens it in
any browser, with no account, and answers about the husband or wives, children, parents and siblings.
The answers are sealed on the relative's phone before they are sent. The keeper reviews them on
**Review suggestions**, ticks who to add and taps **Add to the family**. Nothing joins the tree until
then. Build flag `TAWI_ASK_THEIR_SIDE` (`apps/app/src/config.ts`, `apps/app/vite.config.ts`): on by
default; a build made with `TAWI_ASK_THEIR_SIDE=0` hides it. The guide is
`apps/site/src/guides/ask-a-relative.md`.

Known limits:

- A link holds up to 5 waiting answers, not 5 in total. It frees a place when the keeper's phone
  collects one.
- An answer waits 30 days from when it was sent. A link lasts 14 days.
- A link made on one phone cannot yet be seen or cancelled from the keeper's second phone.
- If the person who made a link leaves the family, or can no longer make changes, the link and its
  waiting answers are deleted.
- Home asks every 15 seconds whether there is a new answer.
- Choosing "Same person" at review discards any dates typed for that person.
- The cleanup cron that deletes expired links runs only in production.

## What the proof run proved

Driven live at phone width in desktop Chrome, with an invented family and two browser sessions
standing in for two phones:

- sign up, lock, recovery page, add a family with a first and second wife, tree and list;
- fuzzy search and "How are we related?" ("Mercy is your step-daughter");
- the couple check ("Not related by blood: step-mother and step-daughter");
- invite by link plus spoken code, join request, approval on the inviting phone;
- the shared tree appearing on the second phone, and an edit from that phone syncing back;
- encrypted backup written to disk; restore accepting the file and asking for the 24 words;
- the new-phone QR screen, the old-phone camera step, and the recovery-page entry screen;
- feedback stored in production D1.

Full pass/fail detail and screenshots: `docs/delivery/proof/2026-11-29/REPORT.md`.

## Fixed since the proof run

1. **"Start my family" (P1).** It now opens sign-up directly. `/welcome/who` and the other
   placeholder screens are gone, with their menu entries. Live since 2026-12-05.
2. **The tree opens clipped (P2).** Names stay large on open, so a wide family is panned; the tree
   menu now offers **Show the whole tree**. Live since 2026-12-05.
3. **Two "I have read this" buttons (P3).** Fixed in the engine, see the update above.

## Guides (done)

Fourteen guides live in `apps/site/src/guides/*.md`. `mise run guides` builds them into the Help pages
on the landing site and into the tester copies in `docs/guides/`. Edit the sources, never the copies.

## Bigger gaps, in order of what the product promised

1. **Printing and flipbooks are not built.** Print is in the MVP brief (item 7) and
   `@tawi/print-templates` is a stub; the placeholder page and its menu entry are gone, so nothing
   in the app offers it. This is the largest missing piece of the original idea.
2. **Groups are not built.** Possible matches and same-person links across families are.
3. **Second phone linking needs a real-phone test.** A headless browser cannot scan the QR. The
   same applies to a completed recovery and to install on a real iPhone and Android.
4. **Known package B limit:** a very large first publish may
   not fit.

## Housekeeping

- Production now holds the invented test data from this run: 2 accounts, 1 tree, 1 invite, 1
  feedback row. Keep the password out of the repo. Delete the rows before real families join if
  you prefer a clean start.
- The preview and production deploy paths, migrations and secrets are described in
  `docs/delivery/deployment.md`.
- Repeating the proof run: see the last section of the report.
