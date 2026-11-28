# Gaps: what nobody serves

## Conclusion

**No product found combines a private (E2EE) tree, polygamous and extended families, elders as first-class users, and a couple's relation check.** Each need is met somewhere, but never together, and never for East African families:

| Need | Best existing answer | What is missing |
|---|---|---|
| Privacy no one can break, the platform included | Topola (local viewer), Gramps (local files), Ente/Proton (not genealogy) | No genealogy product is E2EE *and* shareable. Self-hosting needs a technical relative. |
| Polygamous and extended families | Gramps, GEDCOM 7 (several FAMs), webtrees | The data model is solved; **the display is not**. Charts hide co-wives' households, and no one groups children by mother in a simple view or labels "half-siblings through different wives" in words. |
| Elders as contributors | Remento, StoryWorth (stories only, no tree) | No tree product works for a 70-year-old with poor eyesight. No genealogy app has a Simple mode, read aloud or one task per screen. |
| "How are we related?" | Geni, Gramps Deep Connections, FamilySearch (one path) | Paths are listed in English only, with no classificatory kinship terms, and half-relations are never explained through which wife. |
| Couple relation check | Íslendingabók app (Iceland, national database), Dor Yeshorim (genetic, not genealogical), informal clan/totem questions | **Nothing for families without a national database.** Nothing that works across two privately held trees with consent from both and minimal disclosure. |
| Clans and associations | Embo, HeritageTree Africa, Ancestral Lineage | These are public or semi-public directories and do not protect privacy. None was found to be independently reviewed or mature. |

## What is genuinely new in our product

1. **Cross-tree "how are we related?" without a central tree.** Every incumbent matches people on its server inside one big database (FamilySearch, Geni, WikiTree) or one user's file (Gramps). Matching on the device across trees shared by different keepers, with two-sided approval (decision 9), has no precedent we found.
2. **A couple check with consent and minimal disclosure.** The Iceland app proves people want it and that it can be one action. Dor Yeshorim proves people accept "verdict first, details only if you choose". Nobody has combined the two for genealogy.
3. **Polygamy shown as an ordinary family.** "Children (with Wambui)" / "Children (with Wairimu)" sections, ranked partners and "half second cousins through different wives" in plain words. The incumbents treat this as an edge case.
4. **Elder-first genealogy.** Storytelling products show that elders will take part through a simple link. No tree product has copied that.
5. **Local kinship terms from the same calculation.** Our domain model's per-locale `KinshipNamer` (Swahili, Kikuyu) covers classificatory systems, where a father's brother is also "father". We found no genealogy product that does this for African languages.

## Gaps we should not try to fill

- **Records and hints.** This is the incumbents' moat (Ancestry, MyHeritage, Findmypast), and it needs server-side access to the data.
- **DNA.** It conflicts with the privacy promise and the brief's Won't-have list.
- **A public clan directory.** HeritageTree Africa is going this way; it contradicts decision 2.

## Risks the gaps reveal

