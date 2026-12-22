# Threat model

What Tawi protects, from whom, and what it does not protect. The mechanisms are in `crypto-design.md`; the fields the server stores are in `data-schema.md` §3.3.

## Summary

- **We protect** the content of every tree (names, dates, places, relationships, notes, photos) from the server operator, Cloudflare, anyone who breaches them, and people not invited.
- **We do not protect** against the server learning who shares trees with whom, relatives copying what they were shown, a compromised or coerced phone, or a server that sends malicious JavaScript to a targeted user.

**What holds**
- Nobody can forge edits, members or keys without an owner's signature.
- A removed member cannot get new content from an honest server, cannot get new writing accepted by devices that have seen the rotation, cannot rewrite closed epochs and cannot delay their removal.
- A member cannot silence another by certifying their device.
- One wrong or scammed membership entry does not lock a member out for good; the app warns. **Open:** it does not name who recorded the entry or mark that writing as not the reader's.
- The server stores no log entry that would make a tree unreadable.
- A stolen session alone cannot replace an account's keys.
- Nothing in a tree's log or envelopes is pruned or deleted, so a rotation that leaves work out loses no ciphertext, and devices that had it say so.

**What does not hold**
- A **device kept from seeing a rotation** still accepts the removed editor's new envelopes, because its log says they are an editor. It finds out when the rotation arrives (`conflicts`).
- A **malicious server** can leave a member's stream out of a rotation. New devices then refuse that work and warn; only devices that already had it keep it.
- **Replacing keys after a theft is not automatic.** Each tree keeps the old keys until another owner removes and re-invites the member; whoever copied them keeps access to that tree until then. A tree with one owner cannot replace that owner's keys at all. Two owners are therefore required for a shared tree. The app has no key-replacement flow yet.
- **A person who loses every way in** (passkey, password and recovery page) cannot open the account, and nobody else can, the Tawi team included. A shared family survives with its other owner, who invites them again. A private family is lost. Losing only the phone loses nothing: every family is on the server as ciphertext.
- An owner who is talked into admitting a stranger, or an invite sent to the wrong person.
- Everything in §5.

**Defences that are designed but not built**, so do not count on them:

| Missing | Effect today |
|---|---|
| Auto-lock, and keys kept in a Web Worker | An unlocked phone stays unlocked; keys are in the page's own memory |
| Notice of a new phone ("This wasn't me") | Nobody is told when a phone is added. The Worker only logs that a notice was due |
| Email to users | Production's `send_email` binding delivers only to the support address, so recovery notices do not reach users |
| Notice that a member's keys changed | See crypto-design §6.1 |
| Random delay between the two sides of a same-person proposal | The server can link two trees by timing (§4.5) |
| Turnstile on repeated failures; a rate limit on inbox posts | Guess limits per login and per address only |
| Leaving a tree | Only an owner can remove a member |

Editor invites, view links and in-place identity change are not reachable: the API refuses them. Trusted-relative recovery is built and its API routes are live, but the app hides it until an independent review (`trusted-recovery.md`).

## 1. Assets

| Asset | Sensitivity |
|---|---|
| Account keys and recovery material | Critical. They unlock everything below. |
| Tree content | High. Reveals paternity, adoptions, polygamous unions, deaths, health hints, where living people are. |
| Photos and documents | High. Faces, IDs, certificates. |
| Same-person links and relationship results | High. "These two are half-siblings" can break families. |
| Membership and trustee graph | Medium to high. Implies kinship and trust. |
| Availability of the tree | High. An elder's recorded knowledge cannot be replaced. |

## 2. Actors and trust boundaries

| Actor | Trusted for | Not trusted for |
|---|---|---|
| The user's own unlocked device | Everything | — |
| Server and Cloudflare | Availability, ordering, access control as a first line | Confidentiality, integrity of content, honest key delivery, honest JavaScript |
| Owners | Membership decisions | Neutral treatment of every relative |
| Editors | Editing the tree | Not vandalising |
| Viewers | Reading | Not copying or forwarding |
| Trustees (recovery) | Returning a share after checking the requester | Never colluding |
| Network | Nothing | Everything (we assume TLS but do not rely on it for content) |

