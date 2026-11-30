# Proof run on the live site, 2026-11-29

The light proof run from brief item 40, part 1: the full pilot flow driven on
https://tawi.steekam.workers.dev in desktop Chrome at phone width (390 × 844, 2×) with
agent-browser. Every screenshot in this folder comes from the live site. The family is invented.

**Result: the pilot flow works end to end, with three problems to fix and several gaps to know
about.** The guides (item 40, part 2) are not written yet.

## What was run

| # | Flow | Result | Evidence |
|---|---|---|---|
| 1 | Landing page and start | **Fails one step.** "Start my family" opens a placeholder that says "This page is still being built. Nothing here is saved yet." The form behind it does work, but the copy is wrong for a pilot. | `00-welcome.png`, `00-welcome-iphone-full.png` |
| 2 | Create an account | Pass. Name, consent switch, password lock, then the recovery page. | `01-sign-up.png`, `02-lock.png` |
| 3 | Recovery page | Pass. Words, print and file buttons, the "I have saved it" switch, then Done. | `03-recovery-page.png` |
| 4 | Add your family | Pass. First person, husband, two children, a second wife, her two children. The form already says "second wife", and the tree labels the two houses "First wife" and "Second wife". | `04-first-person.png`, `05-second-wife.png` |
| 5 | Tree | Pass, with a display problem. At 390 px the right-hand house is cut off until "Smaller" is tapped twice. | `08-family-tree.png`, `08-family-tree-zoomed.png` |
| 6 | List and search | Pass. "mercy" finds Mercy Chebet with her parents named. | `07-family-list.png`, `09-search.png` |
| 7 | How are we related? | Pass. Amina and Mercy: "Mercy is your step-daughter." | `10-related.png` |
| 8 | Couple check | Pass. "Not related by blood: step-mother and step-daughter." | `11-couple-check.png` |
| 9 | Send feedback | Pass. The form sent, and the row is in production D1 (`feedback`, kind `problem`). Email delivery was not confirmed. | `12-feedback.png`, `13-feedback-sent.png` |
| 10 | Invite a relative and approve them | Pass. The first invite is forced to be a second keeper. Joseph redeemed the link with the spoken code, asked to join, Amina approved on the inviting phone, and Joseph then saw the family. | `14-invite.png`, `15-join-waiting.png`, `16-approve.png`, `17-shared-tree.png` |
| 11 | Edit from the second phone | Pass. Joseph added Caleb as Grace's child; Amina's phone showed Caleb after reload. Sync works both ways. | `18-sync.png` |
| 12 | Save a backup | Pass. The file `tawi-backup-2026-11-29.tawi` was written to Downloads. | `19-backup.png` |
| 13 | Restore from backup | Partly. The file was accepted and the screen asked for the 24 words, then stopped because the words were not kept for the test. | `20-restore.png`, `21-restore-words.png` |
| 14 | Add a second phone | Partly. The new phone shows a QR square; the old phone's "Open the camera" screen opens. A headless browser has no camera, so the scan itself was not completed. Needs a real-phone test. | `24-add-phone-old.png`, `22-new-phone.png` |
| 15 | Get back in with the recovery page | Partly. The entry screen offers a scan or 24 typed words. Not completed, for the same reason as the restore. | `23-recovery-page-entry.png` |
| 16 | Lock and unlock | Pass. A reload locks the app; the password opens it again. | `06-unlock.png` |

## Problems to fix

1. **"Start my family" lands on a placeholder (P1).** `apps/app/src/screens/welcome.tsx` links to
   `/welcome/who`, which exists only in `screens/registry.ts`. The placeholder's primary button
   goes on to `/sign-up`, so nothing is broken, but a pilot family reads "This page is still being
   built". Change the href to `/sign-up` (both buttons on that placeholder already do). Keep the
   route as a redirect for old links if wanted.
2. **The tree opens clipped on a phone (P2).** The default zoom puts the second house off-screen.
   Two taps on "Smaller" fit it. Open fitted to the width, or show a "Fit" control.
3. **The share screen shows two identical conflict warnings (P3).** After the second phone joined
   and this phone was unlocked again, two cards said "A change from Amina's phone was not accepted,
   because it claimed to come from another phone. Ask an owner to check." Each had its own "I have
   read this" button. They are two `client-id` warnings from two stale Yjs client ids
   (`packages/sync/src/engine/warnings.ts`, `replica.ts`). The cause is this phone's earlier session,
   not another person, so the wording is wrong here, and the same warning should be shown once.
   Worth fixing before families use two phones.

## Gaps to know about

- **Printing is not built.** `/family/print`, wall chart and flipbook are placeholders, and
  `@tawi/print-templates` is a stub. This is one of the original ideas, so it is the largest
  missing feature.
- **Cross-tree discovery across separate trees, groups, possible matches and same-person links
  are placeholders.** The finder was proven inside one tree only. The hub at `/connections` is a
  placeholder page that links to the two real screens.
- **The known package B gaps still hold:** a second phone of the same account does not receive
  shared trees; a backup cannot be restored over a shared tree; only the inviting phone approves;
  a very large first publish may not fit.
- **Not tested:** offline use, install on a real iPhone and Android, the QR scan, a completed
  recovery, two different trees in one account, very large trees, trusted-relative recovery.

## Test data left in production

The run created two accounts (Amina Kiptoo and Joseph), one tree, one invite and one feedback row
in `tawi-prod`. The family is invented, and the tree is encrypted on the test browsers only. Leave
it for now; before the first real family joins, either delete the rows or accept them as pilot
noise. Do not put the test password in the repo.

The QR squares in `03-recovery-page.png` and `22-new-phone.png` are pixelated on purpose: the
originals held a recovery key and a live device-link code.

## How to repeat

```bash
export AGENT_BROWSER_SESSION=tawi-proof
agent-browser set viewport 390 844 2
agent-browser open https://tawi.steekam.workers.dev/welcome
agent-browser snapshot -i
# then drive with click/fill on the refs, and save screenshots with:
agent-browser screenshot docs/delivery/proof/<date>/<name>.png
```

Use one session per phone (`tawi-proof` and `tawi-proof-b`) when testing sharing.
