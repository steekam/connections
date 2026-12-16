> This describes an earlier build of the app. Open items are tracked in issue #48. Its screenshots were removed from the repo; git history keeps them.

# UX audit, December 2026

A hands-on walk through the built app at `main` (02c71de), on 9 December 2026. I used the app, not
the code. The tree canvas keeps its look; these findings are about what confuses, blocks or slows
people, and what looks unfinished.

**How it was run.** `mise run build`, then `wrangler dev` on a local port with a fresh local
database, as the e2e config does. A Playwright script drove Chromium as a Pixel 7 at 390 × 844, with
spot checks at 1280 × 800, in light and dark, and in Simple mode. Three phones, each a separate
browser profile: Wanjiru (the keeper), Kariuki (a second keeper) and Nyokabi (view-only).

**The family built.** Wanjiru signs up, adds her father Kamau, her mother Njeri, Kamau's second wife
Wambui and third wife Akinyi, and two children under each wife. Then she adds her own children,
undoes one, removes one and brings that one back.

**Overall.** The core works. Adding three wives and their children from Kamau's page took about 25
taps for five children, and every child landed in the right house. The relation finder answered
"Otieno is your half-brother" with a clear path. Backup, restore, lock and feedback all worked.
What hurts is the edges: a new person is left alone after their first name, the canvas buttons
around a man with several wives collide, and sharing never tells either side what to do next.

Sizes: **small** is a few hours, **medium** is one to three days, **large** is more than that.

## Fix before this release

Nine items. Each blocks or misleads someone on the main path: first family, sharing, or getting
back in.

### 1. After the first name, a new person is left on an empty page

**Tried:** Signed up, saved "Wanjiru", expecting to build the family next.
**Happened:** The app opens Wanjiru's own page: "Living", two buttons and a large empty space
(screenshot 1). Nothing says "add your parents next". The tree, which is the best place to add
people and has "Save and add another", is one tab away and never offered. The add form on a
person's page has no "Save and add another", so the five children took five round trips.

