# Search and matching

Everything here runs on the phone (brief 3). `packages/search/README.md` describes search and name matching with tested examples. This file keeps the reasons.

## 1. Why our own index

Search uses MiniSearch's `SearchableMap` with our own postings and name rules. Fuse.js scans every record per query, which is slow above about 5,000 people, and FlexSearch's fuzzy matching is weaker.

## 2. Name spellings

No single phonetic algorithm handles Kikuyu, Luo, English, Chinese and Vietnamese names, so a name gets several keys: folded spelling, Double Metaphone (good for European names), a consonant key for African names (`Mucai`/`Muchai`, `Wanjiro`/`Wanjiru`), and clusters for romanised surnames and for baptismal names and nicknames (John, Yohana, Juan). The keys only find candidates. Scoring compares spellings, so a loose key costs a little speed and never a wrong match.

- Similar names that are different, such as Margaret and Magdalene, stay in separate clusters.
- People who know the languages must still review the clusters (`docs/handover.md`).
- Beider–Morse is better for Ashkenazi and Eastern European names; add it if users need it.

## 3. The same person in two families

### 3.1 Scoring

Code: `packages/search/src/matching/`. It never merges anything.

1. **Blocking.** Only pairs that share a name key and either a family-name key or a birth decade are compared.
2. **Rejected outright:** known and different sexes; one born more than a year after the other died; a link that would make someone their own ancestor; a pair the user already called "not the same".
3. **Evidence adds up** (`score.ts` holds the weights). A matching parent counts nearly as much as an exact first name, and a relative already linked as the same person counts most. **Missing data scores 0, never negative.** Family names count less against a pair than first names, because they change at marriage and between naming systems. Places never count against a pair, because they are often vague.
4. **Shown at** 7 ("could be"), 12 ("likely"), and 9 when someone may be living, to limit noise about the living.
5. Each candidate says why in plain words. Confirming parents raises their children's scores.

The weights were set by hand. Matches never leave the phone, so we cannot tune them on users' data; use real test families that agree to it. Performance target: 20,000 people in two trees in well under a second (`bench/matching.perf.ts`).

### 3.2 Links and the merged graph

- A link counts for a user if it is in their vault or approved in any tree they can read.
- If one side approved and the other rejected, people who can read both see it as "disputed", and it is used with a warning.
- A class never holds two people of one tree. If links would chain them, the class is not merged and the app points out a possible duplicate.
- "Not the same person" is private to the user who said it. A rejection by an editor is visible to that tree's members.
- Removing a link takes effect when the graph is next built.