- **Placeholders and the couple check.** If both families entered "Unknown father", the check can miss a real relation. Our rule that placeholders never auto-match (decision 13) is right, but the couple result must say "Some parents are unknown in these trees" so a "not related" answer is not over-trusted. FamilySearch's honest "Relationship Unknown" message is the model.
- **Depth of oral trees.** Oral genealogies often go deep on the father's line and shallow on the mother's. The finder's limits line ("your tree goes back 4 generations, Kevin's 3") should also say which side is thin.
- **Clan exogamy differs from genetic closeness.** Kalenjin and Somali practice forbids marriage within a clan or lineage regardless of the degree of relation ([Streamline Feed](https://streamlinefeed.co.ke/news/clan-over-love-ancient-traditions-bar-modern-kenyan-marriages), [Wikipedia: Somali clans](https://en.wikipedia.org/wiki/Somali_clan)). A later option could flag "same clan" from the `clan` fact, without calling it a genetic risk. Flag this for the product worker.

## GEDCOM 7 implications for our domain model

Spec: [GEDCOM 7 FAM record](https://gedcom.io/terms/v7/record-FAM.html), [changelog](https://gedcom.io/changelog/), [tech FAQ](https://gedcom.io/techfaqs). Points marked *(spec, not re-verified)* come from my reading of the GEDCOM 7.0 specification, not from this session's search results; check them before writing WP code.

**What already fits**

- **Pairwise unions = FAM records.** GEDCOM 7 says displays may not show more than two partners, and that larger structures should use **several FAM records** (or ASSO). Our decision to keep unions strictly pairwise (domain model §Decisions 1) matches export exactly: one `Union` → one `FAM`.
- **HUSB/WIFE are not sex or role.** GEDCOM 7 states that the sex, gender or role of a partner should not be inferred from whether they sit under HUSB or WIFE. Export can place partners in either slot, but HUSB/WIFE should follow `sex` where known so older importers behave.
- **FAM covers more than marriage.** The spec allows FAM for cohabitation, fostering and adoption. Our `Union.kind` maps to `MARR` with `TYPE` (customary, religious) or to no MARR for cohabitation. *(TYPE + PHRASE usage: spec, not re-verified.)*
- **Several unions for the same pair** (married, divorced, remarried) are fine as several FAMs. Tamura Jones advises one FAM per marriage because importers lose extra MARR events in one FAM ([Modern Software Experience](https://www.tamurajones.net/MarriedDivorcedMarriedAgain.xhtml)).
- **At most one CHIL per INDI per FAM** (7.0.16 note, [changelog](https://gedcom.io/changelog/)); our no-duplicate-link rule satisfies it.
- **Fuzzy dates.** `ABT`, `BEF`, `AFT`, `BET … AND`, `EST`, `CAL`, with a `PHRASE` holding the original words ("the year of the locusts"). This maps to `FuzzyDate.kind` and `text`. *(spec, not re-verified)*

**What needs care or extensions**

1. **Parent-link type is per FAM, not per parent.** GEDCOM puts `PEDI` (`BIRTH | ADOPTED | FOSTER | SEALING | OTHER` + PHRASE) on the child's `FAMC`, so one value covers both parents. Our `ParentLink` has a type per parent (adopted by mother, biological child of father). Export must either split the child into two FAMs (one per parent) or use the `ADOP` event with `FAMC.ADOP` = `HUSB | WIFE | BOTH`. Import must turn one PEDI into two ParentLinks. *(spec, not re-verified)*
2. **No "step" or "guardian" pedigree value.** In GEDCOM, step is derived (the child of my spouse), not stored. Our explicit `step`/`guardian` links export as `PEDI OTHER` with `PHRASE`, or as `ASSO` with a `ROLE`. The spec advises against ASSO duplicating what HUSB/WIFE/CHIL already say, so use it only for guardian.
3. **Which union a child belongs to.** `ParentLink.unionId` maps to the FAM in which the child appears as `CHIL`. A child with one known parent becomes a FAM with one partner. This is valid, and Gramps uses the same pattern.
4. **Partner rank ("first wife").** There is no standard tag. Export the order of each person's `FAMS` pointers by rank, and add a documented extension tag (for example `_RANK`) declared in the header `SCHMA`. Import should read FAMS order as a weak rank.
5. **Placeholders ("Unknown father").** GEDCOM has no placeholder concept. Export as an INDI with an empty or `NAME` "Unknown" plus an extension flag (`_PLACEHOLDER Y`). On import, never auto-merge two such records (decision 13).
6. **Names.** `NAME` with `GIVN`, `SURN`, `NICK`, `TYPE` (`BIRTH | MARRIED | MAIDEN | AKA | OTHER` + PHRASE) and `TRAN` (transliteration with `LANG`). Clan names and initiation names export as `TYPE OTHER` with `PHRASE "Clan"`, plus a `FACT` with `TYPE Clan` for the clan itself. Patronymic chains lose structure on export; keep our `NamePart` types in an extension. *(spec, not re-verified)*
7. **Calendars.** GEDCOM 7 defines Gregorian, Julian, French Republican and Hebrew. Ethiopian and Hijri, both in our `FuzzyDate.calendar`, need extension calendars or conversion to Gregorian with the original in PHRASE. *(spec, not re-verified)*
8. **Privacy on export.** Use `RESN PRIVACY | CONFIDENTIAL` on living people and on our "private details", and offer "leave out living people" as an export option. A GEDCOM file is plaintext, so screen 20 must warn as print export does.
9. **Media.** GEDCOM 7 defines **GEDZIP** (a .gdz zip with the file and its media). Use it for "Export my data" so photos travel with the tree. *(spec, not re-verified)*
10. **Same-person links across trees.** There is no GEDCOM equivalent for a link to another person's private tree. Export it as `EXID` with our own `TYPE` URI, or drop it. Importers will ignore it either way.
11. **Oral sources.** `SOUR` with a note works ("Told by grandmother Njeri, 2026"). Citation `quality` maps to `QUAY` 0–3. *(spec, not re-verified)*

**Recommendation for the domain-model worker:** keep the model as is; it already lines up with GEDCOM 7. Add an `extensions` map on Person, Union and ParentLink so imported unknown tags survive a round trip, and write a GEDCOM 7 test fixture of a polygamous household (one man, three wives, children with each, one child adopted by one wife only) before building WP import/export. Import/export stays in "Could have", but the fixture costs little now and catches model mistakes early.

## Decisions needed

- **Clan check in the couple result** (see Risks): should the couple check also flag "same clan" from the `clan` fact, separate from genetic closeness? Product or orchestrator decides; the domain model needs no change, since the fact already exists.
