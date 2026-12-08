import { useParams } from '@solidjs/router'
import { restoreRecord, type PersonId } from '@tawi/domain'
import type { JSX } from '@solidjs/web'
import { Show } from 'solid-js'
import { nameOf } from '../data/words'
import { Screen } from '../shell/screen'
import { change, deviceRecord, family, mayChange, type Family } from '../state/family'
import { saveStatus } from '../state/save-status'
import { Button } from '../ui/button'
import { IllustrationSlot } from '../ui/illustration'
import { FirstRun } from './first-run'

/** Screens that need a family show the first step until there is one. */
export const WithFamily = (props: { children: (family: () => Family) => JSX.Element }) => (
  <Show
    when={family() && Object.values(family()!.state.persons).some((p) => !p.removed)}
    fallback={
      <Show when={deviceRecord()?.shared && saveStatus() !== 'everywhere'} fallback={<FirstRun />}>
        <Screen title="Your family" tab="family">
          <p role="status">Getting your family. This needs internet the first time.</p>
        </Screen>
      </Show>
    }
  >
    {props.children(() => family()!)}
  </Show>
)

const MissingPerson = (props: { id: string }) => {
  const removed = () => family()?.state.persons[props.id as PersonId]?.removed

  return (
    <Screen
      title={removed() ? 'This person was removed' : 'We cannot find that person'}
      parent="/"
      tab="family"
      actions={
        <Button block href="/family/list">
          Go to your family
        </Button>
      }
    >
      <IllustrationSlot name="not-found" />
      <Show
        when={removed() && mayChange()}
        fallback={<p>The link may be old or copied badly. Your family is safe.</p>}
      >
        <p>
          You can bring {nameOf(family()!.state, props.id as PersonId)} back, with their family
          links.
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            const id = props.id as PersonId
            change(`Brought back ${nameOf(family()!.state, id)}.`, (state) =>
              restoreRecord(state, 'person', id),
            )
          }}
        >
          Bring them back
        </Button>
      </Show>
    </Screen>
  )
}

/** Runs `children` for the person in the address, remounting when the address changes. */
export const WithPerson = (props: {
  children: (id: PersonId, family: () => Family) => JSX.Element
}) => {
  const params = useParams()
  const found = () => {
    const id = params.personId as PersonId
    return family()?.index.person(id) ? id : undefined
  }

  return (
    <Show
      when={found()}
      keyed
      fallback={
        <Show when={family()} fallback={<FirstRun />}>
          <MissingPerson id={params.personId as string} />
        </Show>
      }
    >
      {(id) => props.children(id, () => family()!)}
    </Show>
  )
}
