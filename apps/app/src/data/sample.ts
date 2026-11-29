// Static sample data for the shell, from docs/brand/brand-board.html. All names are invented.
// WP-12 replaces it with the decrypted tree document.

export type SamplePerson = {
  id: string
  name: string
  relation: string
  tone: 'saffron' | 'mist' | 'leaf'
}

export const family = {
  treeId: 'sample',
  name: 'Kamau’s family',
  people: 48,
  sharedWith: 6,
  lastChange: 'changed today',
}

export const recoveryKitSaved = false

export const suggestion = { from: 'Brian', count: 2 }

export const continueWith = { id: 'njoroge', name: 'Njoroge', relation: 'your father' }

export const recentPeople: SamplePerson[] = [
  { id: 'wanjiku', name: 'Wanjiku', relation: 'your mother', tone: 'saffron' },
  { id: 'nyokabi', name: 'Nyokabi', relation: 'your sister', tone: 'mist' },
  { id: 'mwangi', name: 'Mwangi', relation: 'your half-brother', tone: 'leaf' },
  { id: 'njeri', name: 'Njeri', relation: 'your daughter', tone: 'mist' },
]

export const personName = (id: string | undefined): string =>
  [...recentPeople, continueWith].find((person) => person.id === id)?.name ?? 'This person'
