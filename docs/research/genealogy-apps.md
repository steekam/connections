# What other family-tree products taught us

Desk research from November and December 2026: about 25 products, none tested by hand. Prices are left out because they change. The long notes, with a source for each claim, are in git history (`docs/research/competitors.md` and `docs/product/genealogy-apps-research.md`, before 2026-12-22).

## Where Tawi stands

- **We found no product that combines** a shareable end-to-end encrypted tree, polygamous households, elders as real users and a couple's relation check.
- **Every serious tool can store several spouses; the display fails them.** Charts pick one "preferred" spouse and hide the rest. None treats a wife and her children as a named, equal house. Small African apps (Kins, AfriX) claim polygamy support, without independent reviews.
- **Finders elsewhere** search one big server-side tree or one file, and FamilySearch shows only the shortest path. Geni and Gramps list several.
- **Precedents for the couple check:** Iceland's Íslendingabók app (two phones, one answer, from a national database) and Dor Yeshorim (a verdict first, no detail about either person).
- **Elder-friendly products** (Remento, StoryWorth) collect stories by link, with no app. None has a tree. "Ask for their side" borrows this.

## Ideas not built yet, most useful first

1. **Consistency checks**, each one switchable off, using the widest reading of a date range: a child born after the mother died, a parent too young, alive past 110. Apply "children spread over many years" per mother, never per father.
2. **One accepted value per fact, with every source kept.** The usual source is a person: "Grandma Wanjiru said, 3 March 2026". Simpler and more honest than a citation model.
3. **Merging duplicates inside a family:** side by side, choose per field, keep both records' relations, allow undo. FamilySearch's merge drops relations, which is its worst trap. Let the keeper mark people who must survive any merge, and remember "not the same person".
4. **"Other" relationship with free text**, for a child raised by a grandmother or given to a co-wife, levirate unions and godparents.
5. An optional reason when a relationship type changes ("why did biological become adopted?").
6. **Import as proposals**, with a list of anything not understood. Silent loss on import is a common complaint.
7. A first-names-only view for funeral programmes and reunion posters.
8. The keeper's own flags on people: "check with Grandma".
9. Later: event roles (who attended, who paid dowry), praise names, and an elder's "confirmed by Mzee Kamau" label that carries no extra power.

## GEDCOM, when we build export

Export GEDCOM 7 with a 5.5.1 fallback, on the phone. Skip GEDCOM X: few tools read it. Check these points against the spec first.

- One union → one `FAM`, so houses survive. Keep house order through the order of `FAMS` links. Never add a "preferred spouse".
- `PEDI` (`BIRTH`, `ADOPTED`, `FOSTER`, `OTHER` + `PHRASE`) covers both parents at once, while our links are typed per parent. Split the child into two families, or use `ADOP` with `HUSB`, `WIFE` or `BOTH`. There is no code for step or guardian: use `OTHER` + `PHRASE`.
- Dates: `ABT`, `CAL`, `EST`, `BEF`, `AFT`, `BET … AND`, `FROM … TO`, and `PHRASE` for the words as spoken. Ethiopian and Hijri dates need converting, with the original in `PHRASE`.
- Placeholders and rank need extension tags. Never auto-merge two placeholders on import.
- `RESN` marks private records. GEDZIP carries photos.
- Unknown counts as living. Infer death only from the person's own dates: webtrees once exposed living children because of a wrong date on a parent.

## Do not copy

A world tree that strangers edit; hints taken from other people's trees; size limits; DNA; public clan directories; whole-tree duplicate scans (slow, even on a desktop); researcher jargon; sync that depends on another company's API; rewriting elders' words; unexplained "verified" claims.

## Open questions

1. Should "other" relationships offer a short list of customary types, or free text only? A list needs people from each community.
2. Which age limits fit these families?
3. Should an export include living people? We suggest yes for the keeper's own copy, no for anything shared outside the family.
