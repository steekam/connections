import { settings, updateSettings, type TextSize } from '../state/settings'
import { ChoiceGroup } from '../ui/choice-group'
import { Sheet, SheetClose } from '../ui/dialog'

export const TextSizeChoices = () => (
  <ChoiceGroup<TextSize>
    legend="Writing size"
    value={settings().textSize}
    onValueChange={(textSize) => updateSettings({ textSize })}
    choices={[
      { value: 'base', label: 'Normal' },
      { value: 'bigger', label: 'Bigger' },
      { value: 'biggest', label: 'Biggest' },
    ]}
  />
)

export const TextSizeSheet = (props: { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <Sheet
    open={props.open}
    onOpenChange={(open) => props.onOpenChange(open)}
    title="Is this writing easy to read?"
    description="Choose the size that suits you. You can change it any time."
  >
    <TextSizeChoices />
    <SheetClose>Done</SheetClose>
  </Sheet>
)
