# Trusted-relative recovery

A person who lost the phone, the passkey, the password and the recovery page can still get their account back if enough of the people they chose agree. Nobody else can: not one relative, not the Tawi team, not someone who copies the server.

**Status: built, hidden in the app** by the `TAWI_TRUSTED_RECOVERY` build flag until an independent crypto review and the owner's answers below. The API routes are live. Code: `packages/crypto/src/{social-recovery,recovery-approval,helper-invite}.ts`, `apps/api/src/handlers/trusted.ts`, `apps/app/src/account/trusted.ts`. Byte layouts: `packages/crypto/FORMATS.md`.

## Decisions (brief 43)

| Question | Decision |
|---|---|
| How many | The app offers **three people, any two**, and a **24-hour wait**, with no settings. The crypto and API also accept 2 of 4, 3 of 4, 2 of 5 and 3 of 5: never fewer than 2 needed, never fewer than 3 people. |
| Who can be a trustee | Anyone with a Tawi account except the owner. The keeper always sends a link and reads out a spoken code, then both sides type each other's safety numbers. There is no "they match" button and no list from the server. |
| What a trustee holds | One Shamir share of a random secret, signed by the owner and sealed to the trustee's key. One share reveals nothing. A trustee cannot read the family. |
| When a trustee counts | Once their phone has checked the owner's signature and accepted. The owner sees who accepted. |
| Skipping the wait | Only if a phone of the owner signs "this request is me" (`recovery-owner-approval`). The server and each trustee's app check the signature. |
| Who is told | The owner's other phones show the request with **Stop this** and **Yes, it was me**; they poll every 60 s, or 20 s while one is open. Trustees see it in their inbox. Email does not reach users yet. |
| Who can stop it | Any phone of the owner, alone. Trustees only two together, so that one coerced or mistaken trustee cannot block the real owner. |
| Requests per account | 3 a day. |

## Who holds what

```
secret SR (32 random bytes)   split with Shamir into n shares, any t rebuild SR
KEK_social = kdf(SR)          wraps the master key (UMK); the wrap sits on the server
share record (signed by the owner's identity): account, set id, generation, t, n, delay,
              owner keys, the trustee's fingerprint, the share
sealed to each trustee's box key before it leaves the owner's phone
```

The server holds the sealed shares and the wrap, and can open neither. It can see who the trustees are, refuse to answer, or invent a request. The keeper's phone keeps the trustees' confirmed identities, sealed with the phone's local key.

## How a trustee helps

Three things the server cannot fake:

1. **Possession.** Only the trustee's key opens the sealed share, and only a share the owner signed is useful.
2. **A signed approval** (`recovery-approval`) over both accounts, the set id and the request key. A signature for one request does not verify for another.
3. **The person on the phone.** The trustee calls the requester on a number they already have, or meets them, and **types** the six words shown on the new phone. The app never shows or prefills the expected words. Wrong words show a warning and **Not me, stop this**.

The trustee's own phone enforces the wait. After it, the app seals the share to the request key, signs the approval, and shows the trustee's **check code** to pass on outside Tawi.

The new phone collects the shares when enough trustees have answered, the wait is over and nobody cancelled. It accepts only keys that match the identity **two** trustees' check codes agree on (`combineRecoveryShares`). If the person's families do not appear, the app says stop: this is not their account. While it waits, the new phone keeps its request key in local storage so that a reload does not lose the request; the key opens nothing without two answers and two matching check codes.

## Rotation

- After a recovery, the old set is deleted (shares and wrap) and the person chooses again.
- Taking a trustee out deletes the whole set. Recovery stays off until there are three people again.
- A new set has a new secret, a new id and a higher `generation`. A trustee refuses an older set or a different set of the same generation, and the server refuses a set that is not higher than the last.

A removed trustee's old share then opens nothing, because the wrap is gone and the new secret is unrelated. **Gap:** the master and identity keys do not change. A removed trustee plus one other old trustee **with a copy of the old wrap** (a restored database) could still open the account.

## What an attacker needs

| Attack | Needs |
|---|---|
| Take over by recovery | **Two trustees** who agree on a request, **and** the wait passes, **and** neither an owner phone nor two trustees cancel. Both check codes must also agree. |
| Take over without the app | Two colluding trustees and the server's wrap. The wait does not stop this, so the owner must choose people who would not ally against them. |
| Server compromise | Nothing to gain. It can only deny service, or invent a request, which still needs trustees to type the words and give two matching check codes. |
| One lying trustee | Nothing to gain: one share, one check, no wait skipped. |
| Two lying trustees plus the server | The account, if the person on the new phone accepts both check codes. The screen therefore tells them to phone the second trustee themselves. |
| A request for a stranger's account | A stranger can open 3 a day. The owner sees each one on their other phones and can stop it. |

## Limits

- A trustee who loses their account loses their share; the other two still suffice. A trustee who recovers their own account keeps it. Changing phone changes nothing, because the share is sealed to the account's keys.
- A person who recovers gets back every family on the server, shared ones included.
- Wording: no "key", "share", "node" or "kit". Say "people I trust", "help me get back in", "a locked piece that opens nothing alone", "wait", "check code". One question a screen; spoken steps use a phone call.
- For tests, `localStorage['tawi-test-recovery-delay']` (seconds) shortens the wait the owner signs into new shares. **Every build honours it, not only test builds** (the code comment says otherwise). Trustees obey what the owner signed.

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

1. **Replace the master and identity keys after a recovery or removal?** The review rule (brief 31, F5) says yes. The app has no such flow, and a new identity breaks shared families until each re-invites the person. Today only the trusted-person secret and set change.
2. **Email notices.** Email does not reach users yet, so an owner with only one phone cannot learn of an attack or stop it. Do you want recovery requests blocked for accounts without a second phone or a delivered email?
3. **Is 2 of 3 right as the default for elders?** It is easier to recover but easier to attack.
4. **Waiting time:** the app fixes it at 24 hours. Should an owner be able to choose 12 hours or 3 days?
