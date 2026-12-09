import {
  addChildOf,
  addParentOf,
  addPartnership,
  addPerson,
  createPerson,
  emptyTree,
  indexTree,
  newId,
  randomIds,
  type PersonId,
  type Sex,
  type TreeState,
} from '@tawi/domain'
import { Result } from 'effect'
import { describe, expect, it } from 'vitest'
import { guideStep } from '../src/chart/guide'

const someone = (given: string, sex: Sex) =>
  createPerson({
    names: [{ parts: [{ type: 'given', value: given }], kind: 'birth' }],
    sex,
    createdBy: newId('account'),
    createdAt: new Date().toISOString(),
  })

const ok = (result: Result.Result<TreeState, unknown>) => Result.getOrThrow(result)

const wife = (state: TreeState, husband: PersonId, given: string, rank: number) => {
  const person = someone(given, 'female')
  const union = { id: newId('union'), kind: 'marriage-customary', status: 'unknown' } as const
  return { id: person.id, state: ok(addPartnership(state, husband, person, union, rank)) }
}

const child = (state: TreeState, father: PersonId, mother: PersonId, given: string) =>
  ok(
    addChildOf(
      state,
      father,
      { child: someone(given, 'unknown'), type: 'biological', otherParentId: mother },
      randomIds,
    ),
  )

describe('the hint for a first family', () => {
  it('asks for parents, then wives, then each house’s children', () => {
    const me = someone('Wanjiru', 'female')
    const father = someone('Kamau', 'male')
    const step = (state: TreeState) => guideStep(state, indexTree(state), me.id)
    let state = ok(addPerson(emptyTree('Family'), me))
    expect(step(state)).toBe('parents')

    state = ok(addParentOf(state, me.id, { parent: father, type: 'biological' }, randomIds))
    expect(step(state)).toBe('parents')

    const njeri = someone('Njeri', 'female')
    state = ok(
      addParentOf(
        state,
        me.id,
        { parent: njeri, type: 'biological', coupleWith: father.id },
        randomIds,
      ),
    )
    expect(step(state)).toBe('wives')

    const wambui = wife(state, father.id, 'Wambui', 2)
    state = wambui.state
    expect(step(state)).toBe('children')

    state = child(state, father.id, njeri.id, 'Otieno')
    expect(step(state)).toBe('children')
    state = child(state, father.id, wambui.id, 'Achieng')
    expect(step(state)).toBeUndefined()
  })
})
