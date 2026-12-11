# Threat model

Status: proposal from the architecture worker. Assumes the designs in `crypto-design.md` and `data-schema.md`.

## Pilot scope (brief 32, after crypto review #3)

(2026-12: trusted-relative recovery is now built, 2 of 3 with a 24 h wait, and needs independent review; see trusted-recovery.md. The paragraph below describes the pilot cut that preceded it.) The pilot ships two owners per tree, editors and viewers, owner-only join invites with approval, the printed kit, passkey or password, add-a-phone by QR and encrypted backups. Trusted-relative recovery, editor invites, view links and in-place identity change are **not reachable**: the API does not route or accept them, and readers and server refuse `identity changed`. Where the sections below mention them, they describe the later product.

**Protected in the pilot**
- Content from the server and anyone who breaches it; no forged edits, members or keys without an owner's signature.
- A removed member cannot get new content from an honest server, cannot get their new writing accepted by devices that have seen the rotation, cannot rewrite closed epochs and cannot delay their removal.
- A member cannot silence another by certifying their device.
- One wrong or scammed membership entry does not lock a member out for good; they are told who recorded it.
- The server stores no log entry that would make a tree unreadable.
- A stolen session alone cannot replace an account's keys.
- Nothing is pruned or deleted, so a rotation that leaves work out loses no ciphertext, and devices that had it say so.

**Not protected in the pilot**
- A **device kept from seeing a rotation** still accepts the removed editor's new envelopes, because its log says they are an editor. It finds out when the rotation arrives (`conflicts`).
- A **malicious server** can leave a member's stream out of a rotation. New devices then refuse that work and warn; only devices that already had it keep it.
- **Replacing keys after a theft is not automatic.** Each tree keeps the old keys until another owner removes and re-invites the member; whoever copied them keeps access to that tree until then. A tree with one owner cannot replace that owner's keys at all: two owners are required, not just advised.
- **A person who loses every way in** (the passkey, the password and the recovery page) cannot open the account or the families kept on the server, and nobody else can, including the Tawi team. A shared family survives with its other owner, who invites them again. A private family is lost. Losing only the phone loses nothing: every family is on the server as ciphertext.
- An owner who is talked into admitting a stranger, or an invite sent to the wrong person.
- Everything in §5.

## Summary

- **We protect** the content of every tree (names, dates, places, relationships, notes, photos) from the server operator, Cloudflare, anyone who breaches them, and people not invited.
- **We do not protect** against the server learning who shares trees with whom, against relatives copying what they were shown, against a compromised or coerced phone, or against a server that ships malicious JavaScript to a targeted user. Each is explained below, with the mitigation we do have.

## 1. Assets

| Asset | Sensitivity |
|---|---|
| Tree content | High. Reveals paternity, adoptions, polygamous unions, deaths, health hints, locations of living people. |
| Photos and documents | High. Faces, IDs, certificates. |
| Cross-tree same-person links and relationship results | High. "These two are half-siblings" can break families. |
| Membership and trustee graph | Medium–high. Implies kinship and trust. |
| Account keys and recovery material | Critical. Unlock everything above. |
| Availability of the tree | High for families; losing an elder's recorded knowledge is permanent. |

## 2. Actors and trust boundaries

| Actor | Trusted for | Not trusted for |
|---|---|---|
| User's own unlocked device | Everything | — |
| Server (Workers, DO, D1, R2) and Cloudflare | Availability, ordering, access control as a first line | Confidentiality, integrity of content, honest key delivery, honest JavaScript |
| Tree owners | Membership decisions | Neutral treatment of every relative |
| Editors | Editing the tree | Not vandalising |
| Viewers | Reading | Not copying or forwarding |
| Trustees (social recovery) | Returning a share after checking the requester | Never colluding |
| Network | Nothing | Everything (TLS assumed but not relied on for content) |

## 3. STRIDE by component

