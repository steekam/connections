# Workflows

Each flow lists steps as the user sees them. **E2EE friction** notes mark where end-to-end encryption makes the experience harder than a normal app, with a proposed softening. Screen numbers refer to `screens.md`.

## 1. Sign up

1. Welcome → "Start my family".
2. "Setting this up for yourself, or helping someone?" (sets Simple mode and text size).
3. Name, then phone or email.
4. "Use this phone's fingerprint or face" → passkey created. The device generates the account keys; the passkey's PRF output (where supported) or the password wraps them.
5. Recovery kit (screen 3): save PDF / print / show words. "Remind me later" allowed once.
6. "Who are you?" → first person created → straight into flow 2.

**E2EE friction**
- *The recovery kit is a new idea for most people.* Softening: frame it as "like the spare key you leave with your mother"; make the PDF the default (one tap to save to phone files or print); keep a persistent Home card until it is done; offer "Add another phone" as a second path, because most families have one.
- *Passkey PRF is not available on every phone/browser.* Softening: detect support silently; fall back to password without explaining the cryptography. Never show both choices to an elder unless the first fails.
- *No "Forgot password? We'll email you".* Softening: say it once, plainly, at sign-up ("We can't reset it, because we never see your family"), and turn the limitation into the privacy promise.

## 2. First tree in under 3 minutes

Target: a new user has 8–12 people (self, parents, grandparents, partner, children) within 3 minutes, without reading help.

1. "Who are you?" First name, birth year (optional). Save. (≈15 s)
2. Wizard card: "Add your mother" with name field and "I don't know" / "Skip". (≈15 s)
3. "Add your father" (same). (≈15 s)
4. "Do you have a partner?" Yes → name. No/skip. (≈15 s)
5. "Do you have children?" → "How many?" stepper → one name field per child, all on one screen; other parent prefilled with the partner. (≈40 s)
6. "Add your mother's parents?" → two names on one screen. Same for father's. (≈50 s)
7. Done screen: tree view with everyone; "You've added 11 people. Next: share with a relative."

Rules: every step has Skip; "I don't know" creates an Unknown placeholder only if the user continues upward from it; a helper can fill it in while the elder talks.

**E2EE friction:** none visible. Typing is saved on the phone first; the first change also sends the family to the server as a one-member tree, locked with the person's own keys, and later changes follow as sealed updates. Encryption runs in a worker so typing never lags.

## 3. Add a person by voice (later, not in MVP)

Deferred by brief decision 11. The future flow is: record → process (on device, or as decided then) → the suggestions open in Review suggestions (screen 10), the same step editors use for relatives' suggested changes. Nothing from voice enters a tree without a human tap. Building the review step for relatives' suggestions now means voice later only adds the recording screen and the processing.

**E2EE friction to resolve then:** speech-to-text and turning a story into people need compute that old phones lack, and cloud processing would break "not even us". This stays an open question for the voice cycle; it is not an MVP decision.

## 4. Invite a relative who has no account

1. Family header menu → "Share this tree" (screen 13).
2. Choose "Send a link", permission ("See"), duration.
3. App creates the invite: the link carries a token (for the server) and a key fragment after `#` (never sent to the server). Opens the system share sheet with a prefilled message: "<Name> invites you to join <family> on Tawi. Open this link: <link>".
4. Brian taps the link → Accept invite (screen 14): "Achieng invited you to see 'Ochieng family'".
5. Sign up inline (name + passkey), recovery kit (deferrable).
6. App uses the key fragment to unlock the tree key and downloads the tree.
7. "Where are you in this family?" → picks himself (or "I'm not in it yet" → suggests adding himself as a suggestion for Achieng).
8. Achieng gets a Home card: "Brian joined Ochieng family."

**E2EE friction**
- *The key is in the link; a forwarded link gives access.* Softening: one-person links by default (the first account to accept claims it); the keeper sees "Brian accepted" and can remove access; optional "Ask me before they can see" (the keeper's device approves and wraps the key for Brian's account specifically). Recommend approval-required for "Edit" invites, open for "See".
- *Some apps strip the part after `#`.* Softening: detect a missing fragment and show "This link was cut short. Ask Achieng to send it again"; also offer a 6-word "invite code" fallback the inviter can read out on a call.
- *The keeper must be online once for key exchange in approval mode.* Softening: invite links (non-approval) need no keeper action after sending.

## 5. Join a group

1. Group admin creates group → gets a join link (same token + `#key` design) → shares in the church WhatsApp group.
2. Member taps link → "Join 'St. Peter's Guild'?" with admin name, member count.
3. Sign up or sign in inline.
4. "Share your family with the group?" Choose trees (or "Not now, just look"). Each tree shared shows "All 30 members will see everyone in this tree."
5. Group page; background matching starts: "Looking for connections across 30 families. This can take a few minutes."
6. Home card when done: "2 possible connections found."

