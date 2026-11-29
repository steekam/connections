import type { CoupleCheck, PersonId, RelationshipReport, TreeId, TreeState } from '@tawi/domain'
import type { SearchHit } from '@tawi/search'

export type Question =
  | { kind: 'search'; query: string; limit: number }
  | { kind: 'relations'; a: PersonId; b: PersonId }
  | { kind: 'couple'; a: PersonId; b: PersonId }
  /** What each of `ids` is to the person holding the phone. */
  | { kind: 'ties'; meId: PersonId; ids: PersonId[] }

export type Answers = {
  search: SearchHit[]
  relations: RelationshipReport
  couple: CoupleCheck
  ties: Record<PersonId, string>
}

export type Answer = Answers[Question['kind']]

export type Request =
  | { type: 'tree'; treeId: TreeId; state: TreeState }
  | { type: 'question'; id: number; question: Question }

export type Reply = { id: number; answer: Answer }
