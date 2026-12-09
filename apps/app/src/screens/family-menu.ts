import { mayChange } from '../state/family'

/** The family screens' header menu. Only what works today: sharing, and a backup of the record. */
export const familyMenu = () => [
  ...(mayChange() ? [{ label: 'Share this tree', href: '/family/share' }] : []),
  { label: 'Save a backup', href: '/me/export' },
]
