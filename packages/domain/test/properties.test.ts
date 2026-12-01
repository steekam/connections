import { Result } from 'effect'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  addParentLink,
  addPerson,
  addUnion,
  changeLinkType,
  createUnion,
  parentLink,
  removeRecord,
  validateTree,
  valuesOf,
  type Person,
  type TreeState,
} from '../src/index'
import { arbEditScript, type EditStep } from '../src/testing'
import { ids, person, tomb, tree, unwrap } from './helpers'

const asOf = new Date('2026-11-28T00:00:00Z')
const POOL = 8

const run = (people: readonly Person[], script: EditStep[]): TreeState => {
  let state = people.reduce((s, p) => unwrap(addPerson(s, p)), tree())
  for (const step of script) {
    const at = (i: number) => people[i]?.id
    const links = valuesOf(state.parentLinks).filter((l) => !l.removed)
    let result
    switch (step.op) {
      case 'link': {
        const [child, parent] = [at(step.child), at(step.parent)]
        if (!child || !parent) continue
        result = addParentLink(
          state,
          parentLink(child, parent, { id: ids.next('parentLink'), type: step.type }),
        )
        break
      }
      case 'union': {
        const [a, b] = [at(step.a), at(step.b)]
        if (!a || !b) continue
        result = addUnion(state, createUnion(a, b, { id: ids.next('union') }))
        break
      }
      case 'unlink': {
        const l = links[step.nth % Math.max(links.length, 1)]
        if (!l) continue
        result = removeRecord(state, 'parentLink', l.id, tomb)
        break
      }
      case 'retype': {
        const l = links[step.nth % Math.max(links.length, 1)]
        if (!l) continue
        result = changeLinkType(state, l.id, step.type)
        break
      }
    }
    if (Result.isSuccess(result)) state = result.success
  }
  return state
}

const people = Array.from({ length: POOL }, (_, i) => person(`P${i}`))

describe('properties of the commands', () => {
  test('random edits never produce a review issue (cycles, extra birth parents, duplicates)', () => {
    fc.assert(
      fc.property(arbEditScript(POOL), (script) => {
        expect(validateTree(run(people, script), { asOf })).toEqual([])
      }),
      { numRuns: 300 },
    )
  })

  test('merging two valid offline edit sessions keeps every record and reports, never throws', () => {
    fc.assert(
      fc.property(arbEditScript(POOL), arbEditScript(POOL), (left, right) => {
        const a = run(people, left)
        const b = run(people, right)
        const merged: TreeState = {
          ...a,
          unions: { ...a.unions, ...b.unions },
          parentLinks: { ...a.parentLinks, ...b.parentLinks },
        }
        const issues = validateTree(merged, { asOf })
        expect(Object.keys(merged.parentLinks).length).toBe(
          Object.keys(a.parentLinks).length + Object.keys(b.parentLinks).length,
        )
        const kinds = new Set(issues.map((i) => i.kind))
        for (const kind of kinds) {
          expect([
            'ancestor-cycle',
            'too-many-biological-parents',
            'duplicate-parent-link',
          ]).toContain(kind)
        }
      }),
      { numRuns: 300 },
    )
  })
})
