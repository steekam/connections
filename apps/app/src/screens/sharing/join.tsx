/** An invite link, opened: who is asking, an account, then waiting for a keeper to say yes. */
import { useNavigate } from '@solidjs/router'
import { createSignal, For, onSettled, Show } from 'solid-js'
import type { PersonId } from '@tawi/domain'
import { mySafetyCode } from '../../account/account'
import type { PendingJoin } from '../../data/tree-repo'
import { Screen } from '../../shell/screen'
import { nameOf, possessive } from '../../data/words'
import { deviceRecord, family, setMe, status } from '../../state/family'
import { askToJoin, needsSpokenCode, openInvite } from '../../sharing/invites'
import { keepJoin, pendingJoin } from '../../sharing/pending'
import { Button } from '../../ui/button'
import { List, ListRow } from '../../ui/list'
import { TextField } from '../../ui/text-field'
import { PersonFinder } from '../person-picker'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { explainSharing } from './explain'

/** Just let in: which person in the family is holding this phone? */
const WhichOne = (props: { inviter: string }) => {
  const navigate = useNavigate()
  const arrived = () => Object.values(family()?.state.persons ?? {}).some((p) => !p.removed)
  /** The rows are links; the click is only watched, to remember who they are. */
  const chosen = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (link) setMe(link.pathname.split('/').at(-1) as PersonId)
  }

  return (
    <Screen title="Which one is you?" parent="/">
      <p>
        You can now see {props.inviter ? `${possessive(props.inviter)} family` : 'the family'}. Tap
        your own name.
      </p>
      <Show when={arrived()} fallback={<p role="status">Getting the family…</p>}>
        <div onClick={chosen}>
          <PersonFinder family={family()!}>
            {(ids) => (
              <List>
                <For each={ids}>
                  {(id) => (
                    <ListRow href={`/family/tree/${id}`} title={nameOf(family()!.state, id)} />
                  )}
                </For>
              </List>
            )}
          </PersonFinder>
        </div>
      </Show>
      <Button variant="quiet" onClick={() => navigate('/', { replace: true })}>
        I am not in it yet
      </Button>
    </Screen>
  )
}

const Join = () => {
  const fragment = window.location.hash.slice(1)
  const kept = pendingJoin() ?? deviceRecord()?.join
  const [join, setJoin] = createSignal<PendingJoin | undefined>(
    fragment && kept?.fragment !== fragment ? undefined : kept,
  )
  const [code, setCode] = createSignal('')
  const [answer, setAnswer] = createSignal<'asking' | 'pending' | 'declined' | 'joined'>('asking')
  const [safety, setSafety] = createSignal('')
  const task = useTask(explainSharing)
  let current = join()
  let asking = deviceRecord()?.join !== undefined && current !== undefined
  let busy = false

  const open = () =>
    task.run(async () => {
      const opened = await openInvite(fragment, needsSpokenCode(fragment) ? code() : undefined)
      keepJoin(opened)
      current = opened
      setJoin(opened)
      // The link is a secret: keep it out of the browser's history.
      window.history.replaceState(window.history.state, '', '/j')
    })

  /**
   * Whether this phone holds a family only it has, which joining would hide. A shared family is
   * kept by the others, and stays readable here beside the one joined.
   */
  const taken = () =>
    Object.keys(family()?.state.persons ?? {}).length > 0 &&
    deviceRecord()?.shared !== true &&
    (deviceRecord()?.treeId as string | undefined) !== join()?.treeId

  const ask = async () => {
    if (busy || !current) return
    busy = true
    try {
      const result = await askToJoin(current)
      if (result === 'joined') {
        asking = false
        keepJoin(undefined)
        return setAnswer('joined')
      }
      asking = result === 'pending'
      setAnswer(result)
    } finally {
      busy = false
    }
  }

  onSettled(() => {
    if (fragment && !join() && !needsSpokenCode(fragment)) void open()
    if (status() === 'ready') setSafety(mySafetyCode())
    if (asking) {
      setAnswer('pending')
      void task.run(ask)
    }
    const timer = setInterval(() => {
      if (asking) void ask().catch((error: unknown) => console.warn(error))
    }, 3000)
    return () => clearInterval(timer)
  })

  const invited = () => (
    <Screen title="You are invited" parent="/welcome">
      <Show
        when={join()}
        fallback={
          <Show
            when={fragment}
            fallback={<p>Ask your relative to send the link again, then open it on this phone.</p>}
          >
            <Show when={needsSpokenCode(fragment)}>
              <form
                class="task-form"
                novalidate
                onSubmit={(event: Event) => {
                  event.preventDefault()
                  void open()
                }}
              >
                <TextField
                  label="The code your relative tells you"
                  value={code()}
                  onValueChange={setCode}
                  inputmode="numeric"
                />
                <Button block type="submit">
                  Continue
                </Button>
              </form>
            </Show>
          </Show>
        }
      >
        {(invitation) => (
          <>
            <p>
              <strong>{invitation().inviterName || 'A relative'}</strong> has asked you to join
              their family tree.
            </p>
            <Show
              when={status() === 'ready'}
              fallback={
                <>
                  <p>Make your account first. Only the people you choose can see anything.</p>
                  <Button block href="/sign-up">
                    Create my account
                  </Button>
                  <Button variant="quiet" href="/sign-in">
                    I already have an account
                  </Button>
                </>
              }
            >
              <Show
                when={!taken()}
                fallback={
                  <p class="warning-text">
                    This phone holds a family that is not shared yet. Share it first, or open the
                    link on a phone without a family.
                  </p>
                }
              >
                <Show when={answer() === 'asking'}>
                  <Button block disabled={task.busy()} onClick={() => task.run(ask)}>
                    Ask to join
                  </Button>
                </Show>
                <Show when={answer() === 'pending'}>
                  <h2>Waiting for them to let you in</h2>
                  <p>When they call, read them these safety numbers.</p>
                  <p class="safety-code" data-testid="safety-code">
                    {safety()}
                  </p>
                  <p>Keep Tawi open, or come back later to this page.</p>
                </Show>
                <Show when={answer() === 'declined'}>
                  <p class="warning-text">
                    The keeper did not let this phone in. Call them, then ask for a new link.
                  </p>
                </Show>
              </Show>
            </Show>
          </>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Problem
        text={
          task.problem() &&
          (join() ? task.problem() : 'This link does not work. It may be used, old or mistyped.')
        }
      />
    </Screen>
  )

  return (
    <Show when={answer() === 'joined'} fallback={invited()}>
      <WhichOne inviter={join()?.inviterName ?? ''} />
    </Show>
  )
}

export default Join
