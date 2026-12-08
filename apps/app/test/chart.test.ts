import { indexTree, type PersonId, type TreeState } from '@tawi/domain'
import { handBuiltFamilies, polygamousFamily, syntheticTree } from '@tawi/domain/fixtures'
import { describe, expect, test } from 'vitest'
import { neighbour } from '../src/chart/keys'
import { layoutChart } from '../src/chart/layout'
import { chartModel } from '../src/chart/model'
import type { Box, ChartModel, Scene } from '../src/chart/types'
import { openingView, surroundings } from '../src/screens/tree/viewport'

const draw = (
  state: TreeState,
  focusId: PersonId,
  options: { depth?: number; expanded?: PersonId[]; meId?: PersonId; scale?: number } = {},
) => {
  const depth = options.depth ?? 2
  const model = chartModel(state, indexTree(state), {
    focusId,
    up: depth,
    down: depth,
    ...(options.expanded ? { expanded: options.expanded } : {}),
    ...(options.meId ? { meId: options.meId } : {}),
  })
  return { model, scene: layoutChart(model, { scale: options.scale ?? 1 }) }
}

const poly = polygamousFamily()
const id = (label: string) => poly.people[label]!

const named = (model: ChartModel, scene: Scene) => {
  const names = new Map(model.people.map((p) => [p.id, p.given]))
  return scene.cards.map((card) => ({ ...card, name: names.get(card.id) ?? '?' }))
}
const cardOf = (model: ChartModel, scene: Scene, name: string) =>
  named(model, scene).find((card) => card.name === name)!

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const collisions = (boxes: Box[]) =>
  boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlaps(a, b)))

describe('a man with three wives', () => {
  const { model, scene } = draw(poly.state, id('ochieng'))
  const card = (name: string) => cardOf(model, scene, name)

  test('every household is drawn, ranked left to right, on one row', () => {
    expect(scene.households.map((h) => h.title)).toEqual([
      'First wife',
      'Second wife',
      'Third wife',
    ])
    const wives = ['Akoth', 'Anyango', 'Awino'].map(card)
    expect(new Set(wives.map((w) => w.y)).size).toBe(1)
    expect(wives.map((w) => w.x)).toEqual(wives.map((w) => w.x).sort((a, b) => a - b))
    expect(card('Ochieng').y).toBeLessThan(wives[0]!.y)
  })

  test("each mother's children stand inside her household, and households do not touch", () => {
    const within = (box: Box, name: string) => {
      const c = card(name)
      return c.x >= box.x && c.x + c.width <= box.x + box.width && c.y >= box.y
    }
    const [first, second, third] = scene.households
    for (const name of ['Otieno', 'Atieno', 'Odhiambo', 'Brian']) {
      expect(within(first!, name), name).toBe(true)
    }
    for (const name of ['Omondi', 'Achieng', 'Owino', 'Akinyi']) {
      expect(within(second!, name), name).toBe(true)
    }
    for (const name of ['Ouma', 'Adongo', 'Okoth']) expect(within(third!, name), name).toBe(true)
    expect(collisions(scene.households)).toEqual([])
  })

  test('every household is one column, eldest first, under a house label', () => {
    expect(scene.households.map((h) => `${h.label} ${h.mother}`)).toEqual([
      'First house Akoth',
      'Second house Anyango',
      'Third house Awino',
    ])
    for (const [mother, eldest] of [
      ['Akoth', 'Otieno'],
      ['Anyango', 'Omondi'],
      ['Awino', 'Ouma'],
    ]) {
      expect(card(eldest!).x).toBe(card(mother!).x + 28)
    }
    expect(card('Atieno').x).toBe(card('Otieno').x)
    expect(card('Atieno').y).toBeGreaterThan(card('Brian').y)
  })

  test('a family name shows only when it is not the household’s', () => {
    const rest = (name: string) => model.people.find((p) => p.given === name)!.rest
    expect(rest('Otieno')).toBe('')
    expect(rest('Brian')).toBe('Otieno')
    expect(rest('Awino')).toBe('baptised Mary')
  })

  test('generations are named for the person in focus', () => {
    const view = draw(poly.state, id('otieno'), { meId: id('otieno') })
    expect(
      view.scene.labels.filter((l) => l.kind === 'generation').map((l) => l.lines.join(' ')),
    ).toEqual(expect.arrayContaining(['Parents', 'Your generation', 'Children']))
  })

  test('brothers and sisters are in birth order', () => {
    const ys = ['Omondi', 'Achieng', 'Owino', 'Akinyi'].map((name) => card(name).y)
    expect(ys).toEqual([...ys].sort((a, b) => a - b))
  })

  test("a co-wife sees the other households as fully as her husband's own view", () => {
    const view = draw(poly.state, id('anyango'))
    expect(view.scene.households).toHaveLength(3)
    expect(view.model.people.map((p) => p.given)).toContain('Okoth')
    expect(view.model.people.map((p) => p.given)).toContain('Atieno')
  })

  test("a co-wife's grandchild can be opened", () => {
    const before = draw(poly.state, id('anyango'))
    const otieno = before.model.people.find((p) => p.given === 'Otieno')!
    expect(otieno.more).toBe('1 child')
    const after = draw(poly.state, id('anyango'), { expanded: [id('otieno')] })
    expect(after.model.people.map((p) => p.given)).toContain('Brian')
    expect(after.model.people.find((p) => p.given === 'Otieno')!.more).toBeUndefined()
  })

  test('each marriage has a diamond above its own house', () => {
    expect(scene.knots).toHaveLength(scene.households.length + 1)
    for (const house of scene.households) {
      const knot = scene.knots.find((k) => k.familyId === house.familyId)!
      expect(knot.x).toBeGreaterThan(house.x)
      expect(knot.x).toBeLessThan(house.x + house.width)
      expect(knot.y).toBeLessThan(house.y)
      expect(knot.y).toBeGreaterThan(card('Ochieng').y + card('Ochieng').height)
    }
  })

  test("a branch is one person's line: no brothers, sisters or other wives", () => {
    const model = chartModel(poly.state, indexTree(poly.state), {
      focusId: id('otieno'),
      up: 2,
      down: 3,
      branch: true,
    })
    const names = model.people.map((p) => p.given)
    for (const name of ['Otieno', 'Ochieng', 'Akoth', 'Adhiambo', 'Brian']) {
      expect(names).toContain(name)
    }
    for (const name of ['Atieno', 'Anyango', 'Awino', 'Omondi']) expect(names).not.toContain(name)
    expect(model.people.find((p) => p.given === 'Ochieng')!.more).toBeDefined()
  })

  test('arrow keys follow the family', () => {
    const go = (from: string, ...keys: ('up' | 'down' | 'left' | 'right')[]) => {
      const names = new Map(model.people.map((p) => [p.id, p.given]))
      let at = card(from).id
      for (const key of keys) at = neighbour(model, scene, at, key) ?? at
      return names.get(at)
    }
    expect(go('Ochieng', 'down')).toBe('Akoth')
    expect(go('Akoth', 'right')).toBe('Anyango')
    expect(go('Anyango', 'up')).toBe('Ochieng')
    expect(go('Anyango', 'down', 'down')).toBe('Achieng')
    expect(go('Achieng', 'up', 'up')).toBe('Anyango')
    expect(go('Otieno', 'down')).toBe('Brian')
    expect(go('Brian', 'up')).toBe('Otieno')
    expect(go('Brian', 'down')).toBe('Atieno')
  })

  test('the focus card is wholly on screen at first, at every writing size', () => {
    for (const scale of [1, 1.2, 1.4]) {
      for (const label of ['otieno', 'ochieng', 'okoth']) {
        const chart = draw(poly.state, id(label), { scale })
        const size = { width: 390, height: 440 }
        const view = openingView(
          chart.scene,
          size,
          surroundings(chart.scene, chart.model, id(label)),
        )
        const focus = chart.scene.cards.find((c) => c.id === id(label))!
        expect(focus.x * view.k + view.x).toBeGreaterThanOrEqual(0)
        expect((focus.x + focus.width) * view.k + view.x).toBeLessThanOrEqual(size.width)
        expect(focus.y * view.k + view.y).toBeGreaterThanOrEqual(0)
        expect((focus.y + focus.height) * view.k + view.y).toBeLessThanOrEqual(size.height)
      }
    }
  })
})

