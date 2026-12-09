/** Loads the sharing notices only where there is someone to tell about. */
import { createMemo, Errored, lazy, Loading, Show } from 'solid-js'
import { ASK_THEIR_SIDE } from '../config'
import { deviceRecord, mayChange } from '../state/family'

const load = () => import('./sharing/home-notices')
const Waiting = lazy(() => load().then((m) => ({ default: m.Waiting })))
const ViewOnly = lazy(() => load().then((m) => ({ default: m.ViewOnly })))
const Answers = lazy(() => import('./sharing/answers-notice'))

export const WaitingNotice = () => {
  const invited = createMemo(
    () => deviceRecord()?.invites?.some((invite) => invite.expiresAt > Date.now()) ?? false,
  )
  return (
    <Show when={invited()}>
      <Errored fallback={() => null}>
        <Loading>
          <Waiting />
        </Loading>
      </Errored>
    </Show>
  )
}

/** Only for those who may change the family, and only once this phone has made a link. */
export const AnswersWaiting = () => (
  <Show when={ASK_THEIR_SIDE && mayChange() && deviceRecord()?.formLinks?.length}>
    <Errored fallback={() => null}>
      <Loading>
        <Answers />
      </Loading>
    </Errored>
  </Show>
)

export const ViewOnlyNote = () => (
  <Show when={!mayChange()}>
    <Errored fallback={() => null}>
      <Loading>
        <ViewOnly />
      </Loading>
    </Errored>
  </Show>
)