![Wanjiru's page right after sign-up: two buttons and blank space](ux-audit-2026-12/01-first-person-page.png)

**Fix (the smallest guided first family): medium.** After "Add your name", open the tree with the
person's own card selected, and show one line above the bottom panel that changes as they go:

1. "Next: add your mother and father." (points at the Parent button)
2. "Did your father have more than one wife? Add each one from his card." (shown once a father exists)
3. "Add children from each mother's house. Use Save and add another." (shown once a wife exists)

Each line has "Not now", and the hints stop after the third step or the first dismissal. No new
screens, no wizard. Also add "Save and add another" to the add form on person pages (small).

### 2. A first-time visitor sees an empty family before any account exists

**Tried:** Opened the app address for the first time.
**Happened:** "Your family", "Saved on this phone", a Simple mode switch and the full tab bar, as if
the app were ready (screenshot 2). Tapping "Add my name" then jumps to the dark welcome page, which
asks them to start again with "Start my family". The sign-up screens also show "Saved on this phone"
and the tab bar, though nothing is saved yet.

![The empty family a visitor sees before signing up](ux-audit-2026-12/02-visitor-empty-family.png)

**Fix: small.** Send anyone without an account to `/welcome` first. Hide the save chip and the tab
bar until the account exists. Ask the Simple mode question after sign-up, on the "Add your name"
screen.

### 3. The add buttons around a man with several wives pile on top of each other

**Tried:** On the tree, tapped Kamau to add a child with his second wife.
**Happened:** "Child with Njeri", "Child with Wambui" and "Child with Akinyi" sit on the house
labels and on each other; "SECOND HOUSE" and "Wambui" become unreadable (screenshot 3). On a child's
card, the "Child" button covers the next sibling's name, and "Parent" covers the house label. This
is the main action for the families Tawi is built for. It happens at 1280 too (screenshot 16).

![Kamau selected: the three Child-with buttons overlap the house labels](ux-audit-2026-12/03-canvas-buttons-collide.png)

![At 1280: the Parent and Child buttons cover the house label and Mwangi](ux-audit-2026-12/16-wide-tree.png)

**Fix: medium.** When a person has more than one partner, do not draw the "Child with …" buttons on
the canvas. Put one "Add a child" button on the card, and ask "Who is the other parent?" in the form,
as the person page already does. Keep the other buttons clear of house labels and neighbouring cards.

### 4. Every house says "order not known", cut off and running into the next house

**Tried:** Looked at the whole family after numbering the wives first, second and third.
**Happened:** Each house label reads "FIRST HOUSE Njeri order not kn…", and the text runs under the
next label (screenshot 4). It reads as if the wives' order is unknown, which contradicts the
"second wife" the person just chose. The "?" key does not explain it.

![House labels with "order not known" cut off](ux-audit-2026-12/04-order-not-known.png)

**Fix: small.** If it means the children's birth order, say "birth order not known" once in the "?"
key and drop it from the labels. At the least, keep it inside the house's width.

### 5. The keeper is never told that a relative is waiting to join

**Tried:** Sent an invite to Kariuki. Kariuki opened it and tapped "Ask to join".
**Happened:** Wanjiru's Home shows nothing new (screenshot 5). "Kariuki wants to join" appears only
under Menu, then "Share this tree". The invite text says "come back here", but people will not
remember where "here" was.

![Keeper's Home while Kariuki waits: no sign of the request](ux-audit-2026-12/05-keeper-home.png)

**Fix: small.** Put a card at the top of Home: "Kariuki wants to join. Call them and check the
numbers." It opens the share page.

### 6. A relative who joins is never asked which person they are

**Tried:** As Kariuki, joined Wanjiru's family.
**Happened:** Kariuki lands on Home with Wanjiru's recent people and no relationship words
(screenshot 6). The tree is "Around Wanjiru". Nothing says "you are in" and nothing asks "which one
is you?", so "your sister" and the relation finder never work for him. The only way is a "This is
me" item hidden in a person's Menu. The view-only member gets the same.

![Kariuki's first screen after joining](ux-audit-2026-12/06-joiner-home.png)

**Fix: small.** After joining, show one screen: "You can now see Wanjiru's family. Which one is
you?", with the search box and "I am not in it yet". Then open the tree on their card.

### 7. The recovery page changes if you tap "Remind me later"

**Tried:** At sign-up, the recovery page showed 24 words starting "time, session, double". Tapped
"Remind me later". Later, from Share, opened the recovery page again.
**Happened:** The words were now "rocket, dad, onion, airport…". Only the second page counts. Someone
who printed the first page, then tapped "Remind me later" because they were unsure, keeps a useless
page and is told nothing (screenshot 7). If they later lose the phone and the password, the family
is gone.

![The recovery page at sign-up](ux-audit-2026-12/07-recovery-page.png)

**Fix: small.** Keep the first page on the phone until it is confirmed, and show the same words
again. If a new page must be made, say so: "This is a new page. Throw away any earlier one."

### 8. "I cannot get in" on the lock screen offers only "Delete and sign in again"

**Tried:** On the lock screen, as someone who forgot the password, tapped "I cannot get in".
**Happened:** A sheet: "Start again on this phone?" with a red "Delete and sign in again" and "Keep
everything" (screenshot 8). It says to do it "only if you have your passkey, your password or your
recovery page", which a person who forgot the password cannot judge. The real choices (recovery
page, other phone) come only after deleting. Changes not yet sent from the phone could be lost.

![The lock screen's "I cannot get in" sheet](ux-audit-2026-12/08-cannot-get-in.png)

**Fix: medium.** Make "I cannot get in" open the "Get back in" choices first. Use the recovery page
or the other phone while the local copy is still there, and delete the local copy only as the last
step. Show the delete choice only when the header said "Saved everywhere".

### 9. A view-only member is invited to share

**Tried:** As Nyokabi (view-only), looked at Home and tapped "Share with a relative".
**Happened:** Home lists "Share with a relative: You choose what they may do". The share page then
says "First, save your recovery page … then share" (screenshot 9). Nyokabi cannot share at all.
Nothing tells her she can look but not change.

![The share page as a view-only member](ux-audit-2026-12/09-viewer-share.png)

**Fix: small.** Hide "Share with a relative" and "Share this tree" for view-only members. Put one
line under the family name on Home: "You can look. Wanjiru and Kariuki can make changes."

## Later

Ranked by how much they hurt.

10. **Adding a parent when both are already recorded.** On the tree, Otieno's "Parent" button opens
    "Add Otieno's mother", set to "Born to them", with Akinyi right above (screenshot 10). The error
    "already has two birth parents" shows only after Save. Fix: hide the Parent button, or default to
    "Step-parent" and say why. Small.

    ![Add Otieno's mother, while his mother is on screen](ux-audit-2026-12/10-third-parent.png)

11. **Remove and bring back are hard to find.** Remove is the last item in a person's Menu, next to
    "This is me". Bring back is under Me, then "Recently removed". Searching for a removed person
    says "No one called Amani in this family" (screenshot 11). Fix: in that empty search, add
    "Amani was removed on 9 December. Bring back". Small.

    ![Search for a removed person](ux-audit-2026-12/11-search-removed.png)

12. **Simple mode is barely larger and drops the main question.** Simple mode raises list text from
    18 to 20 px, keeps "Writing size: Normal", and removes Search and Connections, so an elder cannot
    find a person or ask "How are we related?" (screenshot 13). Fix: turn on "Bigger" with Simple
    mode, and keep a search box and "How are we related?" on its Home list. Small.

    ![Simple mode Home](ux-audit-2026-12/13-simple-home.png)

13. **Home has no tab.** "Family" opens the tree. Home (recent people, next steps) appears after
    sign-up and some "Done" buttons, with no tab highlighted, and no tab leads back to it. Decide whether Home is the Family tab's first screen or goes away. Medium.
14. **Toasts cover the page title on the tree and follow you across screens** (screenshot 12). The
    "Added Achieng" message from Kamau's page reappears over the tree's heading. Fix: clear toasts on
    navigation, or keep them at the bottom everywhere. Small.

    ![A toast covering the tree's heading](ux-audit-2026-12/12-toast-covers-title.png)

15. **With a person selected, the tree gets about 40% of a phone screen** (screenshot 15). The
    selected-person panel, the zoom bar and the tab bar stack up. Fix: fold the zoom bar into the
    panel while someone is selected. Medium.

    ![Otieno selected on a phone](ux-audit-2026-12/15-selected-panel.png)

16. **"Ways back in" talks about a passkey the person does not have** (screenshot 14). With only a
    password, it says "On a new phone you sign in with your passkey". Fix: name the way they set up.
    Small.

    ![Ways back in](ux-audit-2026-12/14-ways-passkey.png)

17. **"Done" on the recovery page goes Home, not back to Share.** From Share, "Make the page" leads
    to the recovery page; after "Done" the person is on Home and must find Share again. The button
    also says "Make the page" when a page was already shown at sign-up. Small.
18. **Undoing an add puts the person in "Recently removed".** Baraka, added by mistake and undone,
    shows there with "Bring back". Fix: leave undone adds out. Small.
19. **The invite message does not say who sent it.** "Join our family tree on Tawi. Open this link…"
    Fix: "Wanjiru invites you to her family on Tawi." Small.
20. **Three date formats.** "9 December 2026" (Recently removed), "December 9, 2026" (My phones),
    "12/9/2026" (Restore). Fix: one format everywhere. Small.
21. **Co-wives are "your step-mother".** In many families a father's other wives are called mother
    ("mama mdogo"). Ask the families which word they want. Small once decided.
22. **"Who told you this?" on your own name.** The first-person form asks for a source about
    yourself. Hide it there. Small.

## Out-of-date guides and in-app text

- `docs/guides/03-add-your-family.md`, step 1: says Tawi asks **Let's start with you**. The screen is
  **Add your name**. The expected result "Your family appears" is really the person's own page.
- `03-add-your-family.md`: "A message at the top says who was added." On person pages the message is
  at the bottom.
- `08-save-and-restore-a-backup.md`: "Tap **Choose file**" — the button is **Backup file**. The
  expected result "the file name and the date" shows only "Saved on 12/9/2026". On the same phone it
  never asks for the 24 words; it restores on **Restore**.
- `12-ways-back-in.md`: promises three rows including **People I trust**. In this build trusted
  recovery is switched off (`TAWI_TRUSTED_RECOVERY`), so there are two rows. It also says **Add
  another phone**; the app says **Add a new phone**.
- `13-trusted-people.md`: the whole guide describes a feature that is off in this build. Mark it as
  not in this release, or take it out of the tester set.
- In-app, Ways back in: "sign in with your passkey" for password-only accounts (item 16).
- In-app, Share: "Make the page" when the page was already shown (item 17).
- In-app, lock screen: "I cannot get in" means "delete this phone's copy" (item 8).

## What I could not test

- **Passkeys and fingerprint sign-in.** Headless Chromium has no passkey support, so every account
  used a password.
- **Adding a second phone by camera,** printing the recovery page, and recovery by typing the 24
  words (the words were not kept).
- **WhatsApp and SMS hand-off,** installing to the home screen, and real offline use.
- **Safari on iPhone.** Everything ran in Chromium with a Pixel 7 profile; WebKit was not run.
- **Real touch:** pinch, pan and drag on the canvas. Taps were scripted.
- **Trusted people,** which is switched off in this build.
- **Feedback delivery.** The local server accepted the message; no email was checked.