| Component | S (spoofing) | T (tampering) | R (repudiation) | I (information disclosure) | D (denial of service) | E (elevation of privilege) |
|---|---|---|---|---|---|---|
| Login | Password guessing → rate limits, Argon2id; passkeys resist phishing | — | Login events kept 30 days | Account existence → fake salts for unknown logins | Credential stuffing → Turnstile on repeated failures | — |
| Key delivery | Server swaps a public key → no directory (only the verified log, an invite binding or a QR scan, enforced in code); 30-digit safety codes | Server substitutes a tree key → commitment in the signed log, older keys included | — | — | — | Server adds itself as member → membership log needs an owner's signature; server invents a whole tree → the log is believed only with an anchor (own key, known head, pinned inviter) |
| Sync (DO) | Forged update → device signature + log check on every client; certifying another's device → refused by the server, and clients pick the signer by the encrypted author | Server alters ciphertext → AEAD fails; server reorders → consecutive counters hold later ones back; a rotation that leaves a stream out → refused by an honest server, reported to devices that held it | Signed envelopes attribute every batch to a device; client ids belong to one device | Sizes and timing → padding; no content | Server drops or withholds updates → partial detection via counters, log head and state vector in each signed body; a member pushing to delay their removal → held | Viewer, demoted or removed member writes → DO rejects; clients that have seen the change reject (role per epoch, cutoffs) |
| Snapshots | — | Malicious editor uploads a lossy or misattributed snapshot → state-vector check; owners' snapshots preferred; nothing in a snapshot can make a reader refuse another member's envelopes; history from a snapshot labelled unverified; nothing is pruned in the pilot, so the updates behind every snapshot remain | Signed by the editor's device | — | — | — |
| Inbox / suggestions | Forged proposer → signatures | Editor alters a suggestion → immutable, signed; edits make a new one | Review records signed | Same-person linkage across trees → §8 of crypto design | Spam from a viewer → per-member rate limit; owner can demote | — |
| Blobs (R2) | — | Truncation/reordering → secretstream `TAG_FINAL` and AEAD | — | Photo count and rough size per tree → Padmé padding | Storage abuse → per-tree quota | Download without access → Worker checks role |
| Invites | Forwarded/phished link → join mode needs owner approval | — | Redemption recorded | View-mode link leaks via history/screenshots → 24 h expiry, warning | Invite flooding → owner and editor creation only, rate limit | Role escalation → an owner admits, comparing the safety code when an editor invited; role and details access ≤ the inviter's |
| Recovery | Fake request → the trustee types the six words they hear; delay on the trustee's clock; all devices notified. Forged recovery by the server → owner-signed shares and **two** agreeing identity checks from helpers outside the server (one lying helper or one spoofed message is not enough) | Altered shares → owner signature; old set replayed to a trustee → numbered sets | — | Trustee graph visible to server (accepted) | One faulty trustee cannot block recovery while 3 good shares remain: cancelling takes two trustees or one of the user's own devices. A stranger can use up the daily request limit | Colluding trustees → threshold ≥ 3 and the delay; user can remove trustees (new secret, master key **and identity keys**) |
| Web app delivery | Malicious JS from server/CDN | Same | — | Keys exfiltrated | — | Full compromise of that user | 

## 4. Scenarios

