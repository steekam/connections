/** The new phone: shows a code, waits for the old phone, then asks "Is this you?". */
import { useNavigate } from '@solidjs/router'
import type { PendingDeviceLink } from '@tawi/crypto'
import { createSignal, onSettled, Show } from 'solid-js'
import { finishArrival, startPairing, type Arrival } from '../../account/account'
import { Screen } from '../../shell/screen'
import { status } from '../../state/family'
import { Button } from '../../ui/button'
import { ChooseLock } from './choose-lock'
import { Problem, QrCode, Working } from './parts'
import { AlreadyHere } from './sign-in'
import { explainFailure } from './task'

type Pending = PendingDeviceLink & { keyBundle: Uint8Array }

const LinkPhone = () => {
  const navigate = useNavigate()
  const [code, setCode] = createSignal('')
  const [pending, setPending] = createSignal<Pending>()
  const [arrival, setArrival] = createSignal<Arrival>()
  const [problem, setProblem] = createSignal('')
  const [openFailed, setOpenFailed] = createSignal(false)
  const hadAccount = status() === 'ready'
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const show = async (): Promise<void> => {
    try {
      const pairing = await startPairing()
      if (stopped) return
      setProblem('')
      setCode(pairing.qrText)
      const wait = async (): Promise<void> => {
        if (stopped) return
        // A code lasts two minutes, then a fresh one is shown.
        if (Date.now() >= pairing.expiresAt) return show()
        try {
          const answer = await pairing.collect()
          if (answer) {
            setCode('')
            setPending(() => answer)
            return
          }
        } catch (error) {
          setProblem(explainFailure(error))
        }
        timer = setTimeout(wait, 2000)
      }
      timer = setTimeout(wait, 2000)
    } catch (error) {
      setProblem(explainFailure(error))
      if (!stopped) timer = setTimeout(show, 30_000)
    }
  }

  onSettled(() => {
    if (!hadAccount) void show()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  })

  const yes = () => {
    const link = pending()!
    const account = link.confirm()
    account.identity.dispose()
    setArrival({
      accountId: account.accountId,
      umk: account.userMasterKey,
      keyBundle: link.keyBundle,
      name: link.accountName,
      trees: account.trees,
    })
    setPending(undefined)
  }

  const no = () => {
    pending()!.reject()
    window.location.assign('/welcome')
  }

  const finish = async (lock: { passkey: true } | { password: string }) => {
    const { trees = [] } = arrival()!
    if (await finishArrival(arrival()!, lock)) return navigate('/', { replace: true })
    let opened = false
    if (trees.length > 0) {
      try {
        const { openLinkedTree } = await import('../../sharing/invites')
        opened = await openLinkedTree(trees[0]!)
      } catch (error) {
        console.error(error)
        setProblem(
          'This phone is locked and has your account, but could not open the shared family. You can bring it back from a backup.',
        )
        setOpenFailed(true)
        return
      }
    }
    if (!opened) {
      // The old phone held no family to hand over: the server may still keep one for the account.
      try {
        const { bringFamilyBack } = await import('../../sharing/restore')
        opened = (await bringFamilyBack()).opened
      } catch (error) {
        console.warn(error)
      }
    }
    navigate(opened ? '/' : '/me/restore?arrived=1', { replace: true })
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen
        title={arrival() ? 'Lock this phone' : pending() ? 'Is this you?' : 'Use your other phone'}
        parent="/recover"
      >
        <Problem text={problem()} />
        <Show when={code()}>
          <ol class="steps">
            <li>Open Tawi on your old phone.</li>
            <li>
              Tap <strong>Me</strong>, then <strong>Add a new phone</strong>.
            </li>
            <li>Point its camera at this square.</li>
          </ol>
          <QrCode text={code()} label="Code for your old phone to scan" />
          <p>Never send a picture of this square to anyone.</p>
          <Working busy text="Waiting for your old phone…" />
        </Show>
        <Show when={pending()}>
          {(link) => (
            <>
              <p>
                This is the account of <strong>{link().accountName}</strong>.
              </p>
              <p>Check that your old phone shows the same numbers:</p>
              <p class="safety-code">{link().safetyCode}</p>
              <Button block onClick={yes}>
                Yes, it is me
              </Button>
              <Button variant="danger" onClick={no}>
                No, stop
              </Button>
            </>
          )}
        </Show>
        <Show when={openFailed()}>
          <Button block href="/me/restore?arrived=1">
            Bring my family back from a backup
          </Button>
        </Show>
        <Show when={arrival() && !openFailed()}>
          <ChooseLock
            askLogin={false}
            onPasskey={() => finish({ passkey: true })}
            onPassword={(password) => finish({ password })}
          />
        </Show>
      </Screen>
    </Show>
  )
}

export default LinkPhone
