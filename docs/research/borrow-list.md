# Ideas to borrow, ranked

Ranked by value to our users divided by build cost, with MVP items first. Each idea names the screen (from `docs/product/screens.md`) or work package (from `docs/delivery/roadmap.md`) it changes. Sources and detail are in [competitors.md](competitors.md).

## Top 5

1. **All relationship paths, with blood and in-law found by one button.** Screen 17, WP-04. Copy Geni's "multiple relationship paths" (blood and in-law searched together), plus Gramps Deep Connections (lists every path, not just the closest). Avoid Deep Connections' bug: it never reuses a person already on a path, so it misses double relationships. Those are common in polygamous and intermarried clans, so the WP-04 test suite needs a case such as "related through father and through mother's co-wife". FamilySearch users complain about getting only the shortest path.
2. **Couple check as a percentage, with a minimal-disclosure answer.** Screen 17 (couple mode), WP-04 §6.5. Borrow GeneWeb's consanguinity percentage, which our domain model already computes as `r`. Borrow the shape of Dor Yeshorim's answer: one verdict ("closely related" / "not closely related in what you both can see") before any detail. Borrow FamilySearch's rule that **both people opt in** before a user-to-user relationship is shown. Iceland's "bump" app shows how simple the action can be: two phones, one tap, one answer.
3. **A separate "can see living people's details" switch on every share.** Screen 13, screen 15, WP-14. Copy Ancestry's per-share living-people switch and WikiTree's rule that living profiles are never public. It implements decision 13 in a way users of the big sites already recognise.
4. **Invite link carries the key in the fragment, with expiry and an optional spoken code.** Screens 13 and 14, WP-14. Excalidraw and Ente prove the fragment pattern. Add Proton's expiry and optional password sent through another channel ("read this 6-digit code to Kevin on the phone") for the 7-day couple share, because history and bookmarks keep the fragment.
5. **Delayed trusted-relative handover (recovery and legacy).** Screen 21, screen 3 "trusted relatives", open decision "Account recovery". Copy Bitwarden emergency access: a relative asks, access is granted automatically after a delay the owner chose (for example 7 days) unless the owner says no. Ente Legacy shows the same feature in a family product. It covers two real cases: an elder loses their phone, or an elder dies and the keeper role must pass on.

## The rest, ranked