### 4.1 Malicious or breached server
- **Cannot:** read content; forge updates; add members silently; swap keys during an invite (binding MAC; or the invite record, the newcomer's signature and the typed safety code when another owner approves) or after a QR check; hand a newcomer a tree of its own making (pinned inviter); reorder or alter the membership log.
- **Cannot, when an owner other than the inviter approves a join** (crypto-design §7): get someone in whom no owner invited, raise the role, file the newcomer's keys under another account, or bring back an invite that was used or cancelled. The owner's phone believes only an invite record signed by someone who is an owner now, and a signature that needs the invite's link. A server that **also has the link** (from a chat it can read, say) can sign for keys of its own, so the owner must still type the code the newcomer reads out. It **can** hold back the cancelling of an invite, or the removal of the owner who made it, from one phone; the invite then works there until it expires, 7 days at most.
- **Can** list people who are not there: the owner's phone shows "Someone wants to join" with no name and no way to let them in.
- **Can**, undetected by that one client: show a member nothing new at all (freeze their view of the tree and the log).
- **Can, with a removed co-owner's keys:** fork a tree's log from before their removal. It fools anyone who has not seen the removal, including a newcomer holding that co-owner's invite (the co-owner's pending invites are revoked, but the server is the one that revokes them).
- **Can:** hand back an older sealed account vault, because it stores the record. A phone that has seen a higher vault version refuses the older one; a brand-new phone cannot tell. The older vault only holds older heads, and any log it accepts is still one signed by the tree's owners. It cannot forge a vault: it is sealed with `K_vault` and bound to the account and version. A log that forks the head the vault holds is refused (crypto-design §6.1.1).
- **Can:** delete or withhold a private family's ciphertext (denial of service). It cannot read it. The manual backup file stays as an extra copy for this case.
- **Can see**, for every family from the day it is made: that it exists, its padded size and growth, when it changes, and who the one member is. This is what it already sees for a shared family.
- **Can:** see the membership graph, trustee graph, activity timing and padded sizes; deny service; withhold recent updates (partly detectable); run an offline guessing attack against password accounts using `auth_verifier` or `wrapped_umk` (each guess costs one Argon2id at 64 MiB; passkey-only accounts have neither). **A weak password undoes the encryption**: new passwords must pass a strength rule, a passphrase is offered, and passkey-only stays the default. The same applies to a password-protected backup, which sits in a third party's cloud.
- **Cannot** sign in with a leaked database alone: it holds `SHA-256(authKey)`, never `authKey`.
- **Can, and this is the hardest gap:** serve modified JavaScript to one user and steal their keys. Mitigations in `crypto-design.md` §12 reduce but do not remove this. Every browser-based E2EE product shares it.

- **Cannot alone** hand a recovering user an account of its own making: the app returns keys only if they match the identity that **two** helpers passed on outside the server (crypto-design §5). It also cannot swap a trustee's copy of a request key without the typed words failing. **Can**, if both check codes reach the person over channels it or a helper controls (two lying helpers, or two spoofed messages): the claim is only as good as the two conversations. The app tells a person whose old trees do not appear to stop.

### 4.2 Compromised account (password phished or guessed)
- With the password alone the attacker can unwrap the UMK and read everything the user can read. Mitigations: passkeys as the default (phishing-resistant); new-device sign-ins notify all existing devices with "This wasn't me", which revokes the device and rotates owned trees.
- Recommend passkey-only accounts for elders; the password becomes optional.

### 4.3 Revoked relative keeps an old copy
- They keep everything they synced before removal and the old keys. We cannot prevent this; no system can.
- A device that has seen the rotation accepts nothing more from them, even backdated with the server's help, and they cannot rewrite what they wrote: for a closed epoch clients accept only the chain of envelopes that ends at the hash the rotation recorded. A client shown a different version while the author was still a member notices at the rotation and rebuilds. **A device the server keeps from seeing the rotation still accepts their new edits** until the rotation reaches it (review 3, L6).
- They lose server access at once, and all future changes are under a new key. Deep rotation re-encrypts photos if the server's ciphertext might also reach them.
- UX states this plainly at removal: "Kamau will keep what he has already seen."

### 4.4 Abusive family member
| Abuse | Mitigation | Not covered |
|---|---|---|
| Editor vandalises (deletes people, swaps parents) | Undo; every change signed and shown in history ("changed by Juma, 3 May"); snapshot rollback for 30 days; owner demotes or removes | Damage seen by others before rollback |
| Adds false or shaming facts (paternity claims) | Owners review; viewers suggest rather than edit; per-person "dispute" note | A different tree can say anything about anyone; there is no global identity to protect |
| Uses the tree to find a living person (stalking, a runaway spouse) | **Enforced by encryption** (brief 29): living people's exact dates, places, contacts and private notes, and hidden people, are in a second document under a details key that only members with that permission receive; a modified app cannot read them. Prints show living people by name only | Anyone given the details key (owners always are) can read and copy; what someone synced before a person was hidden stays with them; names and relationships of living people are visible to every member |
| Takes over a tree | At least two owners recommended; only owners change membership; ownership transfer needs the current owner | Two colluding owners |
| Social-recovery takeover by relatives | Threshold of at least 3, typed words, the owner's delay (24 h by default) with notice to the real user's devices and email | t colluding trustees: they can combine their shares outside the app if they also get the server's ciphertext |

