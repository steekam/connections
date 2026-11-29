# Threat model

Status: proposal from the architecture worker. Assumes the designs in `crypto-design.md` and `data-schema.md`.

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
| Sync (DO) | Forged update → device signature + log check on every client | Server alters ciphertext → AEAD fails; server reorders → consecutive counters hold later ones back | Signed envelopes attribute every batch to a device; client ids belong to one device | Sizes and timing → padding; no content | Server drops or withholds updates → partial detection via counters, log head and state vector in each signed body | Viewer, demoted or removed member writes → DO rejects; clients reject anyway (role per epoch, cutoffs) |
| Snapshots | — | Malicious editor uploads a lossy or misattributed snapshot → state-vector check; owners' snapshots preferred; nothing in a snapshot can make a reader refuse another member's envelopes; history from a snapshot labelled unverified; updates pruned only behind an owner's snapshot, after 30 days; last three snapshots kept | Signed by the editor's device | — | — | — |
| Inbox / suggestions | Forged proposer → signatures | Editor alters a suggestion → immutable, signed; edits make a new one | Review records signed | Same-person linkage across trees → §8 of crypto design | Spam from a viewer → per-member rate limit; owner can demote | — |
| Blobs (R2) | — | Truncation/reordering → secretstream `TAG_FINAL` and AEAD | — | Photo count and rough size per tree → Padmé padding | Storage abuse → per-tree quota | Download without access → Worker checks role |
| Invites | Forwarded/phished link → join mode needs owner approval | — | Redemption recorded | View-mode link leaks via history/screenshots → 24 h expiry, warning | Invite flooding → owner and editor creation only, rate limit | Role escalation → an owner admits, comparing the safety code when an editor invited; role and details access ≤ the inviter's |
| Recovery | Fake request → the trustee types the six words they hear; delay on the trustee's clock; all devices notified. Forged recovery by the server → owner-signed shares and **two** agreeing identity checks from helpers outside the server (one lying helper or one spoofed message is not enough) | Altered shares → owner signature; old set replayed to a trustee → numbered sets | — | Trustee graph visible to server (accepted) | One faulty trustee cannot block recovery while 3 good shares remain: cancelling takes two trustees or one of the user's own devices. A stranger can use up the daily request limit | Colluding trustees → threshold ≥ 3 and the delay; user can remove trustees (new secret, master key **and identity keys**) |
| Web app delivery | Malicious JS from server/CDN | Same | — | Keys exfiltrated | — | Full compromise of that user | 

## 4. Scenarios

### 4.1 Malicious or breached server
- **Cannot:** read content; forge updates; add members silently; swap keys during an invite (binding MAC) or after a QR check; hand a newcomer a tree of its own making (pinned inviter); reorder or alter the membership log.
- **Can**, undetected by that one client: show a member nothing new at all (freeze their view of the tree and the log).
- **Can, with a removed co-owner's keys:** fork a tree's log from before their removal. It fools anyone who has not seen the removal, including a newcomer holding that co-owner's invite (the co-owner's pending invites are revoked, but the server is the one that revokes them).
- **Can:** give a new or recovered device old log heads, because it takes them from the vault the server holds. It then accepts an older state until it hears of a newer one.
- **Can:** see the membership graph, trustee graph, activity timing and padded sizes; deny service; withhold recent updates (partly detectable); run an offline guessing attack against password accounts using `auth_verifier` or `wrapped_umk` (each guess costs one Argon2id at 64 MiB; passkey-only accounts have neither). **A weak password undoes the encryption**: new passwords must pass a strength rule, a passphrase is offered, and passkey-only stays the default. The same applies to a password-protected backup, which sits in a third party's cloud.
- **Cannot** sign in with a leaked database alone: it holds `SHA-256(authKey)`, never `authKey`.
- **Can, and this is the hardest gap:** serve modified JavaScript to one user and steal their keys. Mitigations in `crypto-design.md` §12 reduce but do not remove this. Every browser-based E2EE product shares it.

- **Cannot alone** hand a recovering user an account of its own making: the app returns keys only if they match the identity that **two** helpers passed on outside the server (crypto-design §5). It also cannot swap a trustee's copy of a request key without the typed words failing. **Can**, if both check codes reach the person over channels it or a helper controls (two lying helpers, or two spoofed messages): the claim is only as good as the two conversations. The app tells a person whose old trees do not appear to stop.

