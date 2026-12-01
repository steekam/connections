# Handover, 2026-11-30

Where Tawi stands after the live proof run, and what is left. Start with `docs/BRIEF.md` for the
decisions; this page is the short version.

## Live now

- App: https://tawi.steekam.workers.dev
- Landing page: https://tawi-site.steekam.workers.dev
- Code: `main` at `96dc40d`. No code changed during the proof run; the only new files are the
  proof screenshots and `docs/delivery/proof/2026-11-29/REPORT.md`.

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

## Fix before the first family

1. **The "Start my family" placeholder (P1).** `apps/app/src/screens/welcome.tsx` links to
   `/welcome/who`, a placeholder that tells people the page is still being built. Point it at
   `/sign-up`. Then run `mise run check`, commit, and `mise run deploy:prod`.
2. **The tree opens clipped (P2).** At 390 px the second house is off-screen until "Smaller" is
   tapped twice. Fit the tree to the width on open, or add a "Fit" control.
3. **Two "I have read this" buttons (P3).** Seen on the share screen after an approval. Check for
   a doubled read receipt.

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

1. **Printing and flipbooks are not built.** Print is in the MVP brief (item 7), the family menu
   links to `/family/print`, and `@tawi/print-templates` is a stub. This is the largest missing
   piece of the original idea.
2. **Cross-tree matching is not built.** Separate trees, groups, possible matches, same-person
   links and "shared with me" are placeholders. The finder works inside one tree; it has not been
   tested across two trees on one account.
3. **Second phone linking needs a real-phone test.** A headless browser cannot scan the QR. The
   same applies to a completed recovery and to install on a real iPhone and Android.
4. **Known package B limits:** a second phone of the same account does not get shared trees; a
   backup cannot be restored over a shared tree; only the inviting phone can approve; a very large
   first publish may not fit.

## Code conventions for errors

Effect's `Result` is the one way a computation reports success or failure as data. Domain,
sync and the app's form/change helpers all return it, and tests read it with `Result.isSuccess`,
`Result.isFailure`, `Result.getOrThrow`.

- A pure function that can fail returns `Result.Result<A, E>`. Do not add a local
  `{ ok, value }` shape; there were five, all with different field names, and they are gone.
- `E` is a named type — `RuleViolation[]`, `WriteError`, `DraftErrors`. Import the type; never
  copy another module's codes into a second union. `Refusal` is `RuleViolation | WriteError |
  { code: 'view-only' }` for exactly this reason.
- Anything that can throw stays throwing: crypto, WebCrypto, the Worker's HTTP handlers. Convert
  to `Result` only at the boundary where the caller has to branch. `apps/api` expresses failures
  with `HttpApiError.Problem` classes and `catchTags`, which is the same discipline in Effect's
  error channel.
- A value that crosses a boundary and can be refused is a tagged value, not an exception: a
  socket frame that does not decode is `{ code: 'bad-frame' }` (`decodeServerMessage`), and the
  client closes and re-syncs while the server closes with 1008. `Data.TaggedError` is for
  failures inside an Effect fibre, e.g. `Disconnected` in `packages/sync/src/engine/client.ts`.

## Housekeeping

- Production now holds the invented test data from this run: 2 accounts, 1 tree, 1 invite, 1
  feedback row. Keep the password out of the repo. Delete the rows before real families join if
  you prefer a clean start.
- The preview and production deploy paths, migrations and secrets are described in
  `docs/delivery/deployment.md`.
- Repeating the proof run: see the last section of the report.
