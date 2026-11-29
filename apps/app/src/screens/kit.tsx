import { createSignal } from 'solid-js'
import { Screen } from '../shell/screen'
import { undoStack } from '../state/app-undo'
import {
  ActionMenu,
  Button,
  ChoiceGroup,
  ChoiceList,
  IconButton,
  List,
  ListRow,
  MenuIcon,
  PencilIcon,
  PersonAvatar,
  SearchField,
  SettingSwitch,
  ShareIcon,
  Sheet,
  SheetClose,
  SwitcherTabs,
  TextField,
} from '../ui'

/** The UI kit on one page, for builders and browser tests. Nothing links here. */
const Kit = () => {
  const [sheetOpen, setSheetOpen] = createSignal(false)
  const [on, setOn] = createSignal(false)
  const [size, setSize] = createSignal<'a' | 'b'>('a')
  const [added, setAdded] = createSignal(false)

  const add = () => {
    setAdded(true)
    undoStack.push({
      message: 'Added Njeri as Kamau’s daughter.',
      undo: () => {
        setAdded(false)
      },
    })
  }

  return (
    <Screen
      title="UI kit"
      parent="/"
      actions={
        <Button block onClick={add}>
          Add Njeri
        </Button>
      }
    >
      <p>{added() ? 'Njeri is in the family.' : 'Njeri is not added yet.'}</p>
      <Button variant="secondary" onClick={() => setSheetOpen(true)}>
        Open a sheet
      </Button>
      <Sheet
        open={sheetOpen()}
        onOpenChange={setSheetOpen}
        title="Stop sharing with Achieng?"
        description="Achieng will not see new changes. What they already saw may still be on their phone."
      >
        <SheetClose>Keep sharing</SheetClose>
      </Sheet>
      <Button variant="danger" onClick={() => undefined}>
        Remove
      </Button>
      <Button variant="quiet" onClick={() => undefined}>
        Skip for now
      </Button>
      <Button variant="secondary" disabled>
        Not available yet
      </Button>
      <div class="kit-row">
        <IconButton label="Change name" caption="Change" icon={<PencilIcon />} />
        <ActionMenu
          label="Person actions"
          caption="Actions"
          icon={<MenuIcon />}
          actions={[
            { label: 'Change', onSelect: () => undefined },
            { label: 'Share', icon: ShareIcon, href: '/family/share' },
          ]}
        />
      </div>
      <TextField label="First name" hint="The way your family says it." />
      <TextField label="Birth year" inputmode="numeric" error="Type a year, like 1945." />
      <SearchField label="Find a relative" />
      <SettingSwitch label="Still living" checked={on()} onCheckedChange={setOn} />
      <ChoiceGroup<'a' | 'b'>
        legend="How is Njeri Kamau’s child?"
        value={size()}
        onValueChange={setSize}
        choices={[
          { value: 'a', label: 'Born to him' },
          { value: 'b', label: 'Adopted' },
        ]}
      />
      <ChoiceList
        label="Who is the other parent?"
        defaultValue="wanjiku"
        choices={[
          { value: 'wanjiku', label: 'Wanjiku', detail: 'Kamau’s wife' },
          { value: 'else', label: 'Someone else' },
          { value: 'unknown', label: 'Not known' },
        ]}
      />
      <SwitcherTabs
        label="How to see the family"
        defaultValue="list"
        items={[
          { value: 'list', label: 'List', content: () => <p>The family as a list.</p> },
          { value: 'tree', label: 'Tree', content: () => <p>The family as a tree.</p> },
        ]}
      />
      <List label="People">
        <ListRow
          href="/family/person/wanjiku"
          title="Wanjiku"
          detail="your mother"
          leading={<PersonAvatar name="Wanjiku" tone="saffron" />}
        />
      </List>
      <PersonAvatar name="Kamau wa Njoroge" tone="leaf" large />
    </Screen>
  )
}

export default Kit