test('the phone opening view keeps the mother who heads the house fully in sight', () => {
  for (const scale of [1]) {
    const chart = draw(poly.state, id('otieno'), { scale })
    const size = { width: 390, height: 440 }
    const around = surroundings(chart.scene, chart.model, id('otieno'))
    const view = openingView(chart.scene, size, around)
    expect(around.above).toBeDefined()
    const mother = around.above!
    expect(mother.x * view.k + view.x).toBeGreaterThanOrEqual(0)
    expect((mother.x + mother.width) * view.k + view.x).toBeLessThanOrEqual(size.width)
  }
})

test('how a child joined the family is drawn and written', () => {
  const family = handBuiltFamilies.adoption()
  const { model, scene } = draw(family.state, family.people['akinyi']!)
  expect(model.people.find((p) => p.id === family.people['akinyi'])!.tag).toBe('Adopted')
  const ties = scene.lines.filter((line) => line.kind === 'child').map((line) => line.tie)
  expect(ties).toContain('dashed')
  expect(ties).toContain('solid')
})

/** Every card and "more" button, which must never lie on top of one another. */
const surfaces = (scene: Scene): Box[] => [
  ...scene.cards,
  ...scene.cards.flatMap((card) => (card.moreBox ? [card.moreBox] : [])),
]

describe('layouts of ten families', () => {
  const families = {
    ...handBuiltFamilies,
    ...Object.fromEntries(
      [1, 2, 3, 4].map((seed) => [
        `synthetic ${seed}`,
        () => syntheticTree({ persons: 60, seed, polygamyRate: 0.3 }),
      ]),
    ),
  }

  test.each(Object.entries(families))('%s', (_, make) => {
    const { state, people } = make()
    const focusId = (Object.values(people)[0] ?? Object.keys(state.persons)[0]) as PersonId
    const { model, scene } = draw(state, focusId, { depth: 3 })
    expect(collisions(surfaces(scene))).toEqual([])
    const rows = named(model, scene)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((card) => `${card.name} ${card.x},${card.y}`)
    expect(rows).toMatchSnapshot()
  })
})

test('five thousand people: every neighbourhood tried draws without overlaps', () => {
  const { state } = syntheticTree({ persons: 5000, polygamyRate: 0.2 })
  const index = indexTree(state)
  const ids = Object.keys(state.persons) as PersonId[]
  for (let at = 0; at < ids.length; at += 17) {
    const model = chartModel(state, index, { focusId: ids[at]!, up: 3, down: 3 })
    const scene = layoutChart(model, { scale: 1 })
    expect(collisions(surfaces(scene)), ids[at]).toEqual([])
    expect(scene.cards.filter((c) => c.id).length, ids[at]).toBe(model.people.length)
  }
}, 60_000)
