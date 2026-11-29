import { describe, expect, test } from 'vitest'
import { add, born, join, names, ready, setClan, setUp, sync } from './engine-helpers'

ready()

describe('devices converge', () => {
  test('two devices see each other, offline edits and reconnection included', async () => {
    const world = await setUp()
    const { server, owner } = world
    const editor = await join(world, 'editor')
    const akoth = add(owner, 'Akoth')
    await sync(server, owner, editor)
    expect(names(editor.state())).toEqual(['Akoth'])

    editor.disconnect()
    setClan(editor, akoth, 'Kakello')
    add(editor, 'Anyango', true)
    await editor.replica.flush()
    add(owner, 'Otieno')
    await owner.flush()
    await server.settle()
    await sync(server, editor, owner)

    expect(names(owner.state())).toEqual(['Akoth', 'Anyango', 'Otieno'])
    expect(owner.state()).toEqual(editor.state())
    expect(owner.state().persons[akoth]!.facts).toEqual({ clan: 'Kakello' })
    expect(owner.replica.outbox()).toEqual([])
    expect([...owner.replica.warnings(), ...editor.replica.warnings()]).toEqual([])
    expect([...owner.replica.quarantine(), ...editor.replica.quarantine()]).toEqual([])
  })

  test('a living person’s dates reach only those with details access', async () => {
    const world = await setUp()
    const { server, owner } = world
    const editor = await join(world, 'editor')
    const viewer = await join(world, 'viewer')
    const anyango = add(owner, 'Anyango', true)
    born(owner, anyango, 1990)
    await sync(server, owner, editor, viewer)

    expect(Object.values(editor.state().persons[anyango]!.events)).toHaveLength(1)
    expect(viewer.state().persons[anyango]!.events).toEqual({})
    expect(viewer.replica.docs.details).toBeUndefined()
    expect(server.envelopes.map((e) => e.kind).sort()).toEqual(['details-update', 'update'])
    expect(viewer.replica.quarantine()).toEqual([])
  })
})
