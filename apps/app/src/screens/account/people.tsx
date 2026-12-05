/** Me > People I trust: choose three people, check them, make the set (trusted-recovery.md). */
import { useNavigate } from '@solidjs/router'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { proofNeedsPassword } from '../../account/account'
import {
  PEOPLE,
  arrivedPeople,
  cancelPersonInvite,
  confirmPerson,
  explainTrusted,
  helperLink,
  myAccountSafetyCode,
  makeSet,
  openHelperInvites,
  removePerson,
  setStatus,
  trustedPeople,
  type Arrived,
  type SetStatus,
} from '../../account/trusted'
import type { HelperInviteLocal } from '../../data/tree-repo'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { explainFailure, useTask } from './task'
import { PasswordField, Problem, Working } from './parts'

const explain = (error: unknown) => explainTrusted(error) ?? explainFailure(error)

const day = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })

const Invitation = (props: { invite: HelperInviteLocal; changed: () => void }) => {
  const task = useTask(explain)
  const text = () =>
    `${props.invite.name}, please be one of the people I trust on Tawi. Open this link: ${helperLink(props.invite)} I will tell you a code on the phone.`
  const [copied, setCopied] = createSignal(false)
  return (
    <section class="notice" aria-label={`Link for ${props.invite.name}`}>
      <h2>Send this to {props.invite.name}</h2>
      <p>It works once, for 7 days. Do not send the code with it.</p>
      <p class="invite-link" data-testid="helper-link">
        {helperLink(props.invite)}
      </p>
      <p>
        Call them and say this code:{' '}
        <strong data-testid="helper-code">{props.invite.spokenCode}</strong>
      </p>
      <Button block href={`https://wa.me/?text=${encodeURIComponent(text())}`}>
        Send by WhatsApp
      </Button>
      <Button variant="secondary" href={`sms:?&body=${encodeURIComponent(text())}`}>
        Send by SMS
      </Button>
      <Button
        variant="secondary"
        onClick={async () => {
          if (navigator.share) await navigator.share({ text: text() }).catch(() => {})
          else {
            await navigator.clipboard.writeText(text())
            setCopied(true)
          }
        }}
      >
        {copied() ? 'Copied' : 'Share another way'}
      </Button>
      <Button
        variant="quiet"
        onClick={() =>
          task.run(async () => {
            await cancelPersonInvite(props.invite.id)
            props.changed()
          })
        }
      >
        Cancel this link
      </Button>
      <Problem text={task.problem()} />
    </section>
  )
}

const Waiting = (props: { arrived: Arrived; done: () => void }) => {
  const [heard, setHeard] = createSignal('')
  const task = useTask(explain)
  const confirm = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      await confirmPerson(props.arrived, heard())
      props.done()
    })
  }
  return (
    <section class="notice" aria-label={`${props.arrived.invite.name} answered`}>
      <h2>{props.arrived.invite.name} opened the link</h2>
      <p>
        Call them. Ask them to read the safety numbers on their phone, and type them here. Then read
        them yours.
      </p>
      <p class="safety-code" data-testid="my-safety-numbers">
        {myAccountSafetyCode()}
      </p>
      <form class="task-form" novalidate onSubmit={confirm}>
        <TextField
          label={`The numbers ${props.arrived.invite.name} reads to you`}
          value={heard()}
          onValueChange={setHeard}
          inputmode="numeric"
        />
        <Button block type="submit" disabled={task.busy()}>
          Check the numbers
        </Button>
      </form>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </section>
  )
}

const Status = (props: { status: SetStatus | undefined; name: (id: string) => string }) => (
  <Show when={props.status?.set}>
    {(set) => (
      <p role="status" data-testid="set-status">
        {set().trustees.filter((t) => t.accepted).length} of {PEOPLE} have said yes.
        <Show when={set().trustees.some((t) => !t.accepted)}>
          {' '}
          Waiting for:{' '}
          {set()
            .trustees.filter((t) => !t.accepted)
            .map((t) => props.name(t.trusteeId))
            .join(', ')}
          . They open Tawi and type your safety numbers.
        </Show>
      </p>
    )}
  </Show>
)

