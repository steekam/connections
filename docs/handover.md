# Handover, 2026-11-30 (updated 2026-12-05)

Where Tawi stands after the live proof run, and what is left. Start with `docs/brief.md` for the
decisions; this page is the short version.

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

- App: https://tawi.steekam.workers.dev
- Landing page: https://tawi-site.steekam.workers.dev
- Code: `main` at `18f22ab`, deployed 2026-12-05. No new migrations since the proof run, so the
  production data below is untouched.

Production runs packages A and B: accounts, on-phone encryption, recovery page, second phone,
backups, sharing with invites and owner approval, sync, telemetry and feedback, fuzzy search, the
relationship finder, the tree view and the Pindo redesign.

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
3. **Two "I have read this" buttons (P3).** Still open: the share screen can show the same conflict
   warning twice, once for each stale client id. The screen now groups identical warnings, so the
   person sees one; the duplicate still comes from the engine.

## Owed deliverable: the guides (brief item 40, part 2)

Nothing is written yet: `docs/guides/` does not exist and the site has no Help pages. The
screenshots are ready in `docs/delivery/proof/2026-11-29/`. The intended shape, from the brief:

- one source of steps feeds both a Help page set on the landing site (plain words, one screenshot
  per step, large type) and a test script in `docs/guides/` with an expected result and a pass/fail
  box per step;
- ten guides: install on iPhone and Android; create an account and save the recovery page; add
  your family including several wives; find a relative; how you are related and the couple check;
  invite and approve a relative (second keeper first); add a second phone; save and restore a
  backup; get back in with the recovery page; send feedback.

Useful screenshots: `00-welcome*`, `01-sign-up`, `02-lock`, `03-recovery-page` (blur the words
before publishing), `04-first-person`, `05-second-wife`, `08-family-tree-zoomed`, `09-search`,
`10-related`, `11-couple-check`, `12-feedback`, `13-feedback-sent`, `14-invite`, `15-join-waiting`,
`16-approve`, `17-shared-tree`, `19-backup`, `21-restore-words`, `22-new-phone`,
`23-recovery-page-entry`, `24-add-phone-old`.

Astro builds the site from `apps/site/src/pages`; a Help section needs a new page or two and links
from the landing page. Deploy with `mise run deploy:prod`.

## Bigger gaps, in order of what the product promised

1. **Printing and flipbooks are not built.** Print is in the MVP brief (item 7) and
   `@tawi/print-templates` is a stub; the placeholder page and its menu entry are gone, so nothing
   in the app offers it. This is the largest missing piece of the original idea.
2. **Cross-tree matching is not built.** Separate trees, groups, possible matches, same-person
   links and "shared with me" have no screens. The finder works inside one tree; it has not been
   tested across two trees on one account.
3. **Second phone linking needs a real-phone test.** A headless browser cannot scan the QR. The
   same applies to a completed recovery and to install on a real iPhone and Android.
4. **Known package B limits:** a second phone of the same account does not get shared trees; a
   backup cannot be restored over a shared tree; only the inviting phone can approve; a very large
   first publish may not fit.

## Housekeeping

- Production now holds the invented test data from this run: 2 accounts, 1 tree, 1 invite, 1
  feedback row. Keep the password out of the repo. Delete the rows before real families join if
  you prefer a clean start.
- The preview and production deploy paths, migrations and secrets are described in
  `docs/delivery/deployment.md`.
- Repeating the proof run: see the last section of the report.
