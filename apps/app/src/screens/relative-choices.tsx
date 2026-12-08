import { createSignal, Show } from 'solid-js'
import { shortName } from '../data/words'
import type { PersonId } from '@tawi/domain'
import { settings } from '../state/settings'
import type { Family } from '../state/family'
import { Button, type ButtonVariant } from '../ui/button'
import { Sheet } from '../ui/dialog'
import { List, ListRow } from '../ui/list'

/** The ways to add a relative of one person. */
export const RelativeChoices = (props: { id: PersonId }) => {
  const base = () => `/family/person/${props.id}`
  return (
    <List>
      <ListRow href={`${base()}/add/parent`} title="A parent" detail="Mother or father" />
      <ListRow href={`${base()}/add/partner`} title="A husband, wife or partner" />
      <ListRow href={`${base()}/add/child`} title="A child" />
      <ListRow href={`${base()}/add/sibling`} title="A brother or sister" />
      <ListRow
        href={`${base()}/relationship`}
        title="Someone already in the family"
        detail="Link two people"
      />
    </List>
  )
}

/**
 * "Add a relative". Simple mode goes to a page of choices, one task per screen. Otherwise the
 * choices open in a sheet over the page, so adding does not leave it.
 */
export const AddRelativeButton = (props: {
  id: PersonId
  family: Family
  label?: string
  variant?: ButtonVariant
  block?: boolean
}) => {
  const [open, setOpen] = createSignal(false)
  const label = () => props.label ?? 'Add a relative'
  return (
    <Show
      when={!settings().simpleMode}
      fallback={
        <Button
          variant={props.variant}
          block={props.block}
          href={`/family/person/${props.id}/add-relative`}
        >
          {label()}
        </Button>
      }
    >
      <Button
        variant={props.variant ?? 'secondary'}
        block={props.block}
        onClick={() => setOpen(true)}
      >
        {label()}
      </Button>
      <Sheet
        open={open()}
        onOpenChange={setOpen}
        title={`Add a relative of ${shortName(props.family.state, props.id)}`}
      >
        <RelativeChoices id={props.id} />
      </Sheet>
    </Show>
  )
}