const PeopleITrust = () => {
  const [arrived, setArrived] = createSignal<Arrived[]>([])
  const [status, setStatusNow] = createSignal<SetStatus>()
  const [people, setPeople] = createSignal(trustedPeople())
  const [invites, setInvites] = createSignal(openHelperInvites())
  const [needsPassword, setNeedsPassword] = createSignal(false)
  const [password, setPassword] = createSignal('')
  const [removing, setRemoving] = createSignal<string>()
  const task = useTask(explain)

  const refresh = () => {
    setPeople(trustedPeople())
    setInvites(openHelperInvites())
  }

  let seen = ''
  const look = async () => {
    try {
      const found = await arrivedPeople()
      const signature = found.map((entry) => entry.invite.id).join()
      if (signature !== seen) {
        seen = signature
        setArrived(found)
      }
      setStatusNow(await setStatus())
    } catch (error) {
      console.warn(error)
    }
  }

  onSettled(() => {
    void proofNeedsPassword().then(setNeedsPassword)
    void look()
    const timer = setInterval(look, 4000)
    return () => clearInterval(timer)
  })

  const names = (id: string) =>
    people().find((person) => person.record.accountId === id)?.name ?? 'A person'
  const missing = () => PEOPLE - people().length - invites().length
  const ready = () => people().length === PEOPLE
  const made = () => status()?.set != null

  const make = () =>
    task.run(async () => {
      await makeSet(needsPassword() ? password() : undefined)
      setPassword('')
      await look()
    })

  const remove = (accountId: string) =>
    task.run(async () => {
      await removePerson(accountId, needsPassword() ? password() : undefined)
      setRemoving(undefined)
      setPassword('')
      refresh()
      await look()
    })

  return (
    <Screen
      title="People I trust"
      parent="/me/ways"
      tab="me"
      actions={
        <Show when={!made() && ready()}>
          <Button block disabled={task.busy()} onClick={make}>
            Make it official
          </Button>
        </Show>
      }
    >
      <p>
        Choose three people. If you ever lose your phone and your recovery page, any two of them
        together can help you get back in. One alone cannot see or recover anything, and none of
        them can read your family.
      </p>
      <p>
        When you ask them from a new phone, Tawi waits 24 hours. Your other phones and your email
        can stop it.
      </p>

      <For each={arrived()}>
        {(entry) => <Waiting arrived={entry} done={() => void look().then(refresh)} />}
      </For>
      <For each={invites()}>{(invite) => <Invitation invite={invite} changed={refresh} />}</For>

      <Show when={people().length > 0}>
        <h2>Your trusted people</h2>
        <ul class="list" aria-label="Trusted people">
          <For each={people()}>
            {(person) => (
              <li class="member">
                <p class="row-title">{person.name}</p>
                <p class="row-detail">
                  Confirmed on {day(person.confirmedAt)}
                  <Show when={status()?.set}>
                    {(set) =>
                      set().trustees.find((t) => t.trusteeId === person.record.accountId)?.accepted
                        ? ' · said yes'
                        : ' · has not said yes yet'
                    }
                  </Show>
                </p>
                <Show
                  when={removing() === person.record.accountId}
                  fallback={
                    <Button variant="quiet" onClick={() => setRemoving(person.record.accountId)}>
                      Take {person.name} out
                    </Button>
                  }
                >
                  <p class="warning-text">
                    Their share stops working at once. Trusted-people recovery is off until you
                    choose a new third person.
                  </p>
                  <Show when={needsPassword()}>
                    <PasswordField
                      label="Your password"
                      value={password()}
                      onValueChange={setPassword}
                    />
                  </Show>
                  <Button
                    variant="danger"
                    disabled={task.busy()}
                    onClick={() => remove(person.record.accountId)}
                  >
                    Yes, take {person.name} out
                  </Button>
                  <Button variant="quiet" onClick={() => setRemoving(undefined)}>
                    Cancel
                  </Button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Status status={status()} name={names} />

      <Show when={ready() && !made()}>
        <Show when={needsPassword()}>
          <PasswordField label="Your password" value={password()} onValueChange={setPassword} />
        </Show>
        <p>
          This gives each person a locked piece. A piece alone opens nothing. You can change your
          people later.
        </p>
      </Show>

      <Show when={missing() > 0}>
        <Button
          block
          variant={people().length === 0 ? 'primary' : 'secondary'}
          href="/me/people/add"
        >
          {people().length + invites().length === 0 ? 'Choose a person' : 'Choose another person'}
        </Button>
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}

export default PeopleITrust

export const AddPerson = () => {
  const navigate = useNavigate()
  const [name, setName] = createSignal('')
  const [error, setError] = createSignal('')
  const task = useTask(explain)
  const send = (event: Event) => {
    event.preventDefault()
    if (!name().trim()) return setError('Type their name.')
    setError('')
    void task.run(async () => {
      const { askPerson } = await import('../../account/trusted')
      await askPerson(name().trim())
      navigate('/me/people', { replace: true })
    })
  }
  return (
    <Screen title="Choose a person" parent="/me/people" tab="me">
      <p>
        Choose someone you trust and can phone: a brother, a sister, a grown child, a friend. They
        need Tawi on their own phone. They see only that you trust them.
      </p>
      <form class="task-form" novalidate onSubmit={send}>
        <TextField label="Their name" value={name()} onValueChange={setName} error={error()} />
        <Button block type="submit" disabled={task.busy()}>
          Make a link for them
        </Button>
      </form>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}
