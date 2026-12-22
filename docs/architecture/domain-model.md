# Domain model: the choices behind the code

The types are in `packages/domain/src`. This file keeps the reasons and the rules that span files. Section numbers are fixed, because code comments cite them.

## 1. Main choices

1. **A union joins exactly two people.** A polygamous household is several unions that share one partner, with an optional rank. This keeps half-sibling logic simple and matches GEDCOM, which has one `FAM` per couple. Rank is recorded only if the family uses it, and never changes how a house is drawn.
2. **A child has one parent link per parent**, each with its own type. A child may have none, one, two or more links; at most two are biological. `unionId` groups a household's children by mother.
3. **A tree is one shared document, not one record.** People, unions and parent links are separate records, so relatives who edit at the same time rarely touch the same one.
4. **Two offline edits can merge into a state that breaks a rule** (three biological parents, a loop). So there are **hard rules**, which the command refuses (`rules.ts`, `commands.ts`), and **merge checks**, which only show "please review" (`validate.ts`). Nothing is dropped silently. The findings are local, not synced; fixing the data clears them everywhere.
5. **Placeholders** ("unknown father of Ann and Ben") exist so that children who share an unknown parent count as full siblings. The app makes one only when the keeper asks.

## 2. Words

| Word | Meaning |
|---|---|
| Tree | One family's shared document. In truth a graph. The app says "your family" |
| Union | Marriage (civil, religious, customary), living together, engagement or unknown |
| Parent link | "X is Y's parent": biological, adopted, step, foster, guardian or unknown |
| Suggestion | A proposed set of changes waiting for an editor |
| Same-person link | "Person P in tree A and person Q in tree B are the same human" |
| Keeper, elder, relative | Kinds of user. The access roles are owner, editor and viewer |

## 3. Values that need explaining

- **Names.** A person has many name records (birth, married, baptismal, nickname, clan…), each an ordered list of parts. Family-first order and patronymic chains differ by culture, so order is a tree setting that a name can override. A maiden name is a part of the birth name; the married name is a second record.
- **Dates.** Every fuzzy date maps to an interval, used for sorting, checking and matching. "About" is ±5 years (a tree setting); "before" and "after" run 30 years and are marked open. `text` keeps the user's words ("the year of the locusts").
- **Living or not.** Unknown counts as living unless born more than 100 years ago.
- **Sources.** "Told by grandmother Njeri, 2026" is an oral source. The types exist; the app has no screen for them yet.

## 4. Suggestion → review → apply

Every change an editor did not make by hand goes through one path (brief 11): a relative's correction, an answer to a form link, a same-person link, a match, an import, and voice one day.

- A suggestion sits in the tree's inbox, not in the tree (data-schema §2.5). Its changes never change; an edit makes a new suggestion that supersedes it.
- `foldInbox` works out the status from the items in order. The first valid review or withdrawal decides. Only an owner's or editor's review counts, only the proposer may withdraw, and an item whose author is not the account that signed it is ignored.
- The editor's phone applies the accepted changes as ordinary commands, so the hard rules hold and the change is signed by the editor.

## 5. Across families

### 5.2 Same-person proposals (brief 9)

- The proposal lives in the proposer's vault. Each tree gets its own suggestion, and the two share no identifier the server can see (crypto-design §8). The proposer must be able to read both trees.
- Each side is approved or rejected on its own. Until a side approves, only the proposer's phone uses the link.
- Each side's reviewer sees a summary of the other person: main name, birth year and parents' names. The proposer sees it first and can trim it, because it copies data from one family into another.
- An approved link holds a sealed reference. Members who cannot read the other tree see only "linked to someone in another family", not which one.

### 5.3 The merged graph

`buildMergedGraph` joins every tree the phone can read into one graph, using links approved in any readable tree and the user's own private links.

- It applies links strongest first and leaves out, and reports, a link that would put two people of one tree into one class or make someone their own ancestor.
- Conflicts, such as two different biological fathers, are kept and flagged.
- Discovery refers to a person by `(treeId, personId)` and writes back only through suggestions.

## 6. Relationship finder

Code: `packages/domain/src/relationship/`. It returns every distinct way two people are related, closest first.

### 6.1 Which links count

| Link | Counts for the name | Counts for shared DNA |
|---|---|---|
| Biological | yes | yes |
| Unknown | yes, "unconfirmed" | yes, flagged |
| Adopted | yes, "(by adoption)" | no |
| Step, foster, guardian | only as step, foster or guardian labels | no |
| Union | only as in-law, by-marriage, step and co-wife labels | no |

### 6.2 Rules that are easy to break

- **Two paths to a common ancestor count only if they share no other person.** This drops ancestors above the closest one, and keeps separate routes such as double cousins.
- **"Half" needs evidence.** The app says half only when both other parents are known and differ. If one is missing it says "(may be half)", because a father nobody recorded does not make children half-siblings.
- An ended union gives "former" in-laws when divorced or annulled, not when widowed.
- The couple check adds up shared DNA over all blood paths, leads with the relationship in words, and lists unconfirmed links separately. It is a family-record result, never medical advice.
- Search depth and the number of paths are capped, because paths multiply when cousins marry.
- The finder returns the sexes and people on the path, not only a label, because many African and Asian systems have different words for a mother's brother and a father's brother. Only the English namer exists; Swahili and Kikuyu ones need native speakers.

### 6.6 Verified behaviour

`packages/domain/test/relationship.test.ts` checks the rules on one family (Kamau with two wives, Wanjiku and Njeri): full and half siblings, half first cousins, uncle by marriage, co-wives, step-mother and step-sister, adoption, and double first cousins. The wording of every label is in `packages/domain/test/golden/kinship-labels.txt`.

## 7. Sharing

- A tree always has at least one owner, and must have two once it is shared. Only owners change membership. Removing a member changes the keys. A role given by an invite is never above the inviter's.
- An account needs at least one way to unlock, and a saved recovery page before it owns a shared tree.
- Deleting a person does not delete a photo, because someone else may be in it.
