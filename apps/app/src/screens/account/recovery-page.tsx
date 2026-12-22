/** Print or save the recovery page, then say it is saved (screens.md, 3). */
import { useNavigate } from '@solidjs/router'
import type { RecoveryKit } from '@tawi/crypto'
import { canStartWithMe } from '../../data/start-me'
import { createSignal, For, onSettled, Show } from 'solid-js'
import {
  accountRow,
  newRecoveryPage,
  savedRecoveryPage,
  saveRecoveryPage,
} from '../../account/account'
import { Screen } from '../../shell/screen'
import { IllustrationSlot } from '../../ui/illustration'
import { deviceRecord, family, status } from '../../state/family'
import { TRUSTED_RECOVERY } from '../../config'
import { pendingHelperLink } from '../../account/helper-pending'
import { pendingJoin } from '../../sharing/pending'
import { Button } from '../../ui/button'
import { SettingSwitch } from '../../ui/switch'
import { PasswordField, Problem, QrCode, Working } from './parts'
import { useTask } from './task'

type Page = { kit: RecoveryKit; words: string[]; qrText: string }

const asText = (words: string[]) =>
  [
    'TAWI RECOVERY PAGE',
    'If you lose your phone, sign in on a new one and your family comes back.',
    'If you also lose your passkey, your password and this page, nobody can open it. Not even us.',
    'Keep this like the spare key to your house. Anyone who has it can open your family.',
    'To use it: open Tawi, "I already have an account", "I cannot get in", "Use my recovery page".',
    ...(TRUSTED_RECOVERY
      ? [
          'If you lose this page too: "Ask my trusted people" on the same screen. Any two of the three people you chose can help you back in. It waits 24 hours, and your other phones and your email can stop it.',
        ]
      : []),
    '',
    ...words.map((word, i) => `${i + 1}. ${word}`),
    '',
  ].join('\n')

const RecoveryPage = () => {
  const navigate = useNavigate()
  const [page, setPage] = createSignal<Page>()
  const [kept, setKept] = createSignal(false)
  const [password, setPassword] = createSignal('')
  const [needsPassword, setNeedsPassword] = createSignal(false)
  const task = useTask()
  const replacing = deviceRecord()?.kitSaved === true
  // A page that is already saved is shown again; a new one is made only when asked for.
  const [showing, setShowing] = createSignal(replacing && !!deviceRecord()?.kit)
  const next = () => {
    if (showing()) return navigate('/me/ways', { replace: true })
    const joining = pendingJoin() ?? deviceRecord()?.join
    const helping = TRUSTED_RECOVERY ? pendingHelperLink() : undefined
    // Sign-up already asked for a name, so Home offers one tap to start; a backup can still be restored there.
    const home = family() || canStartWithMe() ? '/' : '/first-person'
    navigate(joining ? '/j' : helping ? '/h' : home, { replace: true })
  }

  /** True once a fresh page was asked for: any copy of an earlier one is useless. */
  const [afresh, setAfresh] = createSignal(false)

  const load = () =>
    task.run(async () => {
      setPage(showing() ? await savedRecoveryPage() : await newRecoveryPage(afresh()))
      const row = await accountRow()
      setNeedsPassword(replacing && !deviceRecord()?.kit && !!row?.password?.onServer)
    })

  onSettled(() => {
    if (status() === 'new') return navigate('/welcome', { replace: true })
    void load()
  })

  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([asText(page()!.words)], { type: 'text/plain' }))
    link.download = 'tawi-recovery-page.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }

  const done = () =>
    task.run(async () => {
      await saveRecoveryPage(page()!.kit, needsPassword() ? password() : undefined)
      next()
    })

  return (
    <Screen
      title="Your recovery page"
      parent="/"
      actions={
        <Show
          when={!showing()}
          fallback={
            <Button block onClick={next}>
              Done
            </Button>
          }
        >
          <Button block disabled={!kept() || task.busy()} onClick={done}>
            Done
          </Button>
        </Show>
      }
    >
      <IllustrationSlot name="locked" />
      <p>
        If you lose your phone, sign in on a new one and your family comes back. If you also lose
        your passkey, your password and this page, nobody can open it. Not even us.
      </p>
      <Show when={replacing && !showing()}>
        <p class="warning-text">
          {afresh()
            ? 'This is a new page. Once you press Done, throw away any earlier one.'
            : 'A new page stops your old page from working.'}
        </p>
      </Show>
      <Show when={TRUSTED_RECOVERY}>
        <p>
          You can also choose three people you trust. Any two of them together can help you back in
          if you lose both your phone and this page. Find it under Me, Ways back in.
        </p>
      </Show>
      <Problem text={task.problem()} />
      <Show when={page()}>
        {(current) => (
          <>
            <Button block variant="secondary" onClick={() => window.print()}>
              Print the page
            </Button>
            <Button variant="secondary" onClick={download}>
              Save it as a file
            </Button>
            <section class="recovery-sheet" aria-label="The recovery page">
              <h2>Tawi recovery page</h2>
              <p>Anyone who has this page can open your family. Keep it somewhere safe.</p>
              <Show when={TRUSTED_RECOVERY}>
                <p>
                  If you lose this page too, choose “Ask my trusted people” when you sign in: any
                  two of the three people you chose can help you back in.
                </p>
              </Show>
              <QrCode text={current().qrText} label="Recovery code" />
              <ol class="recovery-words">
                <For each={current().words}>{(word) => <li>{word}</li>}</For>
              </ol>
            </section>
            <Show when={needsPassword()}>
              <PasswordField label="Your password" value={password()} onValueChange={setPassword} />
            </Show>
            <Show when={!showing()}>
              <SettingSwitch
                label="I have printed or saved this page"
                checked={kept()}
                onCheckedChange={setKept}
              />
            </Show>
          </>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Show
        when={showing()}
        fallback={
          <Button variant="quiet" onClick={next}>
            Remind me later
          </Button>
        }
      >
        <Button
          variant="quiet"
          onClick={() => {
            setAfresh(true)
            setShowing(false)
            setPage(undefined)
            void load()
          }}
        >
          Make a new page instead
        </Button>
      </Show>
    </Screen>
  )
}

export default RecoveryPage
