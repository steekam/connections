# Trusted-relative recovery

Status: **built for the release, not yet independently reviewed** (2026-12-06). It needs an independent crypto review before the public launch; the checklist is at the end. Builds on crypto-design §5, `packages/crypto/src/social-recovery.ts` and crypto reviews 1 and 2. The 2026-11 "pilot" deferral (brief 32) is over: this is part of the release (owner decision, brief 43).

The person who lost the phone, the passkey, the password and the recovery page can still get the family back if enough of the people they chose agree. Nobody else can: not one relative, not the Tawi team, not someone who copies the server.

## Decisions

| Question | Decision |
|---|---|
| Who can be a trustee | Any person with a Tawi account, never the owner. Two ways to choose one: **from a shared family** (the keeper already shares with them; pick the person, then type the safety code they read out), or **by a link and a spoken code** (like an invite; the helper opens the link, types the code, and reads their safety code aloud). Never from a list the server offers. |
| How many, how many needed | Default **2 of 3**. Allowed: 2 of 3, 2 of 4, 3 of 4, 2 of 5, 3 of 5. Never fewer than 2 needed and never fewer than 3 people (one spare, so one lost account does not end recovery). |
| What a trustee holds | One Shamir share of a random secret, signed by the owner and sealed to the trustee's key. One share alone reveals nothing about the secret. A trustee cannot read the family, and cannot recover alone. |
| Waiting time | **24 hours** by default, set at setup (the owner may pick 12 hours, 24 hours or 3 days). **Shorter if the owner's own phone confirms**: an owner device signs "this request is me", and the trustees' apps then skip the wait. |
| Who is told | Every other phone of the owner shows a full-screen notice with **Stop this**, the whole time. The account email, if any, gets a notice. Every trustee sees the request in their inbox. |
| Who can stop it | Any device of the owner, alone. Trustees: two of them, so that one coerced or mistaken trustee cannot block the real owner for good. A trustee who doubts a request also simply does not answer. |
| After use or removal | A new random secret, a new set id and a higher generation; the old shares and the old wrap are deleted from the server. |

## Who holds what

```
secret SR (32 random bytes)   split with Shamir into n shares, any t rebuild SR
KEK_social = kdf(SR)          wraps the master key (UMK); the wrap sits on the server
share record (signed by the owner's identity): account, set id, generation, t, n, delay,
              owner keys, the trustee's fingerprint, the share
sealed to each trustee's box key before it leaves the owner's phone
```

The server holds the sealed shares and the wrap. It cannot open a share (it lacks the trustees' keys) and the wrap is useless without SR. **A server compromise gives nothing**: not the shares, not the key, not the family. What it can still do is the denial and metadata set in the threat model: say that a set exists and who the trustees are, refuse to answer, or invent a request.

## How the owner chooses trustees

1. Me → Keep my family safe → **People I trust**. The screen says in plain words what this is, that trusted people can never open the family alone, and what they will be asked to do.
2. The keeper adds a person one of two ways.
   - **Someone from a shared family.** Pick them. The app shows the safety code field: "Call Njeri and ask her to read the 30 numbers on her screen, under Me." The keeper types them. Only a match makes the person *confirmed* (`confirmSafetyCode`; there is no "they match" button).
   - **Anyone, by link.** The app makes a link (fragment secret, 7 days) and a six-digit spoken code. The keeper sends the link on WhatsApp or SMS and reads the code aloud. The helper opens the link, signs in or makes an account, types the code, and the app posts their keys with a MAC under the link secret (`inviteBindingMac`). The keeper's phone checks the MAC (`verifyInviteBinding`), which proves the keys are from the person who held the link and spoken code, not a server swap. Then the same safety-code step makes them *confirmed*.
3. With three confirmed people the keeper chooses how many must agree (the default is 2) and the waiting time, and the app makes the set (`createSocialRecovery`) and uploads the sealed shares.
4. **A trustee's phone must accept** (`acceptRecoveryShare`), which checks the owner's signature against an identity the trustee confirmed the same way. A person who has not accepted holds a share that does nothing. The owner's screen shows who accepted. Recovery needs `t` accepted trustees.

Confirmed identities are kept on the keeper's phone (sealed with the phone's local key). They are not on the server.

## How a trustee proves it is them when helping

Three independent things, none of which the server can fake:

