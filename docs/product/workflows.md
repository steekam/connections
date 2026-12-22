# Workflows

Rules for flows that cross several screens, mostly where encryption makes them harder than in an ordinary app. Section numbers are fixed, because code and docs cite them. What is not built is listed in `docs/handover.md`.

## 1. Sign up

Name → passkey (or password) → recovery page → "Who are you?" → the tree.

- Present the recovery page as "the spare key you leave with your mother".
- Try the passkey quietly and fall back to a password. Do not explain the cryptography or offer both.
- Say once, plainly: "We can't reset it, because we never see your family."

## 2. First tree in three minutes

Target: 8 to 12 people in three minutes, without help. Every step can be skipped. "I don't know" creates a placeholder only if the person builds upward from it.

## 4. Invite a relative

1. An owner makes a link for one person and sends it by WhatsApp or SMS. The link's secret sits after `#`, so the server never sees it.
2. The relative opens it, makes an account and waits. An owner calls them, checks the safety code and lets them in. If another owner approves, they type the code (crypto-design §7).
3. The relative picks themselves in the tree.

- A shared family needs two owners, so the first person invited becomes one.
- Some apps cut off the part after `#`. Say "This link was cut short" and ask for a new one.

## 6. Find a relation across families

The finder knows only the families this phone can read, so it says which ones it searched. A path that rests on an unconfirmed match says "If these two Wanjirus are the same person…".

## 7. Same person in two families (brief 9)

1. "Same person" saves the link privately for the proposer, who sees it at once, marked "Waiting for approval".
2. Each family's editors get a request. If the proposer edits one of them, that side is approved at once. The first editor to answer decides for their family.
3. The request carries only the proposed person's card (name, years, parents). The proposer sees what will be sent first.
4. If one family says no, it never gets the link, and the proposer learns why and may keep a private one.
5. Any editor may remove the link from their own family later. Nobody has a deadline.

## 9. Get back into an account

A passkey, the password, the recovery page or another phone brings back every family, shared ones included, with no backup file. Losing all of them loses the account. For a shared family, a relative can invite the person again: say so.

The rules for trusted people are in `docs/architecture/trusted-recovery.md`.

## 10. Remove someone

"Brian will no longer see new changes. What he already saw may still be on his phone." The keys change in the background (crypto-design §9). For a sensitive branch, share less rather than count on removal. Brian's app deletes its copy when it next learns of the removal, if it is an honest app.

## 11. Add a new phone

The new phone shows a code and the old phone scans it. Whoever holds the new phone gets the whole account, so someone talked into scanning a stranger's code loses everything (crypto review H6). Elders are the likely target.

1. **Only one door.** The old phone reads these codes only inside "Add a new phone". Every other scanner says: "This is a code for adding a new phone. If someone sent it to you or asked you to scan it, stop."
2. **Live camera only.** No photo, screenshot, link or pasted text.
3. **Short life.** A code lasts two minutes.
4. **Say it before sending:** "This gives that phone your whole account… Continue only if you are holding that phone." Buttons: "I am holding it" and "Stop".
5. **Ask again for the fingerprint, face or password** right before sending.
6. **The new phone asks "Is this you?"** with the account name and safety code before it keeps anything.
7. **Tell every device and the account email**, with "This wasn't me", which removes the phone and replaces the account's keys. **Not built.**
8. **Helping from far away is not this flow.** Use the recovery page.
