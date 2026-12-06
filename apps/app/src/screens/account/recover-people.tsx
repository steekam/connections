/** On a new phone: ask my trusted people, wait, then come back (trusted-recovery.md). */
import { useNavigate } from '@solidjs/router'
import { createSignal, onSettled, Show } from 'solid-js'
import {
  collectRequest,
  comeBack,
  explainTrusted,
  giveUpRequest,
  hasRequest,
  readCheck,
  requestWords,
  startRequest,
  type Collected,
  type Waiting,
} from '../../account/trusted'
import { Screen } from '../../shell/screen'
import { status } from '../../state/family'
import { Button } from '../../ui/button'
import { TextArea } from '../../ui/text-area'
import { TextField } from '../../ui/text-field'
import { ChooseLock } from './choose-lock'
import { AlreadyHere, useArrived } from './sign-in'
import { Problem, Working } from './parts'
import { explainFailure, useTask } from './task'

const explain = (error: unknown) => explainTrusted(error) ?? explainFailure(error)

export const AskTrusted = () => {
  const navigate = useNavigate()
  const [who, setWho] = createSignal('')
  const [words, setWords] = createSignal<string[]>()
  const task = useTask(explain)
  const hadAccount = status() !== 'new'

  onSettled(() => {
    if (hasRequest()) navigate('/recover/people/waiting', { replace: true })
  })

  const ask = (event: Event) => {
    event.preventDefault()
    void task.run(async () => setWords(await startRequest(who())))
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title="Ask my trusted people" parent="/recover">
        <Show
          when={words()}
          fallback={
            <>
              <p>
                You chose three people who can help you back in. Any two of them together can. Tawi
                waits 24 hours before it lets you in, and every phone you still have, and your
                email, can stop it.
              </p>
              <form class="task-form" novalidate onSubmit={ask}>
                <TextField
                  label="Your phone number or email"
                  value={who()}
                  onValueChange={setWho}
                  autocomplete="username"
                />
                <Button block type="submit" disabled={task.busy()}>
                  Ask my trusted people
                </Button>
              </form>
            </>
          }
        >
          {(six) => (
            <>
              <h2>Call two of your trusted people</h2>
              <p>Read each of them these six words. They will ask you to wait.</p>
              <p class="recovery-words-line" data-testid="request-words">
                {six().join(' ')}
              </p>
              <Button block href="/recover/people/waiting">
                I have called them
              </Button>
            </>
          )}
        </Show>
        <Working busy={task.busy()} />
        <Problem text={task.problem()} />
      </Screen>
    </Show>
  )
}

const timeLeft = (until: number) => {
  const minutes = Math.max(0, Math.ceil((until - Date.now()) / 60_000))
  if (minutes <= 0) return 'now'
  return minutes >= 120 ? `in about ${Math.ceil(minutes / 60)} hours` : `in ${minutes} minutes`
}

export const WaitForTrusted = () => {
  const navigate = useNavigate()
  const arrived = useArrived()
  const [answer, setAnswer] = createSignal<Waiting>()
  const [words, setWords] = createSignal<string[]>()
  const [first, setFirst] = createSignal('')
  const [second, setSecond] = createSignal('')
  const [now, setNow] = createSignal(Date.now())
  const task = useTask(explain)
  const hadAccount = status() !== 'new'

  const look = async () => {
    try {
      const next = await collectRequest()
      if (!next) return navigate('/recover/people', { replace: true })
      if (next.status === 'ready' && answer()?.status === 'ready') return
      setAnswer(next)
    } catch (error) {
      console.warn(error)
    }
  }

  onSettled(() => {
    if (!hasRequest()) return navigate('/recover/people', { replace: true })
    void requestWords().then(setWords)
    void look()
    const poll = setInterval(look, 5000)
    const clock = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      clearInterval(poll)
      clearInterval(clock)
    }
  })

  const finish = async (collected: Collected, lock: { passkey: true } | { password: string }) => {
    let checks
    try {
      checks = [readCheck(first()), readCheck(second())]
    } catch {
      throw new Error('check')
    }
    await comeBack(collected, checks, lock)
    await arrived()
  }

  const waiting = () => {
    const current = answer()
    return current?.status === 'waiting' ? current : undefined
  }
  const ready = () => {
    const current = answer()
    return current?.status === 'ready' ? current.collected : undefined
  }
  const ended = () => {
    const current = answer()
    return current?.status === 'cancelled' || current?.status === 'expired'
      ? current.status
      : undefined
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title="Waiting for your trusted people" parent="/recover">
        <Show when={words()}>
          {(six) => (
            <p>
              Your six words: <strong data-testid="request-words">{six().join(' ')}</strong>
            </p>
          )}
        </Show>
        <Show when={waiting()}>
          {(state) => (
            <section class="notice" role="status" data-testid="progress">
              <h2>
                {state().responses} of {state().needed} trusted people have said yes
              </h2>
              <p>
                You can come back {timeLeft(Math.max(state().releaseAfter, now()))}. Every phone you
                still have, and your email, can stop this.
              </p>
              <Show when={state().ownerConfirmed}>
                <p>One of your own phones said yes, so the wait is shorter.</p>
              </Show>
              <p>You can close Tawi. Open it again later and come back to this page.</p>
            </section>
          )}
        </Show>
        <Show when={ready()}>
          {(collected) => (
            <>
              <h2>Two people said yes</h2>
              <p>
                Each of them reads you eight words. Type the eight words from each person, one box
                each, so that Tawi knows these keys are yours and not made up.
              </p>
              <p class="warning-text">
                When you are back, check that your family trees are all here. If something is
                missing or looks strange, stop and call your trusted people.
              </p>
              <TextArea label="Eight words from the first person" onValueChange={setFirst} />
              <TextArea label="Eight words from the second person" onValueChange={setSecond} />
              <ChooseLock
                askLogin={false}
                onPasskey={() => finish(collected(), { passkey: true })}
                onPassword={(password) => finish(collected(), { password })}
              />
            </>
          )}
        </Show>
        <Show when={ended()}>
          {(state) => (
            <section class="notice" role="status">
              <h2>{state() === 'cancelled' ? 'This request was stopped' : 'This request ended'}</h2>
              <p>
                {state() === 'cancelled'
                  ? 'One of your own phones, or two of your trusted people, stopped it.'
                  : 'It was too old. You can ask again.'}
              </p>
              <Button
                onClick={() => {
                  giveUpRequest()
                  navigate('/recover/people', { replace: true })
                }}
              >
                Start again
              </Button>
            </section>
          )}
        </Show>
        <Working busy={task.busy()} />
        <Problem text={task.problem()} />
      </Screen>
    </Show>
  )
}