1. **Possession**: only the trustee's key opens the sealed share, and only a share signed by the owner is useful.
2. **A signed approval** (`recovery-approval`): the trustee's identity key signs account, own account, set id and the request key. The server stores it with the response. A signature for one request does not verify for another.
3. **The person on the phone**: before the app answers, the trustee phones or meets the requester, who reads six words shown on the new phone. The trustee **types** what they hear (nothing is prefilled, there is no "they match" button). Only the words of this request's key pass.

## The recovery flow

On a **new phone** the person chooses "I lost my phone and my words" → **Ask my trusted people**.

1. They give their email or phone, or the code a trusted person sent (the account's check code). The new phone makes a one-time key pair for this request and shows **six words**. Nothing is secret about the words; they name this request key.
2. The server stores the request, the proof hash (`SHA-256` of a proof only this phone can make), a waiting time from the set and the first-seen time, and **tells the owner**: every phone of the account (notice and Stop this) and the email.
3. The new phone shows the **waiting screen**: time left, how many trusted people have answered (for example "1 of 2"), and what to do next: "Call one of your trusted people and read them these words."
4. Each trusted person's inbox shows "**Wanjiru asked for your help to get back in.**" It says: call Wanjiru yourself on a number you know; ask her to read six words; type them. The app shows no expected words. When the words match, and the wait is over on **their own phone's clock** (or the owner confirmed), the app seals the share to the request key, signs the approval and sends both. The trustee then gives Wanjiru their **check code** (QR, message or eight words) over a channel the server does not carry.
5. When `t` trustees have answered, the wait is over and nobody cancelled, the server lets the new phone collect the sealed shares. The phone needs **two check codes from two trustees that agree**. It combines the shares, opens the key bundle, and only keys that match the identity both trustees named are accepted (`combineRecoveryShares`).
6. The person sets a lock (passkey or password) on the new phone as in any sign-in. Their families download. **If their families do not appear, the app says stop**: this is not their account.
7. The new phone deletes the old set and **makes a new one** (see rotation).

### Shortening the wait

An owner phone that still works shows "Someone asked to get into your account. Was this you?" with **Yes, it was me** and **No, stop this**. Yes signs an approval (`recovery-owner-approval`) under the owner's identity key and tells the server to release. A trustee app that finds this signature, valid for this request and set, skips the wait. The signature is checked on the server (so a trustee can see it) and again by each trustee app. A server cannot forge it.

## What a trustee is shown and must confirm

Plain words, at 18 px or larger, one decision per screen:

> **Wanjiru asked for your help to get back in.**
> She lost her phone and her recovery page. Before you do anything, call her on a number you already have, or sit with her. Do not use a number from a message.
> Ask her to read you six words from her new phone. Type them here.
> [words field]

After a match: "These are the words. You are helping Wanjiru get in. Tawi will send her a locked piece that opens nothing alone." After the wait: "Now give Wanjiru your check code so she knows it is you." If the words do not match: "These words are not on Wanjiru's request. Do not continue. Someone may be trying to trick you." and **Not me, stop this**. The trustee never sees family content.

## Rotation

| When | What changes |
|---|---|
| After a recovery completes (new phone) | The old set is deleted (shares and wrap). The app makes a **new secret, a new set id and generation + 1** with the same people, from the identities kept in the account's own record, if this phone has them; otherwise the person confirms them again. |
| A trustee is removed or leaves | A new set for the rest (if at least 3 remain) and the old set deleted. If fewer than 3 would remain, trusted-person recovery is switched off until more are added. |
| A trustee is added, or the number needed changes | A new set. |
| Always | `generation` rises; a trustee refuses an older set and a different set of the same generation. The server refuses a set not higher than the last. |

A removed trustee's old share opens nothing: the wrap it unlocked is gone, and the new secret is unrelated to the old. **Not done:** replacing the master and identity keys (`rotateMasterKey`, crypto-design §9.1). The app has no key-replacement flow today, and replacing an identity breaks every shared family until it is re-invited (brief 32 still refuses `identity changed`). A removed trustee plus one other old trustee **with a copy of the old wrap** (a restored database) could still open the account. See the open questions.

## What an attacker needs

| Attack | Needs |
|---|---|
| Take over by recovery | **`t` trustees** who agree on a request, **and** the wait passes (24 hours, unless the owner's phone says yes), **and** no owner device and no two trustees cancel it. The attacker also needs both check codes to agree with each other. |
| Take over without the app | `t` colluding trustees and the server's wrap, outside the app. The wait does not stop this. It is why two of three means choosing people who are not allies against the owner. |
| Server compromise | Nothing. Sealed shares cannot be opened; the wrap is useless without the secret. Can only deny service, or invent a request, which needs trustees to type the words and give two matching check codes. |
| One lying trustee | Nothing. One share, one check, no wait skipped. |
| Two lying trustees plus the server | The account, if the person on the new phone accepts both check codes. Hence the plain warning on screen to phone the second trustee yourself. |
| A request someone invents for a stranger's account | A stranger can open at most 3 requests a day per account. The owner is told each time and can stop it. |

## Limits

- **A trustee loses their account** (no passkey, password or page): their share is gone. Two of three still works with the other two. Three of five tolerates two. The owner sees "waiting" next to people who stopped accepting and is nudged to replace them. A trustee who recovers their own account keeps the share, because their keys come back with it.
- **A trustee changes phone**: nothing changes; the share is sealed to the account's keys, which every phone of that account holds.
- **A trustee's account is recovered by the same method**: it works, and counts as a new generation of their keys only after the key-replacement flow exists.
- **Too few trustees accept**: recovery cannot start until `t` accepted. The screen says so.
- **The owner changes phone but not the account**: nothing to do.
- **Shared families**: a person who recovers also gets back every family on the server, shared ones included.

## Wording for elders

Plain words, no "key", "share", "node" or "kit". "People I trust", "help me get back in", "a locked piece of a key that opens nothing alone", "wait", "check code". One question a screen. Spoken steps use a phone call, not a message. The recovery page (printed) now says: "If you lose this page and your phone, the people you trust can help you get back in. They cannot read your family and no one of them can do it alone."

## Telemetry

Two events, no ids and no content. The server sends `recovery_step` with `step` (`helpers-set`, `helper-accepted`, `helper-removed`, `requested`, `approved`, `cancelled`, `completed`) and, for `helpers-set`, the shape as a word (`two-of-three`). The phone sends `way_set_up` with `kind` (`recovery-page`, `locked-copy`, `people-i-trust`), once per phone. Both go through `@tawi/telemetry` with allow-listed attributes.

## What the app shows (docs/product/recovery-and-backup-screens.md)

The API and crypto support 3 to 5 people and thresholds up to 3 of 5. The app offers only **three people, any two**, and a **24-hour wait**: no settings. Me > Ways back in shows three rows (recovery page, saved everywhere, people I trust) and one next-step button. The owner's phones poll for requests (every 60 s, every 20 s while one is open) and show "Stop this" and "Yes it was me"; email is best effort. Taking a person out deletes the whole set at once; trusted-people recovery stays off until a third person is chosen. Choosing a person always goes through a link and a spoken code, then both sides type each other's safety numbers (a family member is not chosen from the member list). The new phone keeps its request key in the browser's local storage while it waits, so that a reload does not lose a 24-hour request; the key opens nothing without two answers and two matching check codes. After a recovery the old set is deleted with the request as proof and the person chooses again. For tests, `localStorage['tawi-test-recovery-delay']` (seconds) shortens the delay the owner signs into new shares; trustees still obey what the owner signed.

## Server data and the free plan

Per owner: 1 set row, up to 5 share rows, up to 5 helper-invite rows. Per request: 1 request row, up to 5 responses, up to 2 cancellations, deleted 30 days after creation. A busy request is about 10 rows; a household of five accounts with one request a month is about 60 rows a month. No polling on a timer: the app reads requests when it opens, when the person opens the inbox or the waiting screen, and every 20 seconds while a waiting screen is open.

## What changed in `@tawi/crypto`, and why

Layouts of `0c` recovery share, `0d`, `0e` are unchanged. Format version stays 1: no data ever existed in these formats (trusted-relative recovery was never routed), so these are revisions of version 1 as in FORMATS.md's rule for the pre-release period.

1. **Policy constants** (`social-recovery.ts`): `MIN_THRESHOLD` 3 → 2 (owner decision); new `MIN_TRUSTEES` 3, `MAX_TRUSTEES` 5 and `allowedSetShape(t, n)`; `DEFAULT_RECOVERY_DELAY_SECONDS` 72 h → 24 h. Readers apply the same policy, so the share and request checks enforce it. Why: the owner's decision. The wrong-threshold tests that said "2 is refused" now say "1 is refused".
2. **Two signed approvals**, with a new layout `12 01 | accountId | signerAccountId | setId[16] | requestPk[32]` and two purposes (`recovery-approval`, `recovery-owner-approval`), both reserved. Why: a trustee's approval and the owner's "this is me" must be attributable to one request and one set, and a signature for one purpose or request must not verify for another. A reader of the layout is `readRecoveryApproval`; the server needs only `recoveryApprovalMessage`, exported from `@tawi/crypto/wire`.
3. **`resealShareForRequest`** takes an optional owner approval and, when it verifies against the owner key inside the share, skips the wait. New `approveRecoveryRequest` seals and signs in one step.
4. **Helper link** (`helper-invite.ts`): reuses the invite link, spoken code and binding MAC unchanged and adds only a small sealed note (`13 01`, the owner's account and name) so that the helper's phone can say who is asking.
5. **Confirmed identities kept on the phone** (`exportConfirmedIdentity`, `importConfirmedIdentity`): needed because choosing trustees takes days (the link is opened later) and rotation after a removal needs the others again. They accept only `qr` and `safety-code` identities, and import refuses any other source.
6. **Vectors**: `vectors.json` is extended with a 2-of-3 set, an approval and a helper note; no existing vector changes. A snapshot of formats and constants is updated.

## Review checklist (independent crypto review, before public launch)

Whoever reviews should confirm each item or write it up as a finding.

1. **Threshold below 3.** Is 2-of-3 acceptable given that two colluding trustees plus the wrap defeat the wait (the wait only binds clients that use the app)? Compare with the review 1 and 2 reasoning for 3.
2. **Owner approval shortcut.** Can any party other than a current identity key of the owner cause trustee apps to skip the wait? Check the message layout, the purposes and replay across requests and sets. Check that an owner's phone that is stolen and unlocked is the accepted limit.
3. **Check-code logic.** Two checks from two trustees must name the same identity. Confirm the app cannot be made to accept two checks from one person, and that the screen text tells the person to phone a second trustee.
4. **Trustee-side words.** Confirm `resealShareForRequest` cannot be reached without the typed words, and that no UI path prefills or reveals the expected words.
5. **Server wiring.** Review the gate: threshold distinct accepted trustees, delay, cancellation, status transitions, the 3-requests-a-day limit, response shape for unknown accounts, `collect` proof, and that no route releases `resealed_share` early. Check the two-trustee cancellation rule and that an owner cancel cannot be undone.
6. **Rotation.** After recovery and after removal, is the old wrap really deleted? Is leaving the master and identity keys unchanged (open question 1) acceptable for launch? Walk the "removed trustee plus a second old trustee plus a database copy" case.
7. **Helper link.** Re-check the invite binding reuse: MAC domain, the spoken code (offline guessing by a server that also holds the link), and the safety-code step that follows.
8. **Identity kept on the phone.** Is exporting and importing confirmed identities sound, given they are stored sealed by the phone's local key?
9. **Sealed boxes.** A sealed box does not say who made it. Confirm every sealed box in the flow is covered by an owner signature, a trustee signature or a check.
10. **Test vectors.** Reproduce `vectors.json` independently from `FORMATS.md` for the new layouts.
11. **Metadata.** The server learns who the trustees are and when requests happen. Confirm the notices never carry key material and that the telemetry events carry no ids.
12. **Denial.** A stranger can open three requests a day for a victim and make their devices ring. Is that acceptable? Is the per-IP limit enough?

## Open questions for the owner

1. **Replace the master and identity keys after a recovery or removal?** The review rule (brief 31, F5) says yes. The app has no such flow and a new identity breaks shared families until re-invited. This release rotates only the trusted-person secret and set. Decide before launch whether to build key replacement first.
2. **Email notices.** No mail provider is wired. Until one is, the owner hears on their other phones only; an owner with one phone and an email that is not delivered cannot stop an attack. Do you want recovery requests blocked for accounts without a second phone or a delivered email?
3. **Is 2 of 3 right as the default for elders?** It is easier to recover but easier to attack.
4. **Waiting time choices:** 12 hours, 24 hours (default), 3 days. Add or drop any?
