# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: the keeper.** An adult, roughly 30 to 55, who builds and maintains the family record on a phone. They are comfortable with apps, hold much of the family's knowledge or collect it from elders, and decide who may see the record. When a design decision has to favour one user, it favours the keeper. The landing page speaks to the keeper first, and still tells a relative who was sent a link what that link is.

**Close second: the elder.** A relative aged 60 or over, often with poor eyesight and little confidence with technology, who holds much of the knowledge and must be able to read the record, check what a keeper entered, and correct it. Elders are usually helped by a keeper, sometimes use it alone.

**Others:** a relative invited to see or add to a shared record; two people who want to check, privately, whether they are related before a marriage.

First use is with a few real families, including large and polygamous ones. The product is a utility for a problem the owners face themselves, not a commercial venture.

## Product Purpose

Large, spread-out families lose track of how people are related: multiple marriages, children born outside marriage, migration, lost contact. Cousins live near each other for years without knowing. Elders carry the knowledge and it is lost with them. Tawi is a private family record that keeps it: people build their family on their phone, share it only with relatives they choose, and ask "how are we related?" of any two people.

Success is a family record that is accurate, that elders can read and correct, that only the intended people can open, and that answers a relation question in seconds.

## Positioning

Know your people. Lead with what a person gets, then answer their doubts, in this order:

1. **How we are related.** Choose two people and Tawi names the relationship and draws the path.
2. **Private.** Only the people you share the family with can open it, not even the Tawi team.
3. **Usable beside an elder.** Simple mode gives bigger writing and buttons. Do not claim it is "easy for grandparents": no older person has tested it.

Two things support all three: elders' knowledge is lost when they die, so start while you can ask them; and large or polygamous families fit, with every house given equal standing. Mainstream genealogy products are public or sell DNA tests and paid plans, and none we found combines end-to-end encryption, polygamous households and a couple check.

## Operating Context

- Used on phones, installed to the home screen from the browser (a PWA); also opened on a laptop. Must work offline and sync later.
- Invitations and links travel by WhatsApp and SMS; a keeper may sit with an elder and type while they talk.
- The recovery page is printed or saved as a file and kept somewhere safe; losing every way back in (the passkey, the password and this page) means the record cannot be opened by anyone, including the Tawi team.
- Families gather for funerals, weddings and reunions; a printed family book is a wanted outcome but is not built.
- Data is the family's. Every family is kept on the server from the day it is made, locked so that only the person and the relatives they share with can open it. The server holds ciphertext it cannot read, so a lost phone does not lose the family.

## Capabilities and Constraints

**Works today:** account with a passkey (the default where the phone supports it) or a password; recovery page; "Ways back in" (recovery page, saved everywhere); every family kept on the server as ciphertext, so signing in on a new phone brings it back with no backup file, shared families included; adding a second phone by QR code; encrypted backup files as an extra copy; building a family with several wives and their children, adopted and step relations, approximate dates and several name forms; tree view (one column per house) and a simple list; search tolerant of spelling and transliteration variants; "How are we related?" listing every path including in-law and double relations; a couple check (verdict first, then the relatedness percentage, then a separate "same clan" line); a photo for each person, shown on the tree, lists and search, and sent by a relative through "Ask for their side" (a link a relative answers with no account); possible matches and same-person links between families a phone can read, with approval by the other family; sharing by invite link with a spoken code and owner approval; sync between phones; feedback form; Help guides.

**Not built (never claim it):** printing and flipbooks (only the recovery page prints); groups; voice entry; reading text aloud (built, then removed by decision); editor invites; recovery through three trusted people (built, hidden unless the app is built with `TAWI_TRUSTED_RECOVERY=1`, and it needs an independent crypto review before public launch). Known limits: a phone holds one family at a time, so a person with several families opens one and the others stay on the server; a backup restored over a shared family only adds the people it holds that the family lacks; only the inviting phone approves a newcomer.

**Constraints:** end-to-end encryption of all family content; private by default, no public trees; a shared tree needs two owners; the couple check is a family-record result, never a DNA test or medical advice; free to run on Cloudflare's free plan; TypeScript, SolidJS, Effect; MIT licence, public repository; no third-party scripts in the app.

**Terminology:** the interface says "your family", "house" (a wife and her children), "keeper", "recovery page", "second phone", "backup". It does not say "node", "kit" or "key" to people.

## Brand Commitments

Name: **Tawi**, Swahili for "branch". Tagline: **"Know your people."** The mark is the Fork (one stem splitting into two branches with a saffron diamond at the join). The voice is that of a respected relative: warm, unhurried, direct, respectful to adults and elders, never childlike or cute. The Swahili saying "Mtu ni watu" was dropped from the product and must not return without a native speaker's approval. Trademark clearance and domains for tawi.app are not done. The chosen visual direction ("Pindo") is recorded in `docs/design/` and `docs/brief.md` item 37, not here.

## Evidence on Hand

- `docs/BRIEF.md` (decision log), `docs/research/` (22-product benchmark and gaps), `docs/product/` (use cases, screens, workflows), `docs/guides/` and the live Help pages, `docs/delivery/proof/` (a proof run on the live site with an invented family).
- All sample families, names and screenshots are invented. There are no real family data, real photographs, testimonials, customers or measured usage; none may be fabricated.
- Live: https://app.tawi.steekam.me (app) and https://tawi.steekam.me (landing page and Help).

## Product Principles

1. **People are the content; every house has equal standing.** Structure and colour must never rank wives, children or lines of descent.
2. **Private by default, and honest about it.** Claim only what is built and proven; say plainly what is not built and what cannot be recovered.
3. **Legible and calm, never childlike.** The default is for the keeper: 18px text, 48px targets, plain adult type. Elder accommodations (20px text, 56px targets, words under every icon, a page of choices before adding a relative, the family as a list) are one switch away in Simple mode, which is offered at first run and in "Writing size". Contrast, reduced motion and screen-reader structure are on for everyone; they are never part of that switch.
4. **Plain words, one task per screen, undo everywhere.** Help a keeper work alongside an elder without jargon or dead ends.
5. **A family record, not a verdict.** Relationship and couple-check results state the finding, then its limits.

## Accessibility & Inclusion

**For everyone:** AA contrast at minimum; works in light and dark and with reduced motion; keyboard-operable and screen-reader-structured screens, checked by automated axe tests; no reliance on colour alone; undo on every change; plain words. Body text is 18px, with "Bigger" (24px) and "Biggest" (28px) settings; nothing a person must read is below 18px except the dates on tree cards (16px, and the chart zooms). Targets are at least 48px with 8px between them. **Simple mode (opt-in, for elders):** Atkinson Hyperlegible Next at 20px (24px and 28px for Bigger and Biggest), targets of at least 56px with 12px between them, words under every icon, the add-relative chooser as a page, full-width pinned buttons, and the family as a list. Users include elders with poor eyesight and families in Kenya and across Africa and the diaspora, on mid-range phones and variable connections; Swahili and other kinship terms are a later, native-speaker-reviewed addition, not invented.