## 3. Threats by component

| Component | Threat → defence |
|---|---|
| Login | Password guessing → rate limits, growing waits, Argon2id; passkeys resist phishing. Finding out who has an account → fake salts for unknown logins |
| Key delivery | Server swaps a public key → no directory: only the verified log, an invite binding or a QR scan, enforced in code, plus 30-digit safety codes. Server substitutes a tree key → commitment in the signed log, older keys included. Server adds itself as a member → needs an owner's signature. Server invents a whole tree → the log is believed only with an anchor (own key, known head, pinned inviter) |
| Sync | Forged update → device signature and log check on every client. Certifying another's device → refused by the server, and clients pick the signer by the encrypted author. Altered ciphertext → AEAD fails. Reordering → consecutive counters. A rotation that leaves a stream out → refused by an honest server, reported by devices that held it. Withheld updates → **partly** detected by counters and log head in each signed body. A demoted or removed member writes → refused by the server, and by clients that have seen the change |
| Attribution | Signed envelopes tie every batch to a device; client ids belong to one device |
| Snapshots (only a cache) | A lossy or misattributed snapshot → owners' snapshots preferred, history from one labelled unverified. Nothing in a snapshot can make a reader refuse another member's envelopes |
| Inbox | Forged proposer → signatures. An editor alters a suggestion → it is immutable; edits make a new one. Spam from a viewer → an owner can demote or remove them |
| Photos | Truncation or reordering → secretstream `TAG_FINAL` and AEAD. Swapped file → hash in the tree. Rough count and size visible → padding. Storage abuse → 150 KiB per file, 100 MB per family, 500 uploads a day per account |
| Invites | Forwarded link → an owner approves. Flooding → only owners create them, rate limit. Role escalation → role and details access never above the inviter's |
| Recovery | Fake request → the trustee types the six words they hear, and the delay runs on the trustee's clock. Forged recovery → owner-signed shares and **two** agreeing identity checks from helpers outside the server. Old set replayed → numbered sets. One trustee blocks it → cancelling takes two trustees, or one of the owner's devices. A stranger can use up the daily request limit |
| Web app delivery | Malicious JavaScript → full compromise of that user (§4.1) |

## 4. Scenarios

### 4.1 Malicious or breached server
- **Cannot:** read content; forge updates; add members silently; swap keys during an invite or after a QR check; hand a newcomer a tree of its own making (pinned inviter); reorder or alter the membership log.
- **Cannot, when an owner other than the inviter approves a join** (crypto-design §7): get someone in whom no owner invited, raise the role, file the newcomer's keys under another account, or bring back an invite that was used or cancelled. A server that **also has the link** (from a chat it can read, say) can sign for keys of its own, so the owner must type the code the newcomer reads out. It **can** hide from one phone that an invite was cancelled, or that the owner who made it was removed; the invite then works there until it expires, 7 days at most.
- **Can** list people who are not there: the owner's phone shows "Someone wants to join" with no name and no way to let them in.
- **Can, undetected by that client:** show a member nothing new at all.
- **Can, with a removed co-owner's keys:** fork a tree's log from before their removal. That fools anyone who has not seen the removal, including a newcomer holding that co-owner's invite (the server is the one that revokes a removed co-owner's invites).
- **Can:** hand back an older sealed account vault. A phone that has seen a higher version refuses it; a brand-new phone cannot tell. The older vault only holds older heads, and any log it accepts is still one signed by the tree's owners. It cannot forge a vault, and a log that forks the head in the vault is refused (crypto-design §6.1.1).
- **Can:** delete or withhold ciphertext. A backup file covers this case.
- **Can see,** for every family from the day it is made: that it exists, its members, its padded size and growth, and when it changes.
- **Can:** guess passwords offline. Each guess costs one Argon2id at 64 MiB; passkey-only accounts have nothing to guess against. **A weak password undoes the encryption**, so new passwords must pass a strength rule, the app offers a passphrase, and passkey-only is the default. A password-protected backup has the same weakness, and it sits in a third party's cloud.
- **Cannot** sign in with a leaked database alone: it holds a keyed hash of `authKey`, never `authKey`.
- **Can, and this is the hardest gap:** serve modified JavaScript to one user and steal their keys. crypto-design §12 reduces this but does not remove it. Every browser-based E2EE product shares it.
- **Cannot alone** hand a recovering user an account of its own making: the app returns keys only if they match the identity that **two** helpers passed on outside the server. **Can**, if both check codes reach the person over channels it or a helper controls. The app tells a person whose old trees do not appear to stop.

