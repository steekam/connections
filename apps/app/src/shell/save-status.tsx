import { createSignal, Show } from 'solid-js'
import { saveStatus, writing } from '../state/save-status'
import { Sheet, SheetClose } from '../ui/dialog'
import { IconButton } from '../ui/icon-button'
import { CloudCheckIcon, PhoneSavedIcon } from '../ui/icons'

const words = {
  phone: {
    title: 'Saved on this phone',
    detail:
      'Everything you have done is kept on this phone. The locked copy goes online when you have internet.',
  },
  everywhere: {
    title: 'Saved everywhere',
    detail:
      'A locked copy is also kept online, so a lost phone does not lose your family, and your other phones and relatives get it.',
  },
  sending: {
    title: 'Sending your changes',
    detail: 'Everything is kept on this phone. The locked copy is on its way online.',
  },
  offline: {
    title: 'Waiting for internet',
    detail: 'Everything is kept on this phone. The locked copy goes online when you have internet.',
  },
  removed: {
    title: 'No longer shared with you',
    detail:
      'An owner has taken you out of this family. This phone keeps what it has. Nothing you change now reaches your relatives.',
  },
}

const captions = {
  phone: 'Saved',
  everywhere: 'Saved',
  sending: 'Sending',
  offline: 'Offline',
  removed: 'Not shared',
}

export const SaveStatusButton = () => {
  const [open, setOpen] = createSignal(false)
  const status = () => words[saveStatus()]

  return (
    <>
      <IconButton
        class="appbar-saved"
        label={status().title}
        busy={writing()}
        caption={captions[saveStatus()]}
        icon={
          <Show when={saveStatus() === 'everywhere'} fallback={<PhoneSavedIcon />}>
            <CloudCheckIcon />
          </Show>
        }
        onClick={() => setOpen(true)}
      />
      <Sheet open={open()} onOpenChange={setOpen} title={status().title}>
        <p>{status().detail}</p>
        <SheetClose>OK</SheetClose>
      </Sheet>
    </>
  )
}