**E2EE friction**
- *Each member's device must download and decrypt every shared tree.* Softening: download on Wi-Fi by default, show progress in people not megabytes, cap photos to thumbnails until opened.
- *Removing a member requires re-keying for future content.* Softening: invisible to users; the admin taps "Remove" and the next device to sync performs the re-key. Copy stays honest about what the removed person already saw.
- *Admin left and nobody can add members.* Softening: require two admins when a group passes 10 members.

## 6. Find a relation across trees

1. Connections → "How are we related?" (screen 17).
2. Pick two people (search covers every tree the user can see).
3. Device builds a combined graph from: each tree's people, plus same-person links approved by both families, plus (marked) links only the user has confirmed and match suggestions nobody has confirmed yet.
4. Shortest kinship paths computed; result named in plain words with half/step qualifiers and "once removed" explained on tap.
5. If a path depends on an unconfirmed match: "If these two Wanjirus are the same person…" with a button to flow 7.
6. Result shows limits (generations covered per side). "No connection found" never reads as "not related".

**E2EE friction:** the finder only knows trees on this device. Softening: say which trees were searched ("Searched your family, Kevin's family and 30 trees in St. Peter's Guild") and offer "Ask Kevin to share his mother's family too".

## 7. Confirm same-person across trees

1. Trigger: a match suggestion card, the finder's "check" button, or a person page "Is this the same person as someone else?".
2. Same-person review (screen 18): side-by-side, matching and conflicting fields highlighted. Optional note to the other family ("My mother says she married twice").
3. Choose "Same person" / "Not the same" / "Not sure".
4. **"Same person"** (brief decision 9):
   1. The link is saved privately in the proposer's encrypted space. The proposer sees it at once, badged "Waiting for approval".
   2. The app sends a proposal to each of the two trees. If the proposer edits one of them, that side is approved immediately.
   3. Each tree's editors get a Home card and a "Waiting for you" item. The first editor of that tree to answer decides for that tree.
   4. An editor opens Approve a same-person link (screen 18a) and chooses "Yes, same person", "Not the same" (with optional reason) or "Ask me later".
   5. **Yes:** the link is written into that tree. Viewers of that tree see "Also in Mercy's family" on Wanjiku's page, but can open Mercy's family only if it is shared with them.
   6. **Both trees approved:** the badge becomes "Confirmed by both families"; the finder drops the "unconfirmed" mark.
   7. **One tree says no:** that tree never gets the link; the proposer is told which family declined and why; the proposer keeps a private link only if they choose "Keep it for me anyway".
   8. **No answer in 14 days:** one reminder to that tree's editors; the proposal stays open until answered or withdrawn. The proposer can withdraw at any time.
5. **"Not the same"** is remembered so the suggestion never returns for that pair.
6. **Later changes:** an approved link can be removed by any editor of either tree; it is removed from that tree only, and the proposer and the other tree's editors are told.

**E2EE friction**
- *The server cannot tell editors what the proposal is about.* Softening: the proposal travels as an encrypted message to the tree's members; the server only routes "a message for tree X". The Home card text is built on the editor's device after decrypting.
- *The approving editor may not have access to the proposer's tree.* The proposal must carry enough for a fair comparison. Softening: the proposal includes a copy of only the proposed person's card (name, years, place, parents' and partners' names), encrypted to that tree's editors, never the whole tree. The proposer sees exactly what will be sent before confirming.
- *Approval needs an editor to be online.* Softening: no deadline; the proposer's private link works for them meanwhile, so nobody is blocked.

## 8. Print a flipbook

1. Family menu → Print → template gallery → "Flipbook: one family per page".
2. Options: start person, generations down, include photos, hide dates for living people (default on).
3. Preview renders on device page by page; first page appears within 2 s, rest stream in.
4. "Save PDF" → system share/print sheet.
5. Optional "Send to a print shop" → explicit warning: "The print shop will see everything in this PDF."

**E2EE friction:** none for the user; rendering is local. Old phones may be slow with photos. Softening: render in a worker, show page count progress, offer "without photos" when the device is slow.

## 9. Recover account

1. New phone → Welcome → "I already have an account" → enter phone/email.
2. Choose a way back (screen 21):
   - **Other device:** old device shows "Approve new phone?" with a code; new device scans QR. Keys transfer encrypted device to device.
   - **Recovery kit:** scan QR on the printed kit, or type the 24 words with autocomplete.
   - **Trusted relatives:** ask 3 of the 5 relatives chosen earlier to help; each releases a share of the key after a waiting time. See "Trusted-relative recovery" below.
