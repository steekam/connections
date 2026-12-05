/** A trusted person's page: who asked for help to get back in, and answering after a call. */
import { useNavigate, useParams } from '@solidjs/router'
import { createSignal, For, onSettled, Show } from 'solid-js'
import {
  answerRequest,
  explainTrusted,
  identityCheckOf,
  incoming,
  stepDown,
  stopRequest,
  trustedLocal,
  type Incoming,
  type IdentityCheckToRead,
} from '../../account/trusted'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { Problem, QrCode, Working } from './parts'
import { explainFailure, useTask } from './task'

const explain = (error: unknown) => explainTrusted(error) ?? explainFailure(error)

/** Polls while the screen is open: a new request is a short wait away. */
const useRequests = () => {
  const [requests, setRequests] = createSignal<Incoming[]>()
  const [held, setHeld] = createSignal(trustedLocal().held ?? [])
  const look = async () => {
    try {
      setRequests(await incoming())
      setHeld(trustedLocal().held ?? [])
    } catch (error) {
      console.warn(error)
    }
  }
  onSettled(() => {
    void look()
    const timer = setInterval(look, 5000)
    return () => clearInterval(timer)
  })
  return { requests, held, look }
}

const Helping = () => {
  const { requests, held, look } = useRequests()
  const task = useTask(explain)
  const open = () => (requests() ?? []).filter((request) => !request.answered)
  return (
    <Screen title="Helping people get back in" parent="/me" tab="me">
      <Show
        when={open().length > 0}
        fallback={<p role="status">Nobody is asking for your help right now.</p>}
      >
        <ul class="list" aria-label="Requests for help">
          <For each={open()}>
            {(request) => (
              <li>
                <a class="row" href={`/helping/${request.id}`}>
                  <span class="row-text">
                    <span class="row-title">
                      {request.ownerName} asked for your help to get back in
                    </span>
                    <span class="row-detail">Call them first, then answer.</span>
                  </span>
                </a>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={held().length > 0}>
        <h2>People you help</h2>
        <ul class="list" aria-label="People you help">
          <For each={held()}>
            {(entry) => (
              <li class="member">
                <p class="row-title">{entry.ownerName}</p>
                <p class="row-detail">
                  You hold one locked piece. Alone it opens nothing, and you cannot read their
                  family.
                </p>
                <Button
                  variant="quiet"
                  disabled={task.busy()}
                  onClick={() =>
                    task.run(async () => {
                      await stepDown(entry.share.accountId)
                      await look()
                    })
                  }
                >
                  Stop helping {entry.ownerName}
                </Button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Problem text={task.problem()} />
    </Screen>
  )
}

export default Helping

const hours = (ms: number) => {
  const minutes = Math.ceil(ms / 60_000)
  return minutes >= 120
    ? `${Math.ceil(minutes / 60)} hours`
    : minutes > 1
      ? `${minutes} minutes`
      : 'a moment'
}

const Check = (props: { check: IdentityCheckToRead; name: string }) => (
  <section class="notice" aria-label="What to read out">
    <h2>Now tell {props.name} who you hold the share for</h2>
    <p>
      Read these eight words to {props.name}, or send them the text below. This is how they know the
      answer is yours.
    </p>
    <p class="recovery-words-line" data-testid="identity-words">
      {props.check.words.join(' ')}
    </p>
    <QrCode text={props.check.text} label="Check code" />
    <p class="invite-link" data-testid="identity-text">
      {props.check.text}
    </p>
  </section>
)

export const HelpRequest = () => {
  const params = useParams<{ requestId: string }>()
  const navigate = useNavigate()
  const { requests } = useRequests()
  const [words, setWords] = createSignal('')
  const [check, setCheck] = createSignal<IdentityCheckToRead>()
  const [now, setNow] = createSignal(Date.now())
  const task = useTask(explain)
  const request = () => requests()?.find((entry) => entry.id === params.requestId)

  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  })

  const waitLeft = () => Math.max(0, (request()?.waitUntil ?? 0) - now())
  const mustWait = () => !request()?.ownerSaidYes && waitLeft() > 0

  const answer = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      setCheck(await answerRequest(params.requestId, words()))
    })
  }

  const shown = () =>
    check() ?? (request()?.answered ? identityCheckOf(request()!.ownerAccountId) : undefined)

  return (
    <Screen title="Help someone get back in" parent="/helping" tab="me">
      <Show
        when={request()}
        fallback={<p role="status">This request has ended, or is not here yet.</p>}
      >
        {(entry) => (
          <>
            <p>
              <strong>{entry().ownerName}</strong> asked for your help to get back in. Call them
              first, on a number you already know. Ask them to read you the six words on their new
              phone.
            </p>
            <Show when={!shown()} fallback={<Check check={shown()!} name={entry().ownerName} />}>
              <Show when={mustWait()}>
                <p class="warning-text" role="status" data-testid="wait">
                  This phone waits before you can answer: {hours(waitLeft())} left. It gives{' '}
                  {entry().ownerName}’s other phones time to stop a request that is not theirs.
                </p>
              </Show>
              <Show when={entry().ownerSaidYes}>
                <p role="status">
                  {entry().ownerName} said yes from one of their own phones. You can answer now.
                </p>
              </Show>
              <form class="task-form" novalidate onSubmit={answer}>
                <TextField
                  label="The six words they read you"
                  value={words()}
                  onValueChange={setWords}
                />
                <Button block type="submit" disabled={task.busy() || mustWait()}>
                  Yes, this is {entry().ownerName}
                </Button>
              </form>
              <Button
                variant="secondary"
                disabled={task.busy()}
                onClick={() =>
                  task.run(async () => {
                    await stopRequest(params.requestId)
                    navigate('/helping', { replace: true })
                  })
                }
              >
                This is not them. Stop it
              </Button>
            </Show>
          </>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}
