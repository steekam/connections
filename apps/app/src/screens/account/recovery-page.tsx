/** Print or save the recovery page, then say it is saved (screens.md, 3). */
import { useNavigate } from '@solidjs/router'
import type { RecoveryKit } from '@tawi/crypto'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { accountRow, newRecoveryPage, saveRecoveryPage } from '../../account/account'
import { Screen } from '../../shell/screen'
import { deviceRecord, family, status } from '../../state/family'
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
  const next = () => {
    const joining = pendingJoin() ?? deviceRecord()?.join
    navigate(joining ? '/j' : family() ? '/' : '/first-person', { replace: true })
  }

  onSettled(() => {
    if (status() === 'new') return navigate('/welcome', { replace: true })
    void task.run(async () => {
      setPage(await newRecoveryPage())
      const row = await accountRow()
      setNeedsPassword(replacing && !deviceRecord()?.kit && !!row?.password?.onServer)
    })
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
        <Button block disabled={!kept() || task.busy()} onClick={done}>
          Done
        </Button>
      }
    >
      <p>
        If you lose your phone, sign in on a new one and your family comes back. If you also lose
        your passkey, your password and this page, nobody can open it. Not even us.
      </p>
      <Show when={replacing}>
        <p class="warning-text">A new page stops your old page from working.</p>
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
              <QrCode text={current().qrText} label="Recovery code" />
              <ol class="recovery-words">
                <For each={current().words}>{(word) => <li>{word}</li>}</For>
              </ol>
            </section>
            <Show when={needsPassword()}>
              <PasswordField label="Your password" value={password()} onValueChange={setPassword} />
            </Show>
            <SettingSwitch
              label="I have printed or saved this page"
              checked={kept()}
              onCheckedChange={setKept}
            />
          </>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Button variant="quiet" onClick={next}>
        Remind me later
      </Button>
    </Screen>
  )
}

export default RecoveryPage
