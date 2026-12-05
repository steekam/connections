# @tawi/search

Name search that runs entirely on the device. No network, no crypto, no UI.

```ts
const index = createSearchIndex()
index.setTree(treeId, treeState) // add a tree, or bring it up to date after any change
index.search('Wanjru Kamau 1962') // [{ treeId, personId, match, partial, matched }]

const saved = JSON.stringify(index) // encrypt before storing: it holds names, years and places
const restored = loadSearchIndex(saved) // undefined if saved by another INDEX_VERSION
```

## What is indexed

One entry per person per tree. Removed people and placeholders ("Unknown father") are skipped.

| Field | Content |
|---|---|
| names | every part of every name: given, family, baptismal, nickname, maiden, patronymic, honorific, particle and the rest, except clan parts |
| clans | clan name parts and `facts.clan` |
| places | places of life events, their parent places and other spellings |
| relatives | names of parents (any link type) and partners, without clan, particle and honorific parts |
| years | birth years as written (start and end of "between"), converted to Gregorian |
| near years | other years inside "about" and "between" ranges, and years of death |

Hebrew-calendar dates are skipped, because `@tawi/domain` cannot convert them yet.

## Folding

Applied to names and queries alike. `test/rules.test.ts` checks the examples.

1. Unicode NFKD, then remove accents on Latin and Greek letters, Arabic harakat and Hebrew
   points: Ndũta → nduta, Ọmọlará → omolara, Nguyễn → nguyen. Marks in other scripts stay,
   because they change the letter.
2. Lower case.
3. Remove apostrophes of all shapes: Ng'ang'a and Ng’ang’a → nganga, O'Brien → obrien.
4. Letters NFKD leaves alone: æ→ae, œ→oe, ß→ss, ø→o, đ ð ɗ ɖ→d, þ→th, ł→l, ħ→h, ı→i, ŋ→ng,
   ɓ→b, ƙ→k, ƴ→y, ɣ→g, ƒ→f, ʋ→v, ɲ→ny, ɛ ǝ ə→e, ɔ→o, ɨ→i, ʉ→u.
5. Split on anything that is not a letter or a digit: Jean-Pierre → jean, pierre.

Words in other scripts are searchable as written. Pass `transliterate` to also index a Latin
spelling (for example `any-ascii`, ISC, loaded lazily by the app).

## Joined and optional words

- Hyphenated words are also indexed joined: Jean-Pierre → jeanpierre.
- `wa o ole arap mac mc van von der den de del da di la le el al abd abdul abdel` are also joined
  to the word they introduce, in names and in queries: "wa Njoroge" ↔ Wanjoroge, "van der Merwe"
  ↔ Vandermerwe, "Abdul Rahman" ↔ Abdulrahman, "O Brien" ↔ O'Brien.
- These words are **optional** in a query. They raise the rank of people who have exactly that
  word, but filter nobody out: particles (`wa bin binti bint ibn ben bat van von der den de da di
  del la le el al mac mc o ole arap`), phrases (`born nee in of the son daughter child wife husband
  mother father`) and forms of address (`mzee mama baba bibi babu shosh guka cucu mwalimu chief dr
  mr mrs ms rev pastor fr hajj haji hajji alhaji alhaja hajia`). A query made only of such words
  treats them as names, so someone called Ben or Le is still found.
- At most 8 query words are used.

## How a word can match

From strongest to weakest.

### 1. Exact

The word equals an indexed word.

### 2. Prefix

An indexed word starts with the typed word.

### 3. Phonetic and spelling variants

In this order within the tier:

**a. Spelling-variant key.** These rewrites run in order; two words match when the results are equal.

| # | Rule | Example |
|---|---|---|
| 1 | dj → j | Djibril = Jibril |
| 2 | ou → u | Mamadou = Mamadu, Ouattara = Wattara |
| 3 | ck → k | Macky = Maki |
| 4 | q → k | |
| 5 | x → ks | Alexander = Aleksander |
| 6 | tch, tsh, sch, ch, sh, c → s | Muchai = Mucai = Mushai, Folashade = Folasade |
| 7 | ph → f | Stephano = Stefano |
| 8 | bh dh gh kh th → b d g k t | Dhiambo = Diambo, Gathoni = Gatoni |
| 9 | w → u | Wanjiru = Uanjiru, Mwende = Muende |
| 10 | y → i | Nyambura = Niambura, Akiny = Akinyi |
| 11 | l → r | Balasa = Barasa |
| 12 | doubled letters → one | Aadan = Adan, Mohammed = Mohamed |
| 13 | leading mu before a vowel → m | Mwangi = Mangi (after rule 9) |
| 14 | final h dropped (words of 3+) | Fatumah = Fatuma |
| 15 | final o → u (words of 3+), then rule 12 again | Wanjiro = Wanjiru, Kamao = Kamau |

