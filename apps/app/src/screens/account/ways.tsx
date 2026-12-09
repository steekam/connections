/** Me > Ways back in: three ways, one next step (docs/product/recovery-and-backup-screens.md). */
import { valuesOf } from '@tawi/domain'
import { createSignal, For, onSettled, Show } from 'solid-js'
import {
  A_FEW_PEOPLE,
  PEOPLE,
  setStatus,
  trustedPeople,
  type SetStatus,
} from '../../account/trusted'
import { accountRow } from '../../account/account'
import { TRUSTED_RECOVERY } from '../../config'
import { Screen } from '../../shell/screen'
import { deviceRecord, family } from '../../state/family'
import { saveStatus } from '../../state/save-status'
import { Button } from '../../ui/button'
import { trackWay } from '../../support/telemetry'

const day = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })

/** Each kind is counted once per phone. */
const countOnce = (kind: Parameters<typeof trackWay>[0]) => {
  const key = `tawi-way-${kind}`
  try {
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, '1')
  } catch {
    return
  }
  trackWay(kind)
}

const Way = (props: {
  title: string
  detail: string
  done: boolean
  href?: string
  testId: string
  children?: unknown
}) => (
  <li class="way" data-testid={props.testId} data-done={props.done ? 'true' : 'false'}>
    <p class="row-title">
      {props.title} · <span class="way-state">{props.done ? 'Done' : 'Not yet'}</span>
    </p>
    <p class="row-detail">{props.detail}</p>
    {props.children as never}
    <Show when={props.href}>
      <a href={props.href}>{props.done ? 'Open' : 'Set up'}</a>
    </Show>
  </li>
)

const WaysBackIn = () => {
  const [status, setStatusNow] = createSignal<SetStatus>()
  const saved = () => deviceRecord()?.kitSaved === true
  const everywhere = () => saveStatus() === 'everywhere'
  const peopleInFamily = () =>
    family() ? valuesOf(family()!.state.persons).filter((person) => !person.removed).length : 0
  const trusted = () => trustedPeople()
  const set = () => status()?.set ?? null
  const accepted = () => set()?.trustees.filter((t) => t.accepted).length ?? 0
  const offered = () =>
    TRUSTED_RECOVERY && (trusted().length > 0 || peopleInFamily() >= A_FEW_PEOPLE)
  /** The ways the server knows, so a new phone can use them. */
  const [signIn, setSignIn] = createSignal('')

  onSettled(() => {
    void accountRow().then((row) => {
      const ways = [
        ...(row?.passkey?.onServer ? ['passkey'] : []),
        ...(row?.password?.onServer ? ['password'] : []),
      ]
      setSignIn(ways.length > 0 ? ` with your ${ways.join(' or ')}` : '')
    })
    if (saved()) countOnce('recovery-page')
    if (everywhere()) countOnce('locked-copy')
    if (!TRUSTED_RECOVERY) return
    void setStatus()
      .then(setStatusNow)
      .catch((error: unknown) => console.warn(error))
  })

  const topLine = () => {
    if (!saved()) return 'Save your recovery page'
    if (!everywhere()) return 'Your family is waiting to be saved on our servers'
    return 'Your family is safe'
  }

  /** The one most useful thing not yet done. */
  const next = (): { href: string; label: string } | undefined => {
    if (!saved()) return { href: '/recovery-kit', label: 'Save my recovery page' }
    if (offered() && !set()) {
      return {
        href: '/me/people',
        label: trusted().length === PEOPLE ? 'Make it official' : 'Choose people I trust',
      }
    }
    return undefined
  }

  return (
    <Screen
      title="Ways back in"
      parent="/me"
      tab="me"
      actions={
        <Show when={next()}>
          {(step) => (
            <Button block href={step().href}>
              {step().label}
            </Button>
          )}
        </Show>
      }
    >
      <p class="summary" role="status" data-testid="ways-summary">
        {topLine()}
      </p>
      <ul class="list ways" aria-label="Ways back in">
        <Way
          testId="way-page"
          title="Recovery page"
          done={saved()}
          href="/recovery-kit"
          detail={
            saved()
              ? 'Saved. Show it again if you need it.'
              : 'Twenty-four words that open your family on a new phone. Keep it like a spare key.'
          }
        />
        <Way
          testId="way-everywhere"
          title="Saved everywhere"
          done={everywhere()}
          detail={
            everywhere()
              ? `A locked copy is on our servers. On a new phone you sign in${signIn()} and your family returns.`
              : 'It is saved on this phone. The locked copy goes online when you have internet.'
          }
        />
        <Show when={offered()}>
          <Way
            testId="way-people"
            title="People I trust"
            done={set() !== null && accepted() === PEOPLE}
            href="/me/people"
            detail={
              set()
                ? `${accepted()} of ${PEOPLE} have said yes.`
                : trusted().length > 0
                  ? `${trusted().length} of ${PEOPLE} chosen.`
                  : 'Three people who, any two together, can help you back in.'
            }
          >
            <Show when={trusted().length > 0}>
              <ul class="way-people">
                <For each={trusted()}>
                  {(person) => (
                    <li>
                      {person.name}, confirmed {day(person.confirmedAt)}
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Way>
        </Show>
      </ul>
      <Show when={TRUSTED_RECOVERY && !offered()}>
        <p>
          When your family has a few people, you can choose three people you trust. Any two of them
          together can help you get back in.
        </p>
      </Show>
    </Screen>
  )
}

export default WaysBackIn
