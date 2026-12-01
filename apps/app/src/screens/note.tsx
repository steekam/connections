import { useParams } from '@solidjs/router'
import {
  addNote,
  editNote,
  newId,
  personDetails,
  removeNote,
  type NoteId,
  type PersonId,
} from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, Show } from 'solid-js'
import { explain, shortName } from '../data/words'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import { change, currentState, stamp, type Family } from '../state/family'
import { Button } from '../ui/button'
import { TextArea } from '../ui/text-area'
import { WithPerson } from './guards'

const NoteScreen = (props: { id: PersonId; family: Family; noteId?: NoteId }) => {
  const done = useReturn()
  const person = () => `/family/person/${props.id}`
  const name = shortName(currentState(), props.id)
  const note = props.noteId
    ? personDetails(currentState(), props.id).notes.find((n) => n.id === props.noteId)
    : undefined
  const [body, setBody] = createSignal(note?.body ?? '')
  const [error, setError] = createSignal('')

  const save = () => {
    const text = body().trim()
    if (!text) return setError('Type something first.')
    if (note && text === note.body) return done(person())
    const { createdBy, createdAt } = stamp()
    const result = change(
      note ? `Changed a note about ${name}.` : `Added a note about ${name}.`,
      (state) =>
        note
          ? editNote(state, note.id, text)
          : addNote(state, {
              id: newId('note'),
              about: { kind: 'person', id: props.id },
              author: createdBy,
              createdAt,
              body: text,
            }),
    )
    if (Result.isSuccess(result)) done(person())
    else setError(explain(currentState(), result.failure))
  }

  const remove = () => {
    change(`Removed a note about ${name}.`, (state) => removeNote(state, note!.id))
    done(person())
  }

  return (
    <Screen
      title={note ? `A note about ${name}` : `Add a note about ${name}`}
      crumbs={[props.family.state.meta.title]}
      parent={person()}
      tab="family"
      actions={
        <Button block type="submit" form={FORM_ID}>
          Save
        </Button>
      }
    >
      <TaskForm onSave={save}>
        <TextArea
          label="Note"
          hint="A story, where they lived, what they did."
          error={error()}
          defaultValue={note?.body}
          onValueChange={(value) => {
            setBody(value)
            setError('')
          }}
        />
      </TaskForm>
      <Show when={note}>
        <Button variant="secondary" block onClick={remove}>
          Remove this note
        </Button>
      </Show>
    </Screen>
  )
}

export const NotePage = () => {
  const params = useParams()

  return (
    <WithPerson>
      {(id, family) => (
        <NoteScreen id={id} family={family()} noteId={params.noteId as NoteId | undefined} />
      )}
    </WithPerson>
  )
}