A half-typed word also matches by prefix on the key made with rules 1–13 (from 3 letters).
Keys of one letter are ignored.

**b. Alias clusters** (`src/aliases.ts`): names people treat as one although no spelling rule
connects them. Christian and baptismal forms (John = Yohana), Muslim forms (Muhammad = Mamadou,
Fatima = Faduma), Akan day names (Kwasi = Kwesi), Kikuyu pet names (Wanjiru = Shiru), English
nicknames (Elizabeth = Betty) and Chinese, Korean and Vietnamese surname romanisations
(Zhang = Cheung). The clusters were written by an AI builder and **need review by native speakers**.

**c. Consonant key**: the first letter and the later consonants of the variant key, so
Ocheing = Ochieng. Used only when at least 3 letters remain.

**d. Double Metaphone** codes of 3 letters or more (`double-metaphone`, MIT), mainly for European
names: Smith = Schmidt.

Keys c and d are loose and can join unrelated names (Ochieng and Okonkwo share a Metaphone code).
Such matches rank below everything above them in this list.

### 4. Fuzzy

| Word length | Typos allowed |
|---|---|
| 1–3 | none (but two swapped neighbouring letters, from 3) |
| 4–5 | 1 insert, delete or substitute, or one swap |
| 6+ | 2 (a swap counts as 2 here, so Ocheing finds Ochieng) |

Relatives' names never match fuzzily.

### Years

A number matches birth years exactly (while typing, by prefix). "1950s" matches the decade. A year
inside "about 1940", or a year of death, ranks as fuzzy.

## Ranking

1. Only people who match the most query words that anyone matches are returned. If nobody matches
   every word, hits carry `partial: true`.
2. A person must match at least one word on their own details. A parent's or partner's name counts
   only beside such a word: "Kamau Njoroge" finds Kamau, child of Njoroge, but "Njoroge" alone
   does not list Njoroge's household.
3. Then, in order: the weakest tier among the words (exact > prefix > phonetic > fuzzy); the sum
   of tiers; which fields matched (name > clan > place and year > relative); optional words
   matched; the finer order within tiers (variant > alias > consonant > Metaphone, one typo >
   two).
4. Then the `boost` hook, if given. It never lifts a weaker match above a stronger one.
5. Then alphabetically, so results are stable.

There is no relevance score such as BM25: how common a name is does not change the order.

## Inside

`setTree` derives each person's strings and re-indexes only the people whose strings changed,
including relatives of someone renamed. The terms sit in MiniSearch's radix tree
(`minisearch/SearchableMap`, MIT); this package keeps the postings and does the ranking.

## Timings

`pnpm --filter @tawi/search bench`. Synthetic trees, Node 24 on an M-series Mac. The ranges cover
the plain synthetic tree and one with diverse names. Expect a mid-range phone to be 3–5× slower.

| | 5,000 people | 50,000 people |
|---|---|---|
| First `setTree` | 105–140 ms | 1.3–1.9 s |
| `setTree` after one rename | 30–35 ms | 305–365 ms |
| Typical query (median) | 0.4 ms | 4 ms |
| Slowest query (a single letter) | 2 ms | 22–29 ms |
| Saved size (gzipped) | 0.69 MB (0.18–0.21 MB) | 6.4–6.5 MB (1.7–2.0 MB) |
| Heap | 9–13 MB | 76–103 MB |
| `loadSearchIndex` | 85–155 ms | 1.1–1.6 s |

## Same-person matching across trees

`findMatches({ trees, now, notSame, links })` returns people who may be the same person in two
different trees (docs/architecture/search-and-matching.md §3.1). It never merges anything.

1. Blocking: any given-name key with a family-name key, the father's given-name key, or a birth
   decade. Two loose keys (consonants, Metaphone) are never combined, and a block that would
   compare more than 20,000 pairs is skipped.
2. Hard rejections: both sexes known and different, one born more than a year after the other
   died, the pair was marked "not the same", or linking would make someone their own ancestor or
   put two people of one tree in one class (`createLinkClasses` in `@tawi/domain`).
3. Score: the log₂ weights of the table in §3.1. Missing data scores 0.
4. Bands: 12 or more "likely", 7 or more "could"; 9 or more when either person may be living.
5. Each candidate carries `explanation` (best four agreeing features) and `cautions`, in plain words.

Placeholders ("Unknown father") are never candidates. `links` lists pairs already in effect: they
are not suggested again, and a parent, partner or child already linked adds 4 to its neighbours.
`compareTwo` scores two chosen people for the compare card. `bench/matching.perf.ts` times 20,000
people.
