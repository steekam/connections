import { useNavigate } from '@solidjs/router'
import { personDetails, removeRecord, tombstone, type PersonId } from '@tawi/domain'
import { createMemo, For, onSettled, Show } from 'solid-js'
import { lifeYears, momentLine } from '../data/format'
import { openIssues, peopleInIssue, relativeGroups } from '../data/relatives'
import { nameOf, relationToMe, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import { change, setMe, stamp, visit, type Family } from '../state/family'
import { PersonAvatar } from '../ui/avatar'
import { Button } from '../ui/button'
import { List, ListRow } from '../ui/list'
import type { MenuAction } from '../ui/menu'
import { WithPerson } from './guards'
import { PersonRow, toneOf } from './person-row'
import { ReviewCard } from './review-card'

const facts = (family: Family, id: PersonId): string[] => {
  const person = family.state.persons[id]!
  const details = personDetails(family.state, id)
  const status =
    person.lifeStatus === 'living'
      ? 'Living'
      : person.lifeStatus === 'deceased' && !details.death.date && !details.death.place
        ? 'Has died'
        : ''
  const otherNames = Object.entries(person.names)
    .filter(([nameId]) => nameId !== person.primaryNameId)
    .map(([, name]) => name.parts.map((p) => p.value).join(' '))
  return [
    momentLine('Born', details.birth),
    momentLine('Died', details.death),
    status,
    person.facts['clan'] ? `Clan: ${person.facts['clan']}` : '',
    otherNames.length > 0 ? `Also called ${otherNames.join(', ')}` : '',
  ].filter(Boolean)
}

const toldBy = (family: Family, id: PersonId): string[] =>
  family.state.persons[id]!.citations.flatMap((citation) => {
    const source = family.state.sources[citation.sourceId]
    return source ? [source.title] : []
  })

const PersonScreen = (props: { id: PersonId; family: Family }) => {
  const navigate = useNavigate()
  const state = () => props.family.state
  const base = () => `/family/person/${props.id}`
  const name = () => shortName(state(), props.id)
  const groups = createMemo(() => relativeGroups(props.family, props.id))
  const issues = createMemo(() =>
    openIssues(props.family).filter((issue) =>
      peopleInIssue(props.family, issue).includes(props.id),
    ),
  )
  const notes = () => personDetails(state(), props.id).notes
  const tie = () => relationToMe(props.family.index, props.family.device.meId, props.id)

  onSettled(() => visit(props.id))

  const remove = () => {
    const full = nameOf(state(), props.id)
    const { createdBy, createdAt } = stamp()
    navigate('/family/list', { replace: true })
    change(`Removed ${full} from this family.`, (s) =>
      removeRecord(s, 'person', props.id, tombstone(createdBy, createdAt)),
    )
  }

  const menu = (): MenuAction[] => [
    { label: 'Change family links', href: `${base()}/links` },
    { label: 'Link to someone already here', href: `${base()}/relationship` },
    { label: 'Show in the list', href: `/family/list/${props.id}` },
    ...(props.family.device.meId === props.id
      ? []
      : [{ label: 'This is me', onSelect: () => setMe(props.id) }]),
    { label: 'Is this the same person as someone else?', href: '/connections/matches/sample' },
    { label: 'Remove from this family', onSelect: remove },
  ]

  return (
    <Screen
      title={nameOf(state(), props.id)}
      crumbs={[state().meta.title]}
      parent="/family/list"
      tab="family"
      menu={menu()}
      summary={
        <Show when={tie() || lifeYears(personDetails(state(), props.id))}>
          <p class="summary">
            {[tie(), lifeYears(personDetails(state(), props.id))].filter(Boolean).join(' · ')}
          </p>
        </Show>
      }
      actions={
        <>
          <Button block href={`${base()}/add-relative`}>
            Add a relative
          </Button>
          <Button variant="quiet" href={`${base()}/edit`}>
            Change details
          </Button>
        </>
      }
    >
      <div class="portrait">
        <PersonAvatar
          name={nameOf(state(), props.id)}
          tone={toneOf(props.family, props.id)}
          large
        />
        <ul class="facts">
          <For each={facts(props.family, props.id)} fallback={<li>No dates or places yet.</li>}>
            {(fact) => <li>{fact}</li>}
          </For>
        </ul>
      </div>

      <Show when={issues().length > 0}>
        <section class="section" aria-labelledby="check-title">
          <h2 id="check-title">Please check</h2>
          <ul class="check-list">
            <For each={issues()}>
              {(issue) => <ReviewCard family={props.family} issue={issue} current={props.id} />}
            </For>
          </ul>
        </section>
      </Show>

      <For each={groups()}>
        {(group) => (
          <section class="section" aria-label={group.title}>
            <h2>{group.title}</h2>
            <List>
              <For each={group.people}>
                {(relation) => (
                  <PersonRow family={props.family} id={relation.id} relation={relation} />
                )}
              </For>
            </List>
          </section>
        )}
      </For>

      <section class="section" aria-label="Notes">
        <h2>Notes</h2>
        <Show when={notes().length > 0}>
          <List>
            <For each={notes()}>
              {(note) => (
                <ListRow
                  href={`${base()}/note/${note.id}`}
                  title={note.body}
                  detail="Change this note"
                />
              )}
            </For>
          </List>
        </Show>
        <Button variant="secondary" block href={`${base()}/note`}>
          Add a note about {name()}
        </Button>
      </section>

      <Show when={toldBy(props.family, props.id).length > 0}>
        <p class="note">Told by {toldBy(props.family, props.id).join(', ')}</p>
      </Show>
    </Screen>
  )
}

export const PersonPage = () => (
  <WithPerson>{(id, family) => <PersonScreen id={id} family={family()} />}</WithPerson>
)