### 4.2 Compromised account (password phished or guessed)
- With the password alone the attacker can unwrap the UMK and read everything the user can read. Mitigations: passkeys as the default (phishing-resistant); new-device sign-ins notify all existing devices with "This wasn't me", which revokes the device and rotates owned trees.
- Recommend passkey-only accounts for elders; the password becomes optional.

### 4.3 Revoked relative keeps an old copy
- They keep everything they synced before removal and the old keys. We cannot prevent this; no system can.
- They cannot write anything others accept, even backdated with the server's help, and cannot rewrite what they wrote: for a closed epoch clients accept only the chain of envelopes that ends at the hash the rotation recorded. A client shown a different version while the author was still a member notices at the rotation and rebuilds.
- They lose server access at once, and all future changes are under a new key. Deep rotation re-encrypts photos if the server's ciphertext might also reach them.
- UX states this plainly at removal: "Kamau will keep what he has already seen."

### 4.4 Abusive family member
| Abuse | Mitigation | Not covered |
|---|---|---|
| Editor vandalises (deletes people, swaps parents) | Undo; every change signed and shown in history ("changed by Juma, 3 May"); snapshot rollback for 30 days; owner demotes or removes | Damage seen by others before rollback |
| Adds false or shaming facts (paternity claims) | Owners review; viewers suggest rather than edit; per-person "dispute" note | A different tree can say anything about anyone; there is no global identity to protect |
| Uses the tree to find a living person (stalking, a runaway spouse) | **Enforced by encryption** (brief 29): living people's exact dates, places, contacts and private notes, and hidden people, are in a second document under a details key that only members with that permission receive; a modified app cannot read them. Prints show living people by name only | Anyone given the details key (owners always are) can read and copy; what someone synced before a person was hidden stays with them; names and relationships of living people are visible to every member |
| Takes over a tree | At least two owners recommended; only owners change membership; ownership transfer needs the current owner | Two colluding owners |
| Social-recovery takeover by relatives | Threshold of at least 3, typed words, the owner's delay (default 72 h) with notice to the real user's devices and email | t colluding trustees: they can combine their shares outside the app if they also get the server's ciphertext |

### 4.5 Metadata leaks
| Leak | Exposure | Mitigation |
|---|---|---|
| Membership graph | Server knows accounts A and B share tree T: a kinship hint | None practical without anonymous credentials or PIR; disclosed in the privacy notice |
| Tree size and growth | Padded update counts and sizes | Bucket padding; snapshots hide the number of edits |
| Activity timing | When a tree is edited, by which device | Not hidden |
| Same-person links | That two trees share a person | Hidden: proposals are ordinary inbox items with random delays (crypto §8); residual timing hint accepted |
| Trustee graph | Who trusts whom for recovery | Disclosed; optional feature |
| IP and user agent | Rough location | Cloudflare log retention set to the minimum; no analytics with identifiers |
| Login identifier | Email/phone at login time | Stored only as an HMAC; passkey-only accounts need none |

### 4.6 Lost or stolen device
- Locked device: data at rest is encrypted; the attacker needs the passkey (biometric) or password.
- Whatever the case, access is only revoked by **new identity keys**, tree by tree as each owner records them. Until then, whoever copied the old keys keeps what those keys give in that tree. Revoking the device alone, or rotating the master key alone, stops no one who copied them.
- Unlocked device: the attacker has what the user has, including the master and identity keys. Auto-lock after 5 minutes in the background (the crypto Worker is terminated) limits the window. From another device or via recovery: revoke it, which kills sessions, **rotates the master and identity keys** (crypto-design §9.1) and rotates owned trees.
- Backups made with an old recovery kit stay readable with that kit after it is replaced. The app says so when a kit is replaced. Whoever controls the cloud account can serve an older backup file, so restore shows the backup's date first and never silently overwrites newer data or restores revoked access.

### 4.7 Phishing invite links
- A fake site sends a lookalike invite to harvest passwords. Mitigations: passkeys are bound to our domain and do not work on a lookalike; the join screen shows the inviter's name and safety code; teach "we never ask for your password in a message".
- A genuine join link forwarded to a stranger: the owner sees an unknown name and safety code and declines.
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
