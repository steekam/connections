import {
  newAgeIssues,
  personDetails,
  type PersonId,
  type ReviewIssue,
  type Step,
  type TreeState,
} from '@tawi/domain'
import { findTwins } from '../data/duplicates'
import { lifeYears } from '../data/format'
import { nameOf } from '../data/words'
import { ask } from '../finder/client'
import { Result } from 'effect'
import { currentState, family } from '../state/family'

export type Twin = { id: PersonId; name: string; detail: string }

/** What the form shows between Save and the write. */
export type View = {
  twin?: Twin
  issues: ReviewIssue[]
  /** Carries on after "No, different person": asks again, without that person. */
  again?: () => void
  /** Carries on after "Save anyway". */
  save?: () => void
}

const SEARCH_LIMIT = 8

/** The first question a change raises: a person who may already be there, then age problems. */
const checkChange = async (
  before: TreeState,
  after: TreeState,
  different: ReadonlySet<PersonId>,
): Promise<{ twin?: Twin; issues: ReviewIssue[] }> => {
  const open = family()
  const twins = open
    ? (
        await findTwins(before, after, (query) =>
          ask(open, { kind: 'search', query, limit: SEARCH_LIMIT }),
        )
      ).filter((found) => !different.has(found.existingId))
    : []
  const [first] = twins
  if (first) {
    return {
      twin: {
        id: first.existingId,
        name: nameOf(before, first.existingId),
        detail: lifeYears(personDetails(before, first.existingId)),
      },
      issues: [],
    }
  }
  return { issues: newAgeIssues(before, after) }
}

/** Tries the step on a copy, then writes with `save` or hands the form a card to show. */
export const check = async (
  step: Step,
  save: () => void,
  show: (view: View) => void,
  different: Set<PersonId>,
): Promise<void> => {
  const before = currentState()
  const tried = step(before)
  show({ issues: [] })
  // A refused step goes on, so its own reason shows.
  if (Result.isFailure(tried)) return save()
  const found = await checkChange(before, tried.success, different)
  if (found.twin) {
    const existing = found.twin.id
    return show({
      twin: found.twin,
      issues: [],
      again: () => {
        different.add(existing)
        void check(step, save, show, different)
      },
    })
  }
  if (found.issues.length > 0) return show({ issues: found.issues, save })
  save()
}