### 4.2 Compromised account (password phished or guessed)
With the password alone the attacker reads everything the user can read. Passkeys are the default because they cannot be phished. Existing phones are **not** told about the new sign-in; the user sees it only in their list of phones.

### 4.3 Removed relative keeps an old copy
- They keep everything they synced and the old keys. No system can prevent this. The app says so at removal: "Kamau will keep what he has already seen."
- A device that has seen the rotation accepts nothing more from them, even backdated with the server's help. For a closed epoch, clients accept only the chain that ends at the hash the rotation recorded. A client shown a different version while the author was still a member notices at the rotation and rebuilds. **A device the server keeps from seeing the rotation still accepts their new edits** until it arrives (review 3, L6).
- They lose server access at once, and later changes use a new key. Old photos are not re-encrypted (crypto-design §9), so the removed person can read them if they also get the server's ciphertext.

### 4.4 Abusive family member
| Abuse | Mitigation | Not covered |
|---|---|---|
| Editor vandalises | Undo; every change signed and shown in history; an owner demotes or removes | There is no rollback to an earlier state; others may see the damage first |
| Adds false or shaming facts | Owners review; viewers suggest rather than edit | A different tree can say anything about anyone |
| Uses the tree to find a living person (stalking, a runaway spouse) | **Enforced by encryption** (brief 29): living people's exact dates, places, contacts and private notes, and hidden people, are in a second document under a details key that only permitted members receive. Prints show living people by name only | Anyone given the details key (owners always are) can read and copy. What someone synced before a person was hidden stays with them. Every member sees living people's names and relationships |
| Takes over a tree | Two owners; only owners change membership | Two colluding owners |
| Takes over an account through recovery | 2 of 3 trustees, typed words, a 24-hour wait, and "Stop this" on the owner's other phones | Two colluding trustees can combine their shares outside the app if they also get the server's ciphertext. An owner with no second phone is not told |

### 4.5 Metadata leaks
| Leak | Exposure | Mitigation |
|---|---|---|
| Membership graph | Accounts A and B share tree T: a hint of kinship | None practical; disclosed in the privacy notice |
| Tree size and growth | How many families exist and roughly how big each is | Bucket padding |
| Activity timing | When a tree is edited, and by which device | Not hidden |
| Same-person links | That two trees share a person | Proposals look like ordinary inbox items, **but both sides are written within seconds, so timing links them** (crypto-design §8) |
| Trustee graph | Who trusts whom for recovery | Disclosed; optional |
| Form links | That a keeper asked someone, and when answers came | Contents sealed; disclosed (§4.11) |
| IP and user agent | Rough location | Used for rate limits, not stored; no analytics with identifiers (`telemetry.md`) |
| Login identifier | Email or phone at login | Stored as an HMAC. **An email login is also stored in clear** in `account_emails` for security notices (brief 28), so a database leak shows those addresses. Passkey-only accounts need neither |

### 4.6 Lost or stolen device
- **Locked:** data at rest is encrypted; the attacker needs the passkey (biometric) or password.
- **Unlocked:** the attacker has what the user has, master and identity keys included. There is no auto-lock.
- Removing the phone from another device ends its sessions. That alone does not stop someone who copied the keys: only **new identity keys**, tree by tree as each owner records them, do. Until then they keep what the old keys give in that tree.
- Backups made with an old recovery page stay readable with that page after it is replaced; **the app does not say so**. Whoever controls the cloud account can serve an older backup, so restore shows the date first and never silently overwrites newer data or restores revoked access.

### 4.7 Phishing invite links
- A fake site harvests passwords: passkeys do not work on a lookalike domain, and the join screen shows the inviter's name.
- A genuine link forwarded to a stranger: the inviter calls the relative, whose code does not match or who is not waiting, and declines. An owner who did not make the link sees whose invite was used, not by whom. They call that relative on a number they already know and type the code the relative reads out, which a stranger's keys do not give.

