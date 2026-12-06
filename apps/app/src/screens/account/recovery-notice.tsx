/** On every open phone: someone asked to get into this account, or a person asks for your help. */
import { createSignal, For, onSettled } from 'solid-js'
import {
  explainTrusted,
  itWasMe,
  pendingNotices,
  stopOwnRequest,
  type Notices,
  type OwnRequest,
} from '../../account/trusted'
import { deviceRecord } from '../../state/family'
import { saveStatus } from '../../state/save-status'
import { Button } from '../../ui/button'
import { Problem } from './parts'
import { explainFailure, useTask } from './task'

/** Only an account the server holds a copy for, or one that helps somebody, has anything to ask. */
const worthAsking = () => {
  const trusted = deviceRecord()?.trusted
  return (
    saveStatus() === 'everywhere' ||
    (trusted?.held?.length ?? 0) > 0 ||
    Object.keys(trusted?.owners ?? {}).length > 0
  )
}

const IDLE_MS = 60_000
const ALERT_MS = 20_000

const Own = (props: { request: OwnRequest; changed: () => void }) => {
  const task = useTask((error) => explainTrusted(error) ?? explainFailure(error))
  const act = (work: () => Promise<void>) =>
    task.run(async () => {
      await work()
      props.changed()
    })
  return (
    <section class="notice" role="alert" aria-label="Someone asked to get into your family">
      <h2>Someone asked to get into your family</h2>
      <p>
        {props.request.responses} of {props.request.needed} of your trusted people have said yes so
        far. If this was not you, stop it now.
      </p>
      <Button
        block
        disabled={task.busy()}
        onClick={() => act(() => stopOwnRequest(props.request.id))}
      >
        Stop this
      </Button>
      <Button
        variant="secondary"
        disabled={task.busy()}
        onClick={() => act(() => itWasMe(props.request))}
      >
        Yes, it was me
      </Button>
      <Problem text={task.problem()} />
    </section>
  )
}

const RecoveryNotice = () => {
  const [notices, setNotices] = createSignal<Notices>({ own: [], helping: [] })
  const look = async () => {
    try {
      setNotices(await pendingNotices())
    } catch (error) {
      // Offline or signed out: asked again shortly.
      console.warn(error)
    }
  }

  onSettled(() => {
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    const loop = async () => {
      if (stopped) return
      if (document.visibilityState === 'visible' && worthAsking()) await look()
      const busy = notices().own.length + notices().helping.length > 0
      timer = setTimeout(loop, busy ? ALERT_MS : IDLE_MS)
    }
    timer = setTimeout(loop, 3000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  })

  return (
    <>
      <For each={notices().own}>{(request) => <Own request={request} changed={look} />}</For>
      <For each={notices().helping}>
        {(entry) => (
          <section class="notice" role="status" aria-label={`${entry.ownerName} asks for help`}>
            <h2>{entry.ownerName} asked for your help to get back in</h2>
            <p>Call them first, then answer.</p>
            <Button block href={`/helping/${entry.id}`}>
              Help {entry.ownerName}
            </Button>
          </section>
        )}
      </For>
    </>
  )
}

export default RecoveryNotice