6. **Gentle consistency checks as cards.** Screen 7 (person page) and screen 4 Home cards, WP-12. Copy MyHeritage's Tree Consistency Checker (child born before parent, spelling variants), using the merge checks in the domain model. Show one card at a time with "Fix" / "It's correct", never a red error list.
7. **Order of partners set by the user, defaulting to date.** Screen 9 and screen 6 sections "Children (with Wambui)", WP-12/13. Copy Gramps, where the user orders a person's families. Our `rank` field already exists; it needs a "Move up" control that does not require drag.
8. **One-parent families are normal.** Screen 8 "Not known". Copy Gramps' advice: children with an unknown mother go in a family with the father only. Prevent Ancestry's false half-sibling labels by asking "Who is the other parent?" every time, offering existing partners first (already in screen 8; keep it).
9. **"When unsure, treat as living".** WP-03 privacy rule, screens 13 and 19. webtrees and our domain model already agree. Print templates must apply the same rule by default.
10. **Family book PDF modelled on MyHeritage.** WP-25 flipbook, screen 19. One page per family unit (a man and each wife's household on facing pages), narratives, photos and an index of names at the back. Users take the PDF to any print shop.
11. **Free multi-style fan chart.** WP-24 wall chart. FamilySearch offers 7-generation fan charts in several styles for free. A fan chart suits ancestors; polygamous descendants need our bar layout. Offer both in the template gallery.
12. **"Your files never leave your phone" in one line.** Screen 1, WP-27 marketing. Topola's README states it in eight words. Use the same plainness. The 23andMe sale of 2025 is the backdrop people already know.
13. **Elder answers by link, without installing anything.** Later voice work and screen 10. Remento's weekly SMS link with "answer by voice" is the best elder UX found. When voice returns, a relative sends the elder a link and the answer lands as suggestions in screen 10. For now, borrow the pattern for text: a "Ask Grandma" link that opens a single question page for a relative with See-and-suggest access.
14. **Keep the elder's own words.** Screen 10, Suggestion model. Storyworth markets verbatim transcripts against Remento's AI rewrite, and reviewers complain about AI accuracy. Any future transcript keeps the original, shows who wrote what, and never rewrites silently.
15. **Share everything at once without weakening E2EE.** Screen 13 (later), Groups. Ente's Library Sharing uses per-album keys plus one bulk share. Apply it as "Share all my trees with my husband".
16. **Private message on a possible match.** Screen 18a. Findmypast's tree-to-tree hint opens a private message to the other owner. Our proposal note field does this; keep it optional and short.
17. **Elders confirm, through review rather than authority.** Screen 10, Groups. Embo routes lineage disputes to "verified elders". Our version: a group can mark a member as an elder whose "Yes" on a suggestion is shown as "confirmed by Mzee Kamau". It is a label only, with no special power.
18. **Plain "what does removed mean?" explainer.** Screen 17 result. FamilySearch's cousin chart explains it in one sentence; link to an in-app version.
19. **Print-shop-ready export.** WP-26. Family ChartMasters and similar printers take a large PDF. Offer A1/A0 single-sheet output in the explicit export (decision 7).

## Anti-patterns users complain about

| Anti-pattern | Who does it | Evidence | Our rule |
|---|---|---|---|
| DNA upsell and DNA results behind a subscription | Ancestry, MyHeritage | [Trustpilot](https://www.trustpilot.com/review/ancestrydna.com/kits), [DNA-explained](https://dna-explained.com/category/ancestry-health/) | No DNA (Won't have). Never mention it. |
| Free trial that turns into an unexpected charge | MyHeritage, Ancestry | [BBB: 988 MyHeritage complaints in 3 years](https://prod.bbb.org/us/ut/lehi/profile/genealogy/myheritage-usa-inc-1166-22311143/complaints) | No business model (decision 10). |
| Caps on tree size or features behind a paywall | MyHeritage (250 people), Geni (path diagrams) | [Family Tree Magazine](https://familytreemagazine.com/resources/software/family-tree-builder/), [Geni blog](https://www.geni.com/blog/new-pro-feature-enhanced-relationship-paths-4031.html) | No limits that look like a paywall. |
| Data ownership worries: the company is sold or reuses data | 23andMe (sold 2025), research-use clauses | [Axios](https://www.axios.com/2025/03/24/23andme-bankruptcy-what-does-that-mean-data), [Incogni](https://blog.incogni.com/who-owns-your-dna-privacy-concerns-in-genetic-testing-services/) | E2EE plus "Export my data" (screen 20) in an open format. |
| Public by default; living relatives exposed | Ancestry public trees, FamilySearch world tree, Geni | [Ancestry privacy](https://www.ancestry.com.au/c/legal/PrivacyForYourFamilyTree), [FamilySearch app listing](https://apps.apple.com/us/app/familysearch-build-your-tree/id885982973) | Private by default (decision 2). |
| Charts that hide extra spouses or half-siblings | FamilySearch views | [FamilySearch community](https://community.familysearch.org/en/discussion/comment/548951) | Each partnership has its own bar; list view groups children by mother. |
| Only the shortest relationship path | FamilySearch | [community](https://community.familysearch.org/en/discussion/comment/631394/) | List every path. |
| Cluttered researcher UI with jargon | Gramps, webtrees, GeneWeb | Product inspection | Screen rules 1–2. |
| AI that rewrites elders' words; bot support | Remento | [Trustpilot](https://www.trustpilot.com/review/remento.co?page=5) | Keep originals; real contact for pilot families. |
| Account required before you can see anything | Proton Drive invites | [Proton support](https://proton.me/support/drive-sharing-files-via-non-proton-email) | Inline sign-up in under a minute (screen 14). |
| Blockchain or "verified" claims with no explanation | AfriX | [Google Play](https://play.google.com/store/apps/details?id=org.afrix.app&hl=en) | Explain trust in plain words; no chain. |
| Public clan directories | HeritageTree Africa | [site](https://heritagetree.africa/) | Groups are invite-only. |
