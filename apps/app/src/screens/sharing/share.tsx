/** Who sees this family, inviting a relative, saying yes to them, and taking someone out. */
import { warningText } from '@tawi/sync/engine'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { Screen } from '../../shell/screen'
import { deviceRecord, family, mayChange } from '../../state/family'
import {
  approve,
  approveByCode,
  cancelInvite,
  decline,
  invitationOf,
  invite,
  LeftBehind,
  newcomers,
  othersNewcomers,
  removeMember,
  type Newcomer,
  type OthersNewcomer,
  type Role,
} from '../../sharing/invites'
import {
  dismissWarnings,
  fetchAgain,
  memberName,
  members,
  otherTab,
  warnings,
  type Member,
} from '../../sharing/live'
import type { PendingInvite } from '../../data/tree-repo'
import type { InviteRecord } from '../../sharing/invite-record'
import { Button } from '../../ui/button'
import { ChoiceGroup } from '../../ui/choice-group'
import { SettingSwitch } from '../../ui/switch'
import { TextField } from '../../ui/text-field'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { explainSharing } from './explain'
import { WithFamily } from '../guards'

const roleWords: Record<Role, string> = {
  owner: 'Keeper: can change the family and who sees it',
  editor: 'Can add and change',
  viewer: 'Can only look. Living relatives’ dates and places stay hidden',
}

const nameOfMember = (member: Member): string => (member.me ? 'You' : (member.name ?? 'A relative'))

const Invitation = (props: { invite: PendingInvite }) => {
  const share = () => invitationOf(props.invite)
  const text = () => {
    const keeper = deviceRecord()?.name
    const opening = keeper
      ? `${keeper} invites you to join ${family()!.state.meta.title} on Tawi.`
      : 'You are invited to a family on Tawi.'
    return (
      `${opening} Open this link: ${share().link}` +
      (share().spokenCode ? ' I will tell you the code.' : '')
    )
  }
  const [copied, setCopied] = createSignal(false)
  const task = useTask(explainSharing)

  return (
    <section class="notice" aria-label={`Invite for ${props.invite.name}`}>
      <h2>Send this to {props.invite.name}</h2>
      <p>It works once, for 7 days. After they open it, come back here to let them in.</p>
      <Show when={props.invite.onlyHere}>
        <p>Only this phone can let {props.invite.name} in for now. Keep it at hand.</p>
      </Show>
      <p class="invite-link" data-testid="invite-link">
        {share().link}
      </p>
      <Show when={share().spokenCode}>
        <p>
          Call them and say this code:{' '}
          <strong data-testid="spoken-code">{share().spokenCode}</strong>. Do not send it with the
          link.
        </p>
      </Show>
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
      <Button variant="quiet" onClick={() => task.run(() => cancelInvite(props.invite.id))}>
        Cancel this invite
      </Button>
      <Problem text={task.problem()} />
    </section>
  )
}

const Waiting = (props: { newcomer: Newcomer; done: () => void }) => {
  const task = useTask(explainSharing)
  const decide = (action: (newcomer: Newcomer) => Promise<void>) =>
    task.run(async () => {
      await action(props.newcomer)
      props.done()
    })

  return (
    <section class="notice" aria-label={`${props.newcomer.invite.name} wants to join`}>
      <h2>{props.newcomer.invite.name} wants to join</h2>
      <p>
        Call them. Ask them to read the safety numbers on their phone. Let them in only if every
        number is the same.
      </p>
      <p class="safety-code" data-testid="safety-code">
        {props.newcomer.safetyCode}
      </p>
      <Button block disabled={task.busy()} onClick={() => decide(approve)}>
        The numbers match, let them in
      </Button>
      <Button variant="secondary" disabled={task.busy()} onClick={() => decide(decline)}>
        They do not match
      </Button>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </section>
  )
}

/** Someone waiting on a link from another phone, who cannot be let in from this one. */
const Unknown = () => (
  <section class="notice" aria-label="Someone wants to join">
    <h2>Someone wants to join</h2>
    <p>
      This phone cannot tell who they are. Let them in on the phone that made their invite, or send
      them a new invite.
    </p>
  </section>
)

