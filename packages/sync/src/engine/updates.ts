/** What the structs of a Yjs update claim, which only this package can read (crypto-design §6.2). */
import * as Y from 'yjs'

/** The client ids an update carries structs of, each with the first clock it carries. */
export const structClients = (update: Uint8Array): Map<number, number> =>
  firstClocks(Y.decodeUpdate(update).structs)

const firstClocks = (
  structs: ReturnType<typeof Y.decodeUpdate>['structs'],
): Map<number, number> => {
  const first = new Map<number, number>()
  for (const struct of structs) {
    if (struct instanceof Y.Skip) continue
    const { client, clock } = struct.id
    const known = first.get(client)
    if (known === undefined || clock < known) first.set(client, clock)
  }
  return first
}

const pendingClients = (doc: Y.Doc): Set<number> => {
  const pending = doc.store.pendingStructs
  // Yjs keeps what it cannot apply yet in the V2 encoding.
  return new Set(pending ? firstClocks(Y.decodeUpdateV2(pending.update).structs).keys() : [])
}

/** The ids an update starts: from clock 0, and the document holds nothing under them. */
export const startingClientIds = (doc: Y.Doc, update: Uint8Array): number[] => {
  const pending = pendingClients(doc)
  return [...structClients(update)]
    .filter(
      ([client, clock]) =>
        clock === 0 && Y.getState(doc.store, client) === 0 && !pending.has(client),
    )
    .map(([client]) => client)
}
