import { createSignal } from 'solid-js'
import { undoable, undoStack } from '../state/app-undo'
import { MenuIcon, TextSizeIcon } from '../ui/icons'
import { ActionMenu, type MenuAction } from '../ui/menu'
import { TextSizeSheet } from './text-size'

/** The header menu on every screen. */
export const HeaderMenu = (props: { extra?: MenuAction[] }) => {
  const [sizeOpen, setSizeOpen] = createSignal(false)
  const actions = (): MenuAction[] => [
    { label: 'Writing size', icon: TextSizeIcon, onSelect: () => setSizeOpen(true) },
    { label: 'Something’s wrong?', href: '/feedback' },
    ...(undoable() > 0
      ? [{ label: 'Undo the last change', onSelect: () => void undoStack.undoLast() }]
      : []),
    ...(props.extra ?? []),
  ]

  return (
    <>
      <ActionMenu label="Menu" caption="Menu" icon={<MenuIcon />} actions={actions()} />
      <TextSizeSheet open={sizeOpen()} onOpenChange={setSizeOpen} />
    </>
  )
}
