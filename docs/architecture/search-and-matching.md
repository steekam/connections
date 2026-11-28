# Search and matching

Status: proposal from the architecture worker. Everything here runs on the device (BRIEF 3). Builds on `domain-model.md` §5 and `crypto-design.md` §8.

## Summary of decisions in this file

1. **MiniSearch** for search, with a custom name pipeline that adds phonetic and alias tokens to every name. Runs in a Web Worker.
2. The index is **rebuilt from decrypted trees on unlock** and updated live from CRDT changes. It is cached in IndexedDB, encrypted with `K_local`, only when rebuilding takes noticeably long.
3. Names get several match keys, because no single phonetic algorithm handles Kikuyu, Luo, English, Chinese and Vietnamese names: normalised form, Double Metaphone, an African-names consonant key, romanisation alias clusters, and nickname/baptismal-name clusters.
4. Same-person matching uses **blocking, then weighted evidence** (Fellegi–Sunter style): names, sex, dates, places, and above all matching parents, partners and children. It never merges automatically.
5. Confirmations follow BRIEF 9: private in the user's vault, proposed to both trees, written into a tree only after an editor of that tree approves.

---

## 1. Search library

Measured on a synthetic set of 20,000 persons (Node, M-series Mac; expect 3–5× slower on a mid-range phone):

| Library | Size (gz) | Index build | Fuzzy query | Serialise | Notes |
|---|---|---|---|---|---|
| **MiniSearch** 7 | 18 KB | 99 ms | 2 ms | 2.1 MB JSON (0.5 MB gz), reload 38 ms | Inverted index, edit-distance fuzzy, prefix, field boosts, add/remove/replace, `toJSON`/`loadJSON` |
| Fuse.js 7 | 13 KB | none (scans) | 41 ms | n/a | Bitap scan per query; fine below ~5,000 records, slow beyond |
| FlexSearch 0.8 | ~6–20 KB by build | fastest | <1 ms | export/import by chunks | Fastest, but fuzzy matching is weaker and its export API is awkward for one encrypted blob |

**Recommendation: MiniSearch.** It is fast enough at family scale (tens of thousands of people across all trees), its fuzzy search uses edit distance (good for spelling variants), and its index serialises to one string we can encrypt.

## 2. Name pipeline

Every name part goes through the pipeline at index time and at query time. Each step emits tokens into separate fields so we can weight them.

