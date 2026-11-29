import { createSignal, Show } from 'solid-js'
import { saveStatus, writing } from '../state/save-status'
import { Sheet, SheetClose } from '../ui/dialog'
import { IconButton } from '../ui/icon-button'
import { CloudCheckIcon, PhoneSavedIcon } from '../ui/icons'

const words = {
  phone: {
    title: 'Saved on this phone',
    detail: 'Everything you have done is kept on this phone. It stays here even without internet.',
  },
  everywhere: {
    title: 'Saved everywhere',
    detail: 'A locked copy is also kept online, so your other phones and your relatives get it.',
  },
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
        caption="Saved"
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
