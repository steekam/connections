/** What relatives sent through "Ask for their side": an owner or editor adds it, or not. */
import { displayName, type Suggestion, type TreeState } from '@tawi/domain'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { nameOf, possessive } from '../../data/words'
import { answerSuggestion, collectAnswers, type Answers } from '../../sharing/answers'
import { Screen } from '../../shell/screen'
import { family, mayChange } from '../../state/family'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'
import { showToast } from '../../ui/toast'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { WithFamily } from '../guards'
import { explainSharing } from './explain'

/** The names of the people a suggestion would add. */
const added = (state: TreeState, { proposedBy, createdAt, changes }: Suggestion) =>
  new Map(
    changes.flatMap((change) => {
      if (change.op !== 'addPerson') return []
      const person = { ...change.draft, createdBy: proposedBy, createdAt }
      return [[person.id, displayName(person, state.meta.settings.nameOrder)] as const]
    }),
  )

/** Plain sentences: "Aunt Mary says Wanjiru’s partner is Joseph". */
const sentences = (state: TreeState, suggestion: Suggestion): string[] => {
  const from = suggestion.evidence?.name ?? 'A relative'
  const newPeople = added(state, suggestion)
  const unlinked = new Map(newPeople)
  const named = (id: Parameters<typeof nameOf>[1]) => {
    unlinked.delete(id)
    return newPeople.get(id) ?? nameOf(state, id)
  }
  const links = suggestion.changes.flatMap((change) => {
    if (change.op === 'addUnion') {
      const { partnerA, partnerB } = change.draft
      return [`${from} says ${possessive(named(partnerA))} partner is ${named(partnerB)}`]
    }
    if (change.op === 'addParentLink') {
      const { parentId, childId } = change.draft
      return [`${from} says ${possessive(named(childId))} parent is ${named(parentId)}`]
    }
    return []
  })
  return [
    ...[...unlinked.values()].map((name) =>
      name === from ? `${from} asks to be added to the family` : `${from} says to add ${name}`,
    ),
    ...links,
  ]
}

const ReviewSuggestions = () => (
  <WithFamily>
    {() => {
      const [answers, setAnswers] = createSignal<Answers>()
      const task = useTask(explainSharing)
      const reload = async () => setAnswers(await collectAnswers())
      onSettled(() => {
        if (mayChange()) void task.run(reload)
      })
      const answer = (view: Answers['waiting'][number], accept: boolean) =>
        task.run(async () => {
          const names = [...added(family()!.state, view.suggestion).values()].join(' and ')
          const result = await answerSuggestion(view, accept, `Added ${names} to your family.`)
          if (result === 'refused') showToast('That could not be added. Nothing was changed.')
          else if (!accept) showToast('Not added. Your family is as it was.')
          await reload()
        })

      return (
        <Screen title="Review suggestions" parent="/" tab="family">
          <Show
            when={mayChange()}
            fallback={<p class="note">Only an owner or editor of this family can review.</p>}
          >
            <Show when={answers()?.locked.length}>
              <p class="note">To review, ask an owner to let you see family details.</p>
            </Show>
            <Show when={answers() && !answers()!.waiting.length && !answers()!.locked.length}>
              <EmptyState illustration="empty-family" title="Nothing to review">
                <p>When a relative answers your link, you will see it here.</p>
              </EmptyState>
            </Show>
            <ul class="check-list">
              <For each={answers()?.waiting ?? []}>
                {(view) => (
                  <li class="check-card">
                    <For each={sentences(family()!.state, view.suggestion)}>
                      {(sentence) => (
                        <p class="check-message">
                          <span>{sentence}</span>
                        </p>
                      )}
                    </For>
                    <div class="check-actions">
                      <Button block disabled={task.busy()} onClick={() => answer(view, true)}>
                        Add to the family
                      </Button>
                      <Button
                        block
                        variant="secondary"
                        disabled={task.busy()}
                        onClick={() => answer(view, false)}
                      >
                        Do not add
                      </Button>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Working busy={task.busy()} />
          <Problem text={task.problem()} />
        </Screen>
      )
    }}
  </WithFamily>
)

export default ReviewSuggestions
