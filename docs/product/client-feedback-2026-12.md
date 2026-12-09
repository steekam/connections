# Client feedback and roadmap ideas, December 2026

Notes from the client who will use Tawi with his own family. Status is against the code on 2026-12-05.

| # | Idea | Status today | Proposed next step |
|---|---|---|---|
| 1 | Data integrity: when sources disagree on an attribute, one value is authoritative | Partly. `packages/domain/src/validate.ts` reports "please review" cards; nothing records which value is accepted or who said it | Design: each fact keeps its sources and one accepted value; a disagreement shows both, the keeper picks, the choice is reversible |
| 2 | Templates that collect data from relatives | Built for one person's side: a link, no account, sealed answers, review. A viewer "suggest changes" role is not built | A short form for one person or house that a relative fills in; answers arrive in the keeper's review inbox as proposals, never straight into the tree |
| 3 | Share from one person, with a template to add or submit data | Built for one person's side: a link, no account, sealed answers, review | A "send a form about this person" link. It carries only a public key, so a relative can submit sealed answers and read nothing. Fits the end-to-end rule |
| 4 | View a sub-tree: zoom in on one branch to filter out the noise | Partly. The tree already opens on the focus person with their close family, and has "Show the whole tree" | A "Focus on this branch" action on any person: show only their descendants, their ancestors, or their house, with a one-tap way back to everything. It is a view filter only. No sharing, no keys, and the record is unchanged. Small to medium |
| 5 | Paste text, extract people and relations, propose additions | Not built | A "paste what they told you" screen that proposes people and links for review, with the text parsed on the phone. A cloud language model would break the privacy promise unless the keeper opts in per use |
| 6 | Validation: a child older than a parent or ancestor is false | Built in part. Review cards for implausible ages and minimum parent age (10 years), cycles, three birth parents | Extend: warn at entry, before saving; cover grandparents and step links; test the cases the client names |
| 7 | A canvas to add child and sibling nodes directly | Research and prototype under way at `/lab/canvas` (not linked) | Decide after the prototype verdict in `docs/research/canvas-editing.md` |
| 8 | Entity resolution, so nodes cannot be duplicated, merged wrongly or "poisoned" | Cross-family matching built (approval in both trees, disputed state, "not the same person" memory). Duplicates inside one tree are flagged for review | Make it a rule for everything above: data from forms or pasted text arrives as proposals with a source, is matched against existing people first, merges are reversible, and nothing writes itself into the tree |

Order I would take: 6 (small), 8 (principle, applies to all), 1, then 4 (a view filter, small), then 2 and 3 together, then 5; 7 after its research.

Update, 2026-12-09: items 4 and 7 are built on the tree. The canvas prototypes, with the research note,
are kept in the local tags `archive/canvas-v2` and `archive/canvas-editing`.

Update, 2026-12-10: items 2 and 3 are built for one person's side, behind `TAWI_ASK_THEIR_SIDE`
until the release. A keeper sends a link about a person, the relative answers with no account, and
the answers are sealed on the relative's phone before they are sent. Item 8's rule holds: answers
arrive as suggestions, and a typed name never links to an existing person automatically.
