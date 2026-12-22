# Handover: where Tawi stands (2026-12-22)

What is live, what nobody has tested, what is missing and what waits on the owner. Decisions are in `brief.md`.

## Live

- App: https://app.tawi.steekam.me
- Landing page and Help: https://tawi.steekam.me
- `mise run release` deploys `main` and applies migrations (`delivery/playbooks.md`).

Production runs accounts, on-phone encryption, the recovery page, a second phone, backup files, sharing with owner approval, sync, photos, "Ask for their side" (a relative answers from a link with no account), search, the relationship finder, the couple check, cross-family matching, telemetry, feedback and alerts.

| Build flag | State | Hides |
|---|---|---|
| `TAWI_TRUSTED_RECOVERY` | off | Trusted people. Its API routes are live. Its guide waits in `apps/site/src/guides-off/` |
| `TAWI_ASK_THEIR_SIDE` | on | "Ask for their side" |
| `TAWI_PHOTOS` | on | Photos |

## Not tested: needs real phones or people

1. Open an "Ask for their side" link from WhatsApp at the largest text size, type a name, a husband and two children, use other apps for five minutes, then come back. The typing should still be there.
2. Link a second phone by QR, install Tawi and complete a recovery, on an iPhone and on an Android.
3. Take a large camera photo, an iPhone's included. Check that the tree's text is easy to read now that cards are wider.
4. Time the password unlock (Argon2id, target under 1.5 s) on a 2 GB Android and an older iPhone. Lowering the cost later needs new clients everywhere.
5. Measure a large family on a low-end phone: search takes about 100 MB of memory at 50,000 people on a Mac.
6. Watch an older person use Simple mode. Until one has, the site must not say it is easy for grandparents.
7. Paste the landing page link into WhatsApp and check that the picture shows.
8. Run a restore drill and an accessibility check with a person before more families join.

## Before public launch

- **An independent crypto review.** The checklist and the owner's four questions about trusted-relative recovery are in `architecture/trusted-recovery.md`. That recovery stays off until then.
- **The final web address and Cloudflare account, before real families join.** Passkeys are bound to the domain, and Durable Object data cannot move between accounts.
- **Name:** clear the trademark and register the domains (`brand/naming.md`).
- **People who know the families** review 40 kinship labels (`packages/domain/test/golden/kinship-labels.txt`), the couple check's cut-off at third cousins, its clan and percentage wording, and the name-spelling clusters in `@tawi/search`.
- Delete invented test data and `smoke-` accounts from production D1.
- Keep a copy of `AUTH_PEPPER` and `LOG_HASH_KEY` in a password manager. Cloudflare never shows them again, and password sign-in stops working without the pepper.

## Not built

Largest first, by what the product promised:

1. **Printing:** wall chart and flipbook (brief 7). `@tawi/print-templates` is a stub and nothing in the app offers it.
2. **Groups** (stream kinds are reserved; the API answers 501).
3. **Replacing identity keys** after "Remove this phone" or a recovery. The removed phone keeps the keys it had until each tree removes and re-invites the person (brief 31).
4. **Sources and one accepted value per fact:** when two relatives disagree, keep both with who said each; the keeper picks, and can undo (client request).
5. **A viewer who can suggest changes**, reusing Review suggestions. Shares that end on a date.
6. **Paste text** and propose people from it, on the phone (client request).
7. Editor invites and view links (brief 32), changing someone's role in the app, "How I sign in" (change password, add a passkey later), deleting an account.
8. A readable GEDCOM copy, a page that opens a locked copy offline, scheduled or off-Cloudflare backups (only D1 Time Travel exists), backup to the user's own cloud (`architecture/backup-and-recovery-plan.md`).
9. Email: no provider is set up, so recovery requests show only on the owner's other phones. Nobody is told when a phone is added or when a member's keys change.
10. Pruning old updates, a preview environment, signed releases (#40), voice (`architecture/voice-and-ai.md`), Swahili and Kikuyu, walkthrough and explainer videos, the waitlist and launch waves.

## Known limits

**Security and release** (details in `architecture/threat-model.md`)
- A same-person proposal reaches both families within seconds, so the server can link them by timing. The planned random delay is not wired in.
- There is no auto-lock, and a member cannot leave a family; an owner must remove them.
- `localStorage['tawi-test-recovery-delay']` shortens the trusted-people wait in every build, not only test builds.
- `mise run release` does not pass `RELEASE` to the app Worker, so its telemetry cannot name the release.

**Families and phones**
- A phone opens one family at a time. The account vault remembers which.
- The app refuses a rolled-back or forked vault but does not explain it on screen. A brand-new phone cannot tell an old vault from a current one.
- A backup of a shared family, restored on a phone with no family, makes an unshared local copy.
- Any editor with a modified app could rename a member. Nothing caps a tree's text storage; photos stop at 100 MB a family.

**Asking a relative**
- A link lasts 14 days and holds 5 waiting answers. Collecting one frees a place. An answer waits 30 days.
- A link cannot be seen or cancelled from the keeper's second phone.
- Only the keeper who made the link can review an answer that has photos.
- "Same person" at review discards the dates typed for that person.
- If the link's maker leaves or loses edit rights, the link and its waiting answers are deleted.

**Photos**
- A removed photo frees its space after 30 days, so a full family waits.

**Tests**
- Two CI tests fail now and then, and `smoke` can run before Cloudflare serves the new build (#72).
- A WebKit run of `sharing.spec` once looped between a sync warning and navigation. If it returns, capture a trace before changing the test.

**Landing page and Help**
- On a phone the tree picture shows all three houses with text of about 9px. A swipeable full-size tree would start with the third wife's house off screen, which ranks the houses.
- Help pictures stay light in dark mode, and one moves between runs (#68).
- A browser that requests a missing `/_astro/` file caches the 404 for a year.
- Wording problems in the app: #70. The design pass is #48.

## Questions for the owner

1. The first person you invite can change everything, including who sees the family. The page says so. Keep that, or soften the app's rule for a first invite?
2. The site's CSP blocks the analytics script Cloudflare adds. Allow it, to count visits? The app itself stays free of it.
3. Cloudflare's managed `robots.txt` blocks AI training crawlers and allows search. Keep it?

## Kept outside `main`

Paused work was tagged `archive/backup-google-drive`, `archive/canvas-v2` and `archive/canvas-editing`. **The tags are not in this clone or on GitHub** (checked 2026-12-22).