3. Every family the account owns downloads from the server and decrypts, shared families included, with no backup file. The account's vault holds the newest membership-log head of each tree, so the phone refuses a server log that forks or rolls back. "Welcome back."
4. Prompt: "Your old phone is gone? Remove it" (revokes that device's access).

**E2EE friction:** a lost phone is no longer a lost family: the server holds every family as ciphertext, so any one of the passkey, the password or the recovery page brings everything back. Only losing all three loses the family, and nobody, including the Tawi team, can open it then. The backup file stays as an extra copy. Softening: (a) push "Add another device" early, (b) social recovery as the elder default because families are the natural safety net, (c) for shared trees, the data is not truly lost: relatives can re-share to a new account; say so on the dead-end screen.

### Trusted-relative recovery

Rules the screens must keep (crypto-design §5). Each one closes a way for someone to take over the account.

**Choosing helpers (before any loss)**
- Scan each helper's code, or pick them from a shared family and then type the safety code they read out. Never from a list the server offers. Five helpers, any three of them; the owner chooses the waiting time (3 days unless changed).
- Each helper's app checks the request is from the person they know before saying "You are now a helper for Wanjiru".

**Recovering**
1. New phone → "Ask my family to help" → the screen shows six words and "Call one of your helpers and read them these words."
2. The helper opens the request, rings the person (or sits with them) and **types the six words they hear**, picking from suggestions as they type. The app never shows the expected words and has no "Yes, they match" button.
3. The helper's app shows the waiting time counting from when it first showed the request. It sends the share only after that, when the helper opens the app again or by a reminder.
4. **The helper then sends the check code:** "Show this to Wanjiru" (a code to scan in person), "Send it on WhatsApp or SMS", or "Read these eight words". The person recovering scans, pastes or types it. The app must never fill it in from the server.
5. **Then a second helper:** "Now call another helper and get their code too." The app needs two that agree, and offers no way to skip the second.
6. If a check fails, say so plainly and stop: "This does not match what Auntie Njeri sent. Someone may be trying to trick you. Do not continue."
7. After recovery, if the person's old family trees do not appear: "Stop. This is not your account. Do not add anything. Call a helper."
8. After recovery the app replaces the account's keys, prompts for a new recovery kit and makes new helper shares. Relatives are told to compare safety codes again.

**The owner's side**
- Every device and the email get "Someone asked your family to recover your account" with **Stop this**, for the whole waiting time.

## 10. Revoke a share

1. Family menu → "Who can see this" (screen 15).
2. Tap Brian → "Remove access" → confirm: "Brian will no longer see new changes. What he already saw may still be on his phone."
3. App rotates the tree key in the background and re-shares with everyone else (invisible).
4. Undo for 10 seconds (before rotation commits).
5. Expired time-limited shares follow the same path automatically, with a Home card "Kevin's access to your family ended today."

**E2EE friction:** revocation cannot erase copies already decrypted on Brian's device. Softening: be honest in copy; for sensitive branches recommend sharing less rather than relying on revoke; the app on Brian's device deletes its local copy when it next syncs and sees removal (best effort, stated as such).

## 11. Add a new phone

The new phone shows a code; the old phone scans it. Whoever holds the new phone gets the whole account, so a person who is talked into scanning a stranger's code loses everything (crypto review H6). Elders are the likely target. These rules are for WP-08 and WP-11.

1. **Only one door.** The old phone reads these codes only inside Settings → "Add a new phone". Every other scanner (adding a relative, the recovery kit, the check code) shows: "This is a code for adding a new phone. If someone sent it to you or asked you to scan it, stop." It offers no button to continue.
2. **Live camera only.** No scanning from a photo, a screenshot, a link or pasted text. The app does not register the code's prefix as a link it opens.
3. **Short life.** A code lasts two minutes, then the new phone shows a fresh one.
4. **Say it plainly before sealing:** "This gives that phone your whole account: every family tree you can see, now and later. Continue only if you are holding that phone." Buttons: "I am holding it" and "Stop".
5. **Ask again for the fingerprint, face or password** right before sending. An unlocked phone is not enough.
6. **The new phone asks "Is this you?"** with the account name and safety code before it keeps anything: "Check that your old phone shows the same numbers."
7. **Tell everyone.** Every device of the account and the account email get "A new phone was added", with **"This wasn't me — remove it"**. Removing it revokes the device, **rotates the master key and identity keys** (the new phone had them), and rotates the trees the person owns.
8. **Helping from far away is not this flow.** A relative who cannot hold the new phone uses the recovery kit or trusted-relative recovery.