### 4.5 Metadata leaks
| Leak | Exposure | Mitigation |
|---|---|---|
| Membership graph | Server knows accounts A and B share tree T: a kinship hint | None practical without anonymous credentials or PIR; disclosed in the privacy notice |
| Tree size and growth | Padded update counts and sizes. Every family is now on the server, so the server also knows how many families exist and how big each is | Bucket padding; snapshots hide the number of edits |
| Activity timing | When a tree is edited, by which device | Not hidden |
| Same-person links | That two trees share a person | Hidden: proposals are ordinary inbox items with random delays (crypto §8); residual timing hint accepted |
| Trustee graph | Who trusts whom for recovery | Disclosed; optional feature |
| Form links | That a keeper asked someone about a family, and when answers came | Contents sealed; disclosed in the privacy screen (§4.11) |
| IP and user agent | Rough location | Cloudflare log retention set to the minimum; no analytics with identifiers |
| Login identifier | Email/phone at login time | Stored only as an HMAC; passkey-only accounts need none |

### 4.6 Lost or stolen device
- Locked device: data at rest is encrypted; the attacker needs the passkey (biometric) or password.
- Whatever the case, access is only revoked by **new identity keys**, tree by tree as each owner records them. Until then, whoever copied the old keys keeps what those keys give in that tree. Revoking the device alone, or rotating the master key alone, stops no one who copied them.
- Unlocked device: the attacker has what the user has, including the master and identity keys. Auto-lock after 5 minutes in the background (the crypto Worker is terminated) limits the window. From another device or via recovery: revoke it, which kills sessions, **rotates the master and identity keys** (crypto-design §9.1) and rotates owned trees.
- Backups made with an old recovery kit stay readable with that kit after it is replaced. The app says so when a kit is replaced. Whoever controls the cloud account can serve an older backup file, so restore shows the backup's date first and never silently overwrites newer data or restores revoked access.

### 4.7 Phishing invite links
- A fake site sends a lookalike invite to harvest passwords. Mitigations: passkeys are bound to our domain and do not work on a lookalike; the join screen shows the inviter's name and safety code; teach "we never ask for your password in a message".
- A genuine join link forwarded to a stranger: the inviter calls the relative, whose code does not match or who is not waiting, and declines. An owner who did not make the link sees whose invite was used, and that it was used, not by whom: they call that relative on a number they already know and type the code the relative reads out, which a stranger's keys do not give.
- A view-mode link forwarded: the stranger can read until expiry. This is why view mode is opt-in and short-lived.

### 4.8 Coercion
- A partner, parent or official forces a user to unlock the app or hand over the recovery kit. **Not protected.** No duress mode or hidden trees in v1 (they are hard to make convincing and can endanger users who are caught using them).
- Mitigations: a trusted relative's device can revoke the coerced device later; owners can hide sensitive persons; users can leave a tree, which removes server access.
- Legal demands to the operator: we can hand over only ciphertext and the metadata in `data-schema.md` §3.3.

### 4.9 Others worth naming
- **Children and minors.** Trees will contain children. Living-person defaults apply; no face recognition; photos never leave the device unencrypted.
- **Couples checking relation.** The relationship result can surprise or hurt. The finder runs only on the asking user's device and shows unconfirmed links separately; it never notifies the other person.
- **Supply chain.** A compromised npm package can steal keys. Pin dependencies, keep the crypto Worker's dependency list tiny (libsodium, Shamir, CBOR), review updates.

