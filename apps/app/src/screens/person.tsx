import { useNavigate } from '@solidjs/router'
import {
  isPresumedLiving,
  personDetails,
  removeRecord,
  tombstone,
  type PersonId,
} from '@tawi/domain'
import { createMemo, Errored, For, lazy, Loading, onSettled, Show } from 'solid-js'
import { ASK_THEIR_SIDE, PHOTOS } from '../config'
import { tieToMe } from '../finder/client'
import { momentLine } from '../data/format'
import { openIssues, peopleInIssue, relativeGroups } from '../data/relatives'
import { nameOf, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import { change, mayChange, setMe, stamp, visit, type Family } from '../state/family'
import { settings } from '../state/settings'
import { Button } from '../ui/button'
import { List, ListRow } from '../ui/list'
import type { MenuAction } from '../ui/menu'
import { WithPerson } from './guards'
import { PersonRow } from './person-row'
import { AddRelativeButton } from './relative-choices'
import { ReviewCard } from './review-card'

const OtherFamilies = lazy(() => import('./cross/person-links'))
const AskTheirSide = lazy(() => import('./sharing/ask-their-side'))
const PersonPhoto = lazy(() => import('./photo/person-photo'))

const facts = (family: Family, id: PersonId): string[] => {
  const person = family.state.persons[id]!
  const details = personDetails(family.state, id)
  const status =
    person.lifeStatus === 'living'
      ? 'Living'
      : person.lifeStatus === 'deceased' && !details.death.date && !details.death.place
        ? 'Deceased'
        : ''
  const otherNames = Object.entries(person.names)
    .filter(([nameId]) => nameId !== person.primaryNameId)
    .map(([, name]) => name.parts.map((p) => p.value).join(' '))
  // A viewer is never sent a living person's dates, so their absence says nothing.
  const withheld = !mayChange() && isPresumedLiving(person, new Date(), family.state.meta.settings)
  return [
    momentLine('Born', details.birth),
    momentLine('Died', details.death),
    status,
    person.facts['clan'] ? `Clan: ${person.facts['clan']}` : '',
    otherNames.length > 0 ? `Also called ${otherNames.join(', ')}` : '',
    withheld ? 'Only people who can make changes see a living relative’s dates.' : '',
  ].filter(Boolean)
}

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
  const toldBy = () => personDetails(state(), props.id).sources.map((source) => source.title)
  const tie = () => tieToMe(props.family, props.id)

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
    ...(mayChange() ? [{ label: 'Change family links', href: `${base()}/links` }] : []),
    { label: 'Show in the list', href: `/family/list/${props.id}` },
    { label: 'Show in the tree', href: `/family/tree/${props.id}` },
    ...(props.family.device.meId === props.id
      ? []
      : [{ label: 'This is me', onSelect: () => setMe(props.id) }]),
    ...(mayChange() ? [{ label: 'Remove from this family', onSelect: remove }] : []),
  ]

  return (
    <Screen
      title={nameOf(state(), props.id)}
      crumbs={[state().meta.title]}
      parent="/family/list"
      tab="family"
      menu={menu()}
      summary={
        <Show when={tie()}>
          <p class="summary">{tie()}</p>
        </Show>
      }
      actions={
        <Show when={settings().simpleMode && mayChange()}>
          <AddRelativeButton id={props.id} family={props.family} block variant="primary" />
          <Button variant="quiet" href={`${base()}/edit`}>
            Change details
          </Button>
        </Show>
      }
    >
      <Show when={PHOTOS}>
        <Errored fallback={() => null}>
          <Loading>
            <PersonPhoto id={props.id} family={props.family} />
          </Loading>
        </Errored>
      </Show>
      <ul class="facts">
        <For each={facts(props.family, props.id)} fallback={<li>No dates or places yet.</li>}>
          {(fact) => <li>{fact}</li>}
        </For>
      </ul>
      <Show when={!settings().simpleMode && mayChange()}>
        <div class="button-row">
          <AddRelativeButton id={props.id} family={props.family} />
          <Button variant="secondary" href={`${base()}/edit`}>
            Change details
          </Button>
        </div>
      </Show>

      <Show when={issues().length > 0 && mayChange()}>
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

      <Show when={ASK_THEIR_SIDE && mayChange()}>
        <Errored fallback={() => null}>
          <Loading>
            <AskTheirSide id={props.id} name={name()} />
          </Loading>
        </Errored>
      </Show>

      <OtherFamilies id={props.id} />

      <Show when={mayChange() || notes().length > 0}>
        <section class="section" aria-label="Notes">
          <h2>Notes</h2>
          <Show
            when={mayChange()}
            fallback={<For each={notes()}>{(note) => <p>{note.body}</p>}</For>}
          >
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
          </Show>
        </section>
      </Show>

      <Show when={toldBy().length > 0}>
        <p class="note">Told by {toldBy().join(', ')}</p>
      </Show>
    </Screen>
  )
}

export const PersonPage = () => (
  <WithPerson>{(id, family) => <PersonScreen id={id} family={family()} />}</WithPerson>
)