### 2.1 Normalise (field `n`)
1. Unicode NFKD, then strip combining marks: `Wanjirũ → wanjiru`, `Nguyễn → nguyen`, `José → jose`.
2. Map letters that do not decompose: `ŋ → ng`, `ɛ → e`, `ɔ → o`, `ß → ss`, `ø → o`, `æ → ae`, `đ → d`.
3. Remove apostrophes and hyphens inside names: `Ng'ang'a → nganga`, `O'Brien → obrien`, `Jean-Pierre → jean pierre` (both joined and split forms).
4. Lowercase.
5. Non-Latin scripts (Ge'ez, Arabic, Han, Hangul, Cyrillic, Devanagari): transliterate with `any-ascii` (lazy-loaded). Keep the original-script form as its own token too. Han characters transliterate to toneless Mandarin pinyin, which does not help with Cantonese or Hokkien spellings; the alias clusters (§2.4) cover common surnames.
6. Drop connector particles as separate tokens, keep them in the joined form: `wa, wa-, bin, binti, bint, ibn, ben, bat, van, von, der, de, da, di, del, la, le, al, el, mac, mc` (list is per-locale and editable).

### 2.2 Double Metaphone (field `dm`)
Primary and secondary codes for every token. Good for European names (Germanic, Romance, Slavic in Latin script). Not reliable for African or Asian names, so it is one key among several. Beider–Morse is better for Ashkenazi and Eastern European names; add it later if users need it.

### 2.3 African consonant key (field `ak`)
Many East and West African names vary in vowels, doubled letters, `l`/`r`, and orthography (`Mucai`/`Muchai`, `Wanjiro`/`Wanjiru`, `Odhiambo`/`Ojiambo`, `Akinyi`/`Akiny`). The key:
1. Start from the normalised token.
2. Rewrite: `ng' → ng`; `dh → d`; `th → t`; `ph → f`; `bh → v`; `ch, sh, tsh, c (not before h) → s`; `j → j` (kept); `ny → n`; `l → r`; `q → k`; `w`, `y` kept.
3. Collapse doubled letters.
4. Keep the first letter, then drop all later vowels: `wanjiru → wnjr`, `wanjiro → wnjr`, `muchai → musai → ms`, `mucai → musai → ms`, `odhiambo → odmb`, `ojiambo → ojmb` (still differs; edit distance handles the rest).

Because rule 2 also fires on European names (`Charles → srs`), the key is used only for candidate retrieval; the final score uses string similarity on normalised forms. Over-matching here costs a little speed, never a wrong merge.

### 2.4 Alias clusters (field `al`)
Lookup tables that map spellings to a cluster id. Emit the id as a token.
- **Surname romanisations** (Chinese, Korean, Vietnamese, South-East Asian): Zhang/Chang/Cheung/Chong/Teo; Li/Lee/Lie/Yi/Rhee/Ri; Wang/Wong/Ong; Chen/Chan/Tan/Chin; Huang/Wong/Ng/Oei; Xu/Hsu/Hui/Koh; Zhou/Chou/Chow/Chau; Nguyen/Ng; Park/Pak/Bak; Choi/Choe; Kim/Gim.
- **Wade–Giles → pinyin rules** for given names: `hs → x`, `ch' → q`, `ts → z`, `ts' → c`, `j → r` (Mandarin only).
- **Baptismal and nickname equivalents** across languages: John/Johnny/Jack/Juan/Johannes/Yohana/Yohanes/Johana/Ian/Ivan/Sean/Hans; Mary/Maria/Mariamu/Miriam/Maryam; Joseph/Yusuf/Yosefu/Giuseppe/José; Peter/Petro/Pierre/Pedro; Elizabeth/Elisabeti/Betty/Liz; William/Bill/Will/Liam; Margaret/Peggy/Maggie. Similar-looking but different names (Margaret and Magdalene) stay in separate clusters.
- The tables ship as static JSON (target < 100 KB). Community contributions per language, reviewed by native speakers.

### 2.5 Other fields
- `y`: birth and death year tokens over the date interval (`b1938 … b1942`) and decades (`bd193`, `bd194`), so "Kamau born 1940" finds "Kamau about 1938".
- `pl`: normalised place names and their parent places.
- `rel`: parents' and partners' normalised given names, so "Wanjiru daughter of Kamau" works as a query.

### 2.6 Index configuration

```ts
const index = new MiniSearch<PersonDoc>({
  idField: 'key',                       // `${treeId}:${personId}`
  fields: ['n', 'dm', 'ak', 'al', 'y', 'pl', 'rel'],
  storeFields: ['treeId', 'personId'],  // display data comes from the decrypted docs, not the index
  tokenize: (text) => text.split(' '),  // tokens are pre-built by the pipeline
  processTerm: (t) => t,                // already normalised
  searchOptions: {
    boost: { n: 4, al: 3, dm: 2, ak: 2, rel: 1.5, y: 1, pl: 1 },
    fuzzy: (term, i, terms) => term.length > 4 ? 0.2 : false,
    prefix: (term) => term.length >= 3,
    combineWith: 'AND' ,                // fall back to 'OR' when AND returns nothing
  },
});
```
Queries run the same pipeline on what the user typed or said. Results are grouped by tree and show the person's name, life dates and parents, so an elder can tell two Kamaus apart.

### 2.7 Encrypted local index
- Built in the search Worker after unlock from all decrypted trees; updated per CRDT change (`replace` for edited persons, `discard` for removed).
- If the last full build took longer than 500 ms, persist `JSON.stringify(index)` encrypted with `crypto_aead_xchacha20poly1305_ietf_encrypt` under `K_local` in IndexedDB `search`, with each tree's state vector. On the next unlock, load it and replay only changes since those state vectors.
- Locking the app discards the in-memory index. The server never sees queries or index data.

## 3. Same-person matching across trees

### 3.1 Pipeline
1. **Blocking.** For each person, emit block keys: `(any given-name key) × (any family/clan key or father's given-name key)` and `(any given-name key) × (birth decade)`, using the `dm`, `ak` and `al` keys. Only pairs that share a block key and sit in different trees are compared. Same-tree pairs go to "possible duplicates" instead.
2. **Hard rejections** (pair dropped):
   - both sexes known and different;
   - one was born more than a year after the other died;
   - linking would make someone their own ancestor in the merged graph;
   - the user already said "not the same person" (vault).
3. **Evidence score.** Sum of log₂ likelihood-ratio weights (hand-set first; see Decisions):

| Feature | Agreement → weight | Disagreement → weight |
|---|---|---|
| Given name (best pair over all names) | exact normalised +4; alias cluster +3; Jaro–Winkler ≥ 0.92 +3; phonetic key equal +2; JW 0.85–0.92 +1 | −3 |
| Family/clan name | exact +3; alias +2.5; phonetic +2 | −1 (names change at marriage and across naming systems) |
| Sex | +0.5 | rejection (§3.1.2) |
| Birth interval | same exact year +3; intervals overlap +1.5 | gap ≤ 5 years −1; gap > 10 years −4 |
| Death interval | same rule, half weight | same, half weight |
| Birth or death place | same place +1.5; same parent region +0.5 | 0 (places are often vague) |
| Each parent matched by name and rough age | +3 | both sides have that parent recorded and none match −3 |
| Partner matched | +2.5 per partner | 0 |
| Children matched | +1.5 each, max +4 | 0 |
| A parent, partner or child already linked as the same person | +4 | 0 |

   Missing data scores 0, never negative.
4. **Bands.** ≥ 12: "Likely the same person"; 7–12: "Could be the same person"; < 7: not shown. Living people need ≥ 9 to appear, to limit noise about the living.
5. **Explanation.** Each candidate shows its top features in plain words: "Same name (Wanjiru / Wanjirũ). Born about the same time (1940 / about 1938). Same father (Kamau). Same village (Gatundu)."
6. **Propagation.** Confirming one pair raises scores of its neighbours (the last row of the table), so confirming parents surfaces their children next.

Cost: with blocking, comparisons grow roughly linearly; 20,000 persons across trees should finish in well under a second in a Worker. Re-run incrementally for persons touched by a sync.

### 3.2 Storing confirmations (BRIEF 9)

| Record | Where | Visible to |
|---|---|---|
| `SameAsProposal` (the user's own link and its state per side) | User's vault, encrypted with `K_vault` | That user's devices only |
| "Not the same person" decisions | User's vault | That user only |
| Proposal to tree X (`Suggestion` with `source: 'same-as'`) | Tree X inbox, encrypted with `K_inbox(X)` | Members of X; the remote reference is sealed so only members who can also read the other tree learn which tree it is |
| Approved `SameAsLink` | Tree X document | Members of X, with the same sealing |
| Rejection of a proposal | `review` item in tree X inbox | Members of X |

Rules for building the merged graph (`domain-model.md` §5.3):
- A link counts for a user if it is in their vault, or approved in any tree they can read.
- If one side approved and the other rejected, users who can read both trees see the link marked "disputed" and it is used with a warning.
- If links would chain two different persons of the same tree into one class (P≡Q, Q≡R, P and R both in tree A), the class is not merged; the app raises a "possible duplicate in tree A" suggestion instead.
- Removing a link (by the proposer in the vault, or by an editor in a tree) takes effect on the next graph build.

---

## Decisions needed

1. **Search library.** Recommendation: MiniSearch.
2. **Match weights.** Recommendation: ship the hand-set weights above; tune them on a test set built with real families during beta. Because matches never leave devices, we cannot learn weights from users' data without asking; an opt-in "send anonymous match feedback" (feature vectors only, no names) is possible but adds risk. Recommendation: no telemetry in v1.
3. **Alias and nickname tables.** Recommendation: start with English, Swahili, Kikuyu, Luo, Kalenjin, Yoruba and Igbo Christian/Muslim name forms plus the Chinese/Korean/Vietnamese surname table; grow with reviewed community contributions.
4. **Show matches for living people.** Recommendation: yes, at the higher threshold (≥ 9).