/** Someone waiting on another phone's link: the code they read out is typed here, never shown. */
const WaitingOnOthers = (props: {
  newcomer: OthersNewcomer
  invited: InviteRecord
  done: () => void
}) => {
  const [heard, setHeard] = createSignal('')
  const task = useTask(explainSharing)
  const letIn = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      await approveByCode(props.newcomer, heard())
      props.done()
    })
  }

  return (
    <section class="notice" aria-label={`${props.invited.name} wants to join`}>
      <h2>{props.invited.name} wants to join</h2>
      <p>
        An invite for {props.invited.name} was used. Call {props.invited.name} on a number you
        already know, and ask them to read the safety numbers on their phone. If it was not them, do
        not let them in.
      </p>
      <p>
        What they may do: <strong>{roleWords[props.invited.role]}</strong>
      </p>
      <Show when={props.invited.role === 'owner'}>
        <p class="warning-text">A keeper can take anyone out, you too.</p>
      </Show>
      <form class="task-form" novalidate onSubmit={letIn}>
        <TextField
          label="The safety numbers they read to you"
          hint="30 numbers. Spaces do not matter."
          value={heard()}
          onValueChange={setHeard}
          inputmode="numeric"
          autocomplete="off"
        />
        <Button block type="submit" disabled={task.busy()}>
          Let them in
        </Button>
      </form>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </section>
  )
}

const Person = (props: { member: Member; mayRemove: boolean }) => {
  const [asking, setAsking] = createSignal(false)
  const [leftBehind, setLeftBehind] = createSignal<LeftBehind>()
  const task = useTask(explainSharing)
  const name = () => nameOfMember(props.member)
  const remove = () =>
    task.run(async () => {
      try {
        await removeMember(props.member.accountId, leftBehind()?.streams)
      } catch (error) {
        if (!(error instanceof LeftBehind)) throw error
        setLeftBehind(error)
      }
    })

  return (
    <li class="member">
      <p class="row-title">{name()}</p>
      <p class="row-detail">{roleWords[props.member.role]}</p>
      <Show when={props.mayRemove && !props.member.me}>
        <Show
          when={asking()}
          fallback={
            <Button variant="quiet" onClick={() => setAsking(true)}>
              Take {name()} out
            </Button>
          }
        >
          <p class="warning-text">
            They keep what is already on their phone. They get nothing new, and their changes stop
            reaching you.
          </p>
          <Show when={leftBehind()}>
            <p class="warning-text">
              Some work from their phone has not arrived and would be lost. Cancel and try later, or
              remove them anyway.
            </p>
          </Show>
          <Button variant="danger" disabled={task.busy()} onClick={remove}>
            {leftBehind() ? 'Remove anyway' : `Yes, take ${name()} out`}
          </Button>
          <Button variant="quiet" onClick={() => setAsking(false)}>
            Cancel
          </Button>
          <Working busy={task.busy()} text="Changing the family’s keys…" />
          <Problem text={task.problem()} />
        </Show>
      </Show>
    </li>
  )
}

const InviteForm = (props: { needsSecondKeeper: boolean }) => {
  const [name, setName] = createSignal('')
  const [role, setRole] = createSignal<Role>('editor')
  const [spoken, setSpoken] = createSignal(false)
  const [error, setError] = createSignal('')
  const task = useTask(explainSharing)

  const send = (event: Event) => {
    event.preventDefault()
    if (!name().trim()) return setError('Type their name.')
    setError('')
    void task.run(async () => {
      await invite({
        name: name().trim(),
        role: props.needsSecondKeeper ? 'owner' : role(),
        withSpokenCode: spoken(),
      })
      setName('')
    })
  }

  return (
    <form class="task-form" novalidate onSubmit={send}>
      <Show when={props.needsSecondKeeper} fallback={<h2>Invite a relative</h2>}>
        <h2>First, choose a second keeper</h2>
        <p>
          A shared family needs two keepers, so that it is never stuck if one phone is lost or
          taken. Choose someone you trust with everything, often a brother, sister or grown child.
        </p>
      </Show>
      <TextField label="Their name" value={name()} onValueChange={setName} error={error()} />
      <Show when={!props.needsSecondKeeper}>
        <ChoiceGroup
          legend="What may they do?"
          value={role()}
          onValueChange={setRole}
          choices={[
            { value: 'editor', label: 'Add and change' },
            { value: 'viewer', label: 'Only look' },
            { value: 'owner', label: 'Be a keeper too' },
          ]}
        />
      </Show>
      <SettingSwitch
        label="Also use a code I say aloud"
        hint="Safer if the message could be seen by someone else."
        checked={spoken()}
        onCheckedChange={setSpoken}
      />
      <Button block type="submit" disabled={task.busy()}>
        Make an invite
      </Button>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </form>
  )
}