### 4.8 Coercion
- A partner, parent or official forces a user to unlock the app or hand over the recovery page. **Not protected.** There is no duress mode or hidden tree: they are hard to make convincing and can endanger users caught using them. Revisit with domestic-abuse advisors.
- Owners can hide sensitive people, and can remove a coerced member.
- Legal demands to the operator: we can hand over only ciphertext and the metadata in `data-schema.md` §3.3.

### 4.9 Others worth naming
- **Children.** Living-person defaults apply; no face recognition; photos never leave the device unencrypted.
- **Couples checking whether they are related.** The result can surprise or hurt. The finder runs only on the asking device, shows unconfirmed links separately and never notifies the other person.
- **Supply chain.** A compromised npm package can steal keys. Pin dependencies, keep the crypto dependency list tiny, review updates.

### 4.10 Talked into adding the attacker's device
- Someone shows or sends an "add a new phone" code and says "scan this to join the family". No server compromise is needed: the victim's own phone hands over the master key.
- Defences (crypto-design §3.4, workflows §11): the code works only on its own screen, from the live camera, for two minutes; a plain warning; a fresh passkey or password.
- **Not covered:** a victim who is on the right screen, ignores the warning and unlocks. No notice goes to their other phones. Whatever the attacker copied stays copied.

### 4.11 Form links ("Ask for their side")

A keeper sends a link about one person; a relative with no account answers it in a browser, which seals the answer to a key in the link (crypto-design §7.1). The limits and how long things are kept are in `data-schema.md` §3.1.

**The server learns:**
- that a link exists, which family it belongs to, which account made it, when, and when it expires;
- `SHA-256` of the link's token, and the token itself when an answer is posted;
- how many answers and photos arrive, when, and their padded sizes; when the keeper's phone collects and deletes them;
- the IP address of the relative's requests. It is used for rate limiting and not stored or logged.

**The server never learns** which person the link is about, the first name in the link, the link's keys, the relative's name, or anything else in an answer. It never writes to the tree.

| Threat | Mitigation | Not covered |
|---|---|---|
| The link is forwarded, or read from the chat it was sent in (it is a bearer secret) | Expires after 14 days; the keeper can cancel it; a holder sees only the first name in it and cannot read answers or the tree | Whoever has it can send answers under any name. At most 5 wait at once, and each one collected frees a place |
| False or hostile answer | Only a suggestion: it can only add people, marriages and parent links; an owner or editor accepts some, all or none; Undo | A believable lie that the reviewer accepts |
| Junk that is not a valid answer | The keeper's phone ignores it | It takes up a place until it is 30 days old or the link is cancelled |
| Photos used to fill storage | 150 KiB each, 15 per link and 60 per account at once; deleted with the answer or link, or after two hours if no answer claims them | A link holder can use up that link's 15 places |
| Hostile picture file | The keeper's phone checks its size and kind before decoding it, and redraws it | A flaw in the browser's own decoder; an unpleasant picture the keeper has to see to refuse |
| Guessing or flooding tokens | 256-bit token; 10 tries a minute per address and per token; unknown, cancelled and expired links look the same; size limit | A link holder can still fill the link |
| Viewers reading unreviewed claims about living people | Suggestions go to the `details-inbox` only; the app gives viewers no details key | — |
| Server drops, delays or repeats an answer | It cannot read one, or seal a new one without the link's public key | The keeper is not told that an answer was dropped |
| Server serves malicious JavaScript to the relative | Same as §4.1 | It could read what that relative types |

## 5. What we explicitly do not protect

1. The membership and trustee graphs from the server.
2. Activity timing and approximate sizes.
3. Anything a relative has already seen, after their access is removed.
4. A user whose device is compromised, unlocked by someone else, or coerced.
5. A user targeted with malicious JavaScript by a compromised server or build pipeline.
6. Truthfulness of tree content: a tree records claims, not facts.
7. Availability if every owner loses every key and recovery method.
8. Detecting a server that shows one member nothing new at all.
