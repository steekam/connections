/** Loads the sharing notices only where there is someone to tell about. */
import { createMemo, Errored, lazy, Loading, Show } from 'solid-js'
import { ASK_THEIR_SIDE } from '../config'
import { deviceRecord, mayChange } from '../state/family'

const load = () => import('./sharing/home-notices')
const Waiting = lazy(() => load().then((m) => ({ default: m.Waiting })))
const ViewOnly = lazy(() => load().then((m) => ({ default: m.ViewOnly })))
const Answers = lazy(() => import('./sharing/answers-notice'))

export const WaitingNotice = () => {
  // Any keeper may let in whoever used an invite, so it need not be one of this phone's.
  const mayLetIn = createMemo(() => deviceRecord()?.shared === true && mayChange())
  return (
    <Show when={mayLetIn()}>
      <Errored fallback={() => null}>
        <Loading>
          <Waiting />
        </Loading>
      </Errored>
    </Show>
  )
}

/** Only for those who may change the family. A link made on any keeper's phone may be answered. */
export const AnswersWaiting = () => (
  <Show when={ASK_THEIR_SIDE && mayChange() && deviceRecord()?.shared}>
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
