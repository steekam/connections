import type { LifeStatus, NamePartType, PersonDetails, Sex } from '@tawi/domain'
import { For, Show, untrack, type ParentProps } from 'solid-js'
import type { DateForm } from '../data/forms'
import type { DraftErrors, PersonDraft } from '../data/person-draft'
import { ChoiceGroup } from '../ui/choice-group'
import { Disclosure } from '../ui/disclosure'
import { TextField } from '../ui/text-field'
import { DateFields } from './date-fields'

const OTHER_NAMES: { type: NamePartType; label: string; hint?: string }[] = [
  { type: 'patronymic', label: 'Father’s name, used as a name' },
  { type: 'matronymic', label: 'Mother’s name, used as a name' },
  { type: 'particle', label: 'Joining word', hint: 'Like “wa” or “ole”.' },
  { type: 'baptismal', label: 'Baptism name' },
  { type: 'nickname', label: 'Nickname' },
  { type: 'maiden', label: 'Family name before marriage' },
  { type: 'clan', label: 'Clan name, used as a name' },
  { type: 'generation', label: 'Age-set or generation name' },
  { type: 'honorific', label: 'Title', hint: 'Like Mzee or Mama.' },
  { type: 'other', label: 'Another name' },
]

export type PersonFieldsProps = {
  draft: PersonDraft
  onChange: (update: (draft: PersonDraft) => PersonDraft) => void
  errors: DraftErrors
  stored?: PersonDetails
  /** Puts everything but the name and sex behind "More about them"; for `self`, the sex too. */
  fold?: boolean
  /** The question above the sex choices; left out when the screen already knows. */
  askSex?: boolean
  /** The form is for the person holding the phone: no "are they living", and "you" for "they". */
  self?: boolean
}

const Folded = (props: ParentProps<{ fold: boolean; wrong: boolean; self: boolean }>) => (
  <Show when={props.fold} fallback={props.children}>
    <Disclosure label={props.self ? 'More about you' : 'More about them'} open={props.wrong}>
      {props.children}
    </Disclosure>
  </Show>
)

export const PersonFields = (props: ParentProps<PersonFieldsProps>) => {
  // The boxes keep what is typed; the draft only gives them their first value.
  const first = untrack(() => props.draft)
  const set = (patch: Partial<PersonDraft>) => props.onChange((d) => ({ ...d, ...patch }))
  const setName = (type: NamePartType, value: string) =>
    props.onChange((d) => ({ ...d, name: { ...d.name, [type]: value } }))
  const setDate = (moment: 'birth' | 'death', patch: Partial<DateForm>) =>
    props.onChange((d) => ({ ...d, [moment]: { ...d[moment], ...patch } }))

  const more = () => (
    <>
      <Disclosure
        label="Other names"
        open={OTHER_NAMES.some(({ type }) => Boolean(first.name[type]))}
      >
        <For each={OTHER_NAMES}>
          {(field) => (
            <TextField
              label={field.label}
              hint={field.hint}
              autocomplete="off"
              defaultValue={first.name[field.type]}
              onValueChange={(value) => setName(field.type, value)}
            />
          )}
        </For>
      </Disclosure>

      <Show when={props.askSex !== false}>
        <ChoiceGroup<Sex>
          legend="Sex"
          value={props.draft.sex}
          onValueChange={(sex) => set({ sex })}
          choices={[
            { value: 'female', label: 'Female' },
            { value: 'male', label: 'Male' },
            { value: 'intersex', label: 'Intersex' },
            { value: 'unknown', label: 'Not recorded' },
          ]}
        />
      </Show>
    </>
  )
  const folded = () => props.fold === true && props.self === true

  return (
    <>
      <TextField
        label="First name"
        hint="Write it the way your family says it."
        error={props.errors.name}
        autocomplete="off"
        defaultValue={first.name.given}
        onValueChange={(value) => setName('given', value)}
      />
      <TextField
        label="Family name"
        autocomplete="off"
        defaultValue={first.name.family}
        onValueChange={(value) => setName('family', value)}
      />
      {props.children}
      <Show when={!folded()}>{more()}</Show>
      <Folded
        fold={props.fold === true}
        self={props.self === true}
        wrong={Boolean(props.errors.birth ?? props.errors.death)}
      >
        <Show when={folded()}>{more()}</Show>
        <Show when={!props.self}>
          <ChoiceGroup<LifeStatus>
            legend="Living or deceased"
            value={props.draft.lifeStatus}
            onValueChange={(lifeStatus) => set({ lifeStatus })}
            choices={[
              { value: 'living', label: 'Living' },
              { value: 'deceased', label: 'Deceased' },
              { value: 'unknown', label: 'Not known' },
            ]}
          />
        </Show>
        <DateFields
          label="Year born"
          value={props.draft.birth}
          stored={props.stored?.birth.date}
          error={props.errors.birth}
          onChange={(patch) => setDate('birth', patch)}
        />
        <TextField
          label={props.self ? 'Where you were born' : 'Where they were born'}
          autocomplete="off"
          defaultValue={first.birthPlace}
          onValueChange={(birthPlace) => set({ birthPlace })}
        />
        <Show when={!props.self && props.draft.lifeStatus === 'deceased'}>
          <DateFields
            label="Year they died"
            value={props.draft.death}
            stored={props.stored?.death.date}
            error={props.errors.death}
            onChange={(patch) => setDate('death', patch)}
          />
          <TextField
            label="Where they died"
            autocomplete="off"
            defaultValue={first.deathPlace}
            onValueChange={(deathPlace) => set({ deathPlace })}
          />
        </Show>
        <TextField
          label="Clan"
          autocomplete="off"
          defaultValue={first.clan}
          onValueChange={(clan) => set({ clan })}
        />
        <Show when={!props.self}>
          <TextField
            label="Who told you this?"
            hint="So the family knows where it came from."
            autocomplete="off"
            defaultValue={first.toldBy}
            onValueChange={(toldBy) => set({ toldBy })}
          />
        </Show>
      </Folded>
    </>
  )
}
