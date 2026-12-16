/** "Save a backup" and "Restore from backup" (brief 25). */
import { useNavigate, useLocation } from '@solidjs/router'
import {
  passwordWeakness,
  recoveryKitFromWords,
  type BackupInfo,
  type BackupSecret,
} from '@tawi/crypto'
import { createSignal, onSettled, Show } from 'solid-js'
import { backupKind, handOver, makeBackup, restoreBackup, storedSecret } from '../../account/backup'
import { Screen } from '../../shell/screen'
import { family, status } from '../../state/family'
import { Button } from '../../ui/button'
import { showToast } from '../../ui/toast'
import { TextArea } from '../../ui/text-area'
import { PasswordField, Problem, Working } from './parts'
import { explainFailure, useTask } from './task'
import { dayLine } from '../../data/format'

export const SaveBackup = () => {
  const [kit, setKit] = createSignal<BackupSecret>()
  const [password, setPassword] = createSignal('')
  const [saved, setSaved] = createSignal('')
  const task = useTask()
  onSettled(() => void task.run(async () => setKit(await storedSecret())))

  const save = () => {
    const secret = kit() ?? { password: password() }
    if ('password' in secret && passwordWeakness(secret.password)) {
      return task.setProblem('Choose a longer password: a few words you can remember.')
    }
    void task.run(async () => {
      const { file, missingPhotos } = await makeBackup(secret)
      setSaved(
        (await handOver(file)) === 'shared'
          ? 'Your backup was sent.'
          : `Your backup is in your downloads: ${file.name}`,
      )
      if (missingPhotos > 0) {
        task.setProblem(
          `${missingPhotos === 1 ? '1 photo is' : `${missingPhotos} photos are`} not in this backup, because Tawi could not fetch ${missingPhotos === 1 ? 'it' : 'them'}. Check your internet, then save again.`,
        )
      }
    })
  }

  return (
    <Screen
      title="Save a backup"
      crumbs={['Me']}
      parent="/me"
      tab="me"
      actions={
        <Show when={family()}>
          <Button block disabled={task.busy()} onClick={save}>
            Save a backup
          </Button>
        </Show>
      }
    >
      <Show when={family()} fallback={<p>Add your family first. Then you can save it.</p>}>
        <p>
          The backup is locked. You can keep it in Google Drive, iCloud, email or anywhere else:
          nobody can read it there.
        </p>
        <Show
          when={kit()}
          fallback={
            <>
              <p>Choose a password for this backup. You need it to open the backup again.</p>
              <PasswordField
                label="Backup password"
                isNew
                value={password()}
                onValueChange={setPassword}
              />
            </>
          }
        >
          <p>Your recovery page opens it.</p>
        </Show>
        <Problem text={task.problem()} />
        <p role="status">{saved()}</p>
        <Working busy={task.busy()} />
      </Show>
    </Screen>
  )
}

const restoreProblem = (error: unknown): string => {
  const message = (error as Error)?.message
  if (message === 'other-family') {
    return 'This backup is of another family. This phone holds a family that is shared, and a shared family cannot take a second one.'
  }
  if (message === 'view-only') {
    return 'You can look at this family but not change it, so a backup cannot be added to it.'
  }
  return explainFailure(error)
}

export const RestoreBackup = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const arrived = () => new URLSearchParams(location.search).has('arrived')
  const why = () => new URLSearchParams(location.search).get('why')
  const [file, setFile] = createSignal<File>()
  const [info, setInfo] = createSignal<BackupInfo>()
  const [needsWords, setNeedsWords] = createSignal(false)
  const [secretText, setSecretText] = createSignal('')
  const task = useTask(restoreProblem)

  onSettled(() => {
    if (status() === 'new') navigate('/welcome', { replace: true })
  })

  const restore = async (secret: BackupSecret) => {
    const added = await restoreBackup(secret, file()!)
    if (added !== undefined) {
      showToast(
        added === 0
          ? 'Everything in this backup is already in your family.'
          : `Added ${added} ${added === 1 ? 'person' : 'people'} from the backup.`,
      )
    }
    navigate('/', { replace: true })
  }

  const chosen = (event: Event) => {
    const picked = (event.currentTarget as HTMLInputElement).files?.[0]
    if (!picked) return
    setFile(picked)
    setInfo(undefined)
    setNeedsWords(false)
    void task.run(async () => {
      try {
        setInfo(await backupKind(picked))
      } catch {
        task.setProblem('That is not a Tawi backup.')
      }
    })
  }

  const open = () =>
    task.run(async () => {
      if (info()!.keySource === 'password') return restore({ password: secretText() })
      if (needsWords()) {
        return restore({ recoveryKit: await recoveryKitFromWords(secretText()) })
      }
      const stored = await storedSecret()
      try {
        if (stored) return await restore(stored)
      } catch {
        // Made with an earlier recovery page.
      }
      setNeedsWords(true)
    })

  return (
    <Screen
      title={arrived() ? 'Bring your family back' : 'Restore from backup'}
      parent="/me"
      tab="me"
      actions={
        <Show when={info()}>
          <Button block disabled={task.busy()} onClick={open}>
            Restore
          </Button>
        </Show>
      }
    >
      <Show when={arrived() && why()}>
        <p role="status">
          {why() === 'refused'
            ? 'The server showed a family that does not match what your account last saw, so Tawi did not open it. Do not type anything into it. Use a backup file, or your other phone.'
            : why() === 'offline'
              ? 'Tawi could not reach your family on our servers. Check your internet and sign in again, or use a backup file.'
              : why() === 'unchecked'
                ? 'Your account has a family that was shared with you, and this phone cannot check it without your other phone. Use your other phone, or a backup file.'
                : 'There is no family on our servers for this account yet. If you have a backup file, choose it.'}
        </p>
      </Show>
      <p>Choose your backup file. It ends in “.tawi”.</p>
      <label class="file-field">
        <span>Backup file</span>
        <input type="file" onChange={chosen} />
      </label>
      <Show when={info()}>
        {(current) => (
          <>
            <p>Saved on {dayLine(current().createdAt)}.</p>
            <Show when={current().keySource === 'password'}>
              <PasswordField
                label="Backup password"
                value={secretText()}
                onValueChange={setSecretText}
              />
            </Show>
            <Show when={needsWords()}>
              <TextArea label="The 24 words on your recovery page" onValueChange={setSecretText} />
            </Show>
          </>
        )}
      </Show>
      <Problem text={task.problem()} />
      <Working busy={task.busy()} />
      <Show when={arrived()}>
        <Button variant="quiet" href="/">
          I have no backup
        </Button>
      </Show>
    </Screen>
  )
}