### 4.10 Talked into adding the attacker's device
- Someone shows or sends an "add a new phone" code and says "scan this to join the family". No server compromise is needed, and the victim's own phone would hand over the master key.
- Mitigations (crypto-design §3.4, workflows §11): the code works only on its own screen, from the live camera, for two minutes; a plain warning; a fresh passkey or password; notice to every device and the email with a one-tap removal that rotates the master and identity keys.
- **Not covered:** a victim who is on the right screen, ignores the warning and unlocks. Whatever the attacker copied before removal stays copied.

### 4.11 Form links ("Ask for their side")

A keeper sends a link about one person; a relative with no account answers it in a browser, which seals the answer to a key in the link (crypto-design §7.1).

**The server learns:**
- that a link exists, which family it belongs to, which account made it, when, and when it expires;
- `SHA-256` of the link's token, and the token itself when an answer is posted;
- how many answers and photos arrive, when, and their padded sizes; when the keeper's phone collects and deletes them;
- the IP address of the relative's requests, as for any request. It is used for rate limiting and not stored or logged.

**The server never learns:** which person the link is about, the first name in the link, the link's keys, the relative's name, or anything else in an answer. It never writes to the tree.

**Kept for:** an answer is deleted once the keeper's phone has its suggestion in the family inbox (with photos, once it is decided on), and otherwise 30 days after it was sent, even if its link has expired. Cancelling a link deletes it and its answers at once, as does removing its maker from the family or making them a viewer.

| Threat | Mitigation | Not covered |
|---|---|---|
| The link is forwarded, or read from the chat it was sent in (it is a bearer secret) | Expires after 14 days; the keeper can cancel it; a holder sees only the first name in it and cannot read answers or the tree | Whoever has it can send answers under any name. At most 5 wait at once, and each one collected frees a place |
| False or hostile answer | Only a suggestion: it can only add people, marriages and parent links; an owner or editor accepts some, all or none; Undo | A believable lie that the reviewer accepts |
| Junk that is not a valid answer | The keeper's phone ignores it | It takes up a place on that link until it is 30 days old or the link is cancelled |
| Photos used to fill storage | 150 KiB each, 15 per link and 60 per account at once; deleted with the answer or link, or after two hours if no answer claims them | A link holder can use up that link's 15 places |
| Hostile picture file | The keeper's phone checks its size and kind before decoding it, and redraws it | A flaw in the browser's own decoder; an unpleasant picture the keeper has to see to refuse |
| Guessing or flooding tokens | 256-bit token; 10 tries a minute per address and per token; unknown, cancelled and expired links look the same; size limit | A link holder can still fill the link |
| Viewers reading unreviewed claims about living people | Suggestions go to the `details-inbox` only; the app gives viewers no details key | — |
| Server drops, delays or repeats an answer | It cannot read one, or seal a new one without the link's public key | The keeper is not told that an answer was dropped |
| Server serves malicious JavaScript to the relative | Same as §4.1 | It could read what that relative types |

**Account email (brief 28, WP-08).** The server may keep an email address for security notices. It is the one readable personal detail in D1: a database leak shows which addresses have accounts. No mail is sent in the pilot, so nobody is told when a phone is added.

## 5. What we explicitly do not protect

1. The membership, group and trustee graphs from the server.
2. Activity timing and approximate sizes.
3. Anything a relative has already seen, after their access is removed.
4. A user whose device is compromised, unlocked by someone else, or coerced.
5. A user targeted with malicious JavaScript by a compromised server or build pipeline.
6. Truthfulness of tree content: a tree records claims, not facts.
7. Availability if every owner loses every key and recovery method.
8. Detecting a server that shows one member nothing new at all.

## Decisions needed

1. **Passkey-only accounts for elders by default.** Recommendation: yes; password optional.
2. **No duress mode in v1.** Recommendation: agree, revisit with domestic-abuse advisors.
3. **Hide living people's addresses and recent places from viewers by default.** Recommendation: yes.
4. **Publish the membership-graph limitation in the privacy notice in plain words.** Recommendation: yes.
