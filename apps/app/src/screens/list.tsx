/**
 * The simple list view (screens.md, 6): one person at the top, then the family around them.
 * Tapping a row puts that person at the top. Nothing to do but scroll and tap.
 */
import { useParams } from '@solidjs/router'
import { personDetails, valuesOf, type PersonId } from '@tawi/domain'
import { createMemo, For, onSettled, Show } from 'solid-js'
import { lifeYears } from '../data/format'
import { openIssues, relativeGroups } from '../data/relatives'
import { nameOf, relationToMe, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import { ViewSwitch } from '../shell/view-switch'
import { canReadAloud, reading, readScreen, stopReading } from '../state/read-aloud'
import { family as currentFamily, visit, type Family } from '../state/family'
import { settings } from '../state/settings'
import { Button } from '../ui/button'
import { PlusIcon, SpeakerIcon, WarningIcon } from '../ui/icons'
import { List, ListRow } from '../ui/list'
import { WithFamily } from './guards'
import { PersonRow } from './person-row'
import { familyMenu } from './registry'

/** Who the list starts with: the phone's owner, else the first person recorded. */
export const startingPerson = (family: Family): PersonId => {
  const { meId } = family.device
  const root = family.state.meta.rootPersonId
  if (meId && family.index.person(meId)) return meId
  if (root && family.index.person(root)) return root
  return valuesOf(family.state.persons).find((p) => !p.removed)!.id
}

export const ListScreen = (props: { id: PersonId; family: Family; home?: boolean }) => {
  const state = () => props.family.state
  const groups = createMemo(() => relativeGroups(props.family, props.id))
  const hasChildren = () => groups().some((group) => group.key.startsWith('children-'))
  const toCheck = createMemo(() => (props.home ? openIssues(props.family).length : 0))
  const detail = () =>
    [
      relationToMe(props.family.index, props.family.device.meId, props.id),
      lifeYears(personDetails(state(), props.id)),
    ]
      .filter(Boolean)
      .join(' · ')

  onSettled(() => {
    if (!props.home) visit(props.id)
  })

  return (
    <Screen
      title={nameOf(state(), props.id)}
      crumbs={[state().meta.title]}
      parent={props.home ? undefined : '/'}
      tab="family"
      summary={
        <>
          <Show when={!settings().simpleMode}>
            <ViewSwitch view="list" personId={props.home ? undefined : props.id} />
          </Show>
          <Show when={detail()}>
            <p class="summary">{detail()}</p>
          </Show>
        </>
      }
      menu={[
        ...(settings().simpleMode
          ? []
          : [{ label: 'Show the tree', href: `/family/tree/${props.id}` }]),
        ...familyMenu,
      ]}
      actions={
        <>
          <Button block href={`/family/person/${props.id}/add-relative`}>
            Add a relative of {shortName(state(), props.id)}
          </Button>
          <Button variant="quiet" href={`/family/person/${props.id}`}>
            See all about {shortName(state(), props.id)}
          </Button>
        </>
      }
    >
      <Show when={toCheck() > 0}>
        <List>
          <ListRow
            href="/family/check"
            title={toCheck() === 1 ? 'Please check 1 thing' : `Please check ${toCheck()} things`}
            leading={
              <span class="tile tile-saffron">
                <WarningIcon />
              </span>
            }
          />
        </List>
      </Show>

      <For each={groups()}>
        {(group) => (
          <section class="section" aria-label={group.title}>
            <h2>{group.title}</h2>
            <List>
              <For each={group.people}>
                {(relation) => (
                  <PersonRow
                    family={props.family}
                    id={relation.id}
                    relation={relation}
                    href={`/family/list/${relation.id}`}
                  />
                )}
              </For>
            </List>
          </section>
        )}
      </For>

      <Show when={!hasChildren()}>
        <section class="section" aria-label="Children">
          <h2>Children</h2>
          <List>
            <ListRow
              href={`/family/person/${props.id}/add/child`}
              title="Add a child"
              leading={
                <span class="tile tile-saffron">
                  <PlusIcon />
                </span>
              }
            />
          </List>
        </section>
      </Show>

      <Show when={canReadAloud()}>
        <Button
          variant="secondary"
          block
          icon={<SpeakerIcon />}
          onClick={() => (reading() ? stopReading() : readScreen())}
        >
          {reading() ? 'Stop reading' : 'Read this page to me'}
        </Button>
      </Show>
    </Screen>
  )
}

export const SimpleList = () => {
  const params = useParams()

  return (
    <WithFamily>
      {(family) => {
        const id = () => {
          const asked = params.personId as PersonId | undefined
          return asked && family().index.person(asked) ? asked : startingPerson(family())
        }
        return (
          <Show when={id()} keyed>
            {(focus) => <ListScreen id={focus} family={currentFamily()!} />}
          </Show>
        )
      }}
    </WithFamily>
  )
}
