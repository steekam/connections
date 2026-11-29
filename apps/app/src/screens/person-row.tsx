import { personDetails, type PersonId } from '@tawi/domain'
import { lifeYears } from '../data/format'
import type { Relation } from '../data/relatives'
import { nameOf, relationToMe } from '../data/words'
import type { Family } from '../state/family'
import { PersonAvatar, type PersonAvatarProps } from '../ui/avatar'
import { ListRow } from '../ui/list'

export const toneOf = (family: Family, id: PersonId): PersonAvatarProps['tone'] => {
  if (id === family.device.meId) return 'saffron'
  return family.state.persons[id]?.sex === 'female' ? 'leaf' : 'mist'
}

/** "your grandmother · about 1928 – 2004" */
export const personLine = (family: Family, id: PersonId, relation?: Relation): string => {
  const tie = relationToMe(family.index, family.device.meId, id)
  return [
    relation?.keepRole ? relation.role : '',
    tie || (relation?.keepRole ? '' : (relation?.role ?? '')),
    lifeYears(personDetails(family.state, id)),
  ]
    .filter(Boolean)
    .join(' · ')
}

export const PersonRow = (props: {
  family: Family
  id: PersonId
  relation?: Relation
  /** Where the row goes; the person's page unless said otherwise. */
  href?: string
}) => (
  <ListRow
    href={props.href ?? `/family/person/${props.id}`}
    title={nameOf(props.family.state, props.id)}
    detail={personLine(props.family, props.id, props.relation) || undefined}
    leading={
      <PersonAvatar
        name={nameOf(props.family.state, props.id)}
        tone={toneOf(props.family, props.id)}
      />
    }
  />
)