const Warnings = () => (
  <For each={warnings()}>
    {(warning) => (
      <section class="notice" role="status">
        <p class="warning-text">
          {warningText(warning, warning.accountId ? memberName(warning.accountId) : undefined)}
        </p>
        <Show when={warning.code === 'work-left-out' || warning.code === 'history-conflict'}>
          <Button variant="secondary" onClick={fetchAgain}>
            Fetch everything again
          </Button>
        </Show>
        <Button variant="quiet" onClick={() => void dismissWarnings([warning.key])}>
          I have read this
        </Button>
      </section>
    )}
  </For>
)

const Sharing = () => {
  const [waiting, setWaiting] = createSignal<Newcomer[]>([])
  const [others, setOthers] = createSignal<OthersNewcomer[]>([])
  const myRole = () => members().find((member) => member.me)?.role
  // Until the member list has loaded the server decides, and answers a viewer with a refusal.
  const mayInvite = () => myRole() === undefined || myRole() === 'owner'
  const needsSecondKeeper = () => members().filter((m) => m.role === 'owner').length < 2
  const invites = () => (deviceRecord()?.invites ?? []).filter((i) => i.expiresAt > Date.now())

  const keyOf = (n: OthersNewcomer) => [n.inviteId, n.keys.accountId, n.invited?.name].join('/')
  const lookForOthers = async () => {
    if (myRole() !== 'owner') return
    try {
      const found = await othersNewcomers()
      // Someone already listed keeps their card, and what has been typed in it.
      setOthers((before) => found.map((n) => before.find((b) => keyOf(b) === keyOf(n)) ?? n))
    } catch (error) {
      console.warn(error)
    }
  }

  let seen = ''
  const look = async () => {
    try {
      const found = await newcomers()
      // Only when someone new arrives or leaves: a new list would rebuild the cards.
      const signature = found.map((n) => `${n.invite.id}/${n.identity.accountId}`).join()
      if (signature === seen) return
      seen = signature
      setWaiting(found)
    } catch (error) {
      // Offline, or signed out: asked again shortly.
      console.warn(error)
    }
  }

  onSettled(() => {
    void look()
    void lookForOthers()
    const timer = setInterval(() => {
      void look()
      void lookForOthers()
    }, 4000)
    return () => clearInterval(timer)
  })

  return (
    <Screen title="Share this family" parent="/" tab="family">
      <Show when={otherTab()}>
        <p class="warning-text">Tawi is open in another tab. Close it to share from here.</p>
      </Show>
      <Warnings />
      <Show
        when={deviceRecord()?.kitSaved || !mayChange()}
        fallback={
          <section class="notice">
            <h2>First, save your recovery page</h2>
            <p>
              Your relatives will depend on this family. Save the page that gets you back in, then
              share.
            </p>
            <Button block href="/recovery-kit">
              Open the recovery page
            </Button>
          </section>
        }
      >
        <For each={waiting()}>
          {(newcomer) => <Waiting newcomer={newcomer} done={() => void look()} />}
        </For>
        <For each={others()}>
          {(newcomer) =>
            newcomer.invited ? (
              <WaitingOnOthers
                newcomer={newcomer}
                invited={newcomer.invited}
                done={() => void lookForOthers()}
              />
            ) : (
              <Unknown />
            )
          }
        </For>
        <For each={invites()}>{(pending) => <Invitation invite={pending} />}</For>
        <Show when={members().length > 0}>
          <h2>Who can see this family</h2>
          <ul class="list" aria-label="Members">
            <For each={members()}>
              {(member) => <Person member={member} mayRemove={myRole() === 'owner'} />}
            </For>
          </ul>
        </Show>
        {/* The form waits for the list above it, which would otherwise push it down mid-tap. */}
        <Show when={!deviceRecord()?.shared || members().length > 0}>
          <Show when={mayInvite()} fallback={<p>Only a keeper can invite relatives.</p>}>
            <InviteForm needsSecondKeeper={needsSecondKeeper()} />
          </Show>
        </Show>
      </Show>
    </Screen>
  )
}

const Share = () => <WithFamily>{() => <Sharing />}</WithFamily>

export default Share
