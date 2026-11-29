import { createSignal } from 'solid-js'
import { canReadAloud, reading, readScreen, stopReading } from '../state/read-aloud'
import { MenuIcon, SpeakerIcon, TextSizeIcon } from '../ui/icons'
import { ActionMenu, type MenuAction } from '../ui/menu'
import { TextSizeSheet } from './text-size'

/** The header menu on every screen. "Read this to me" is rule 7 of screens.md. */
export const HeaderMenu = (props: { extra?: MenuAction[] }) => {
  const [sizeOpen, setSizeOpen] = createSignal(false)
  const actions = (): MenuAction[] => [
    ...(canReadAloud()
      ? [
          {
            label: reading() ? 'Stop reading' : 'Read this to me',
            icon: SpeakerIcon,
            onSelect: () => (reading() ? stopReading() : readScreen()),
          },
        ]
      : []),
    { label: 'Writing size', icon: TextSizeIcon, onSelect: () => setSizeOpen(true) },
    ...(props.extra ?? []),
  ]

  return (
    <>
      <ActionMenu label="Menu" caption="Menu" icon={<MenuIcon />} actions={actions()} />
      <TextSizeSheet open={sizeOpen()} onOpenChange={setSizeOpen} />
    </>
  )
}
