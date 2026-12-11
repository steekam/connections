import { personDetails, type PersonId } from '@tawi/domain'
import { tieToMe } from '../finder/client'
import { lifeYears } from '../data/format'
import type { Relation } from '../data/relatives'
import { nameOf } from '../data/words'
import { RowPhoto } from '../photos/row-photo'
import type { Family } from '../state/family'
import { ListRow } from '../ui/list'

/** "your grandmother · about 1928 – 2004" */
export const personLine = (family: Family, id: PersonId, relation?: Relation): string => {
  const tie = tieToMe(family, id)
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
    trailing={<RowPhoto state={props.family.state} id={props.id} />}
  />
)
