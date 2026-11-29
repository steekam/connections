import { For } from 'solid-js'

// The hero diagram from docs/brand/brand-board.html: two lines of descent that meet at one
// shared great-grandparent. Real text, so it grows with the writing size.
const lines = [
  [
    { name: 'Njeri', role: 'your grandmother' },
    { name: 'Wambui', role: 'your mother' },
    { name: 'You' },
  ],
  [
    { name: 'Mwangi', role: 'her grandfather' },
    { name: 'Gitonga', role: 'her father' },
    { name: 'Wanjiru' },
  ],
]

export const RelationExample = () => (
  <figure class="relation">
    <figcaption>
      <span class="relation-question">Example: who is Wanjiru to me?</span>
      <strong class="relation-answer">Your second cousin.</strong>
    </figcaption>
    <p class="relation-shared">
      <span class="visually-hidden">You share a great-grandfather: </span>
      Kamau wa Njoroge
    </p>
    <div class="relation-fork" aria-hidden="true" />
    <div class="relation-lines">
      <For each={lines}>
        {(line) => (
          <ol>
            <For each={line}>
              {(step) => (
                <li>
                  <strong>{step.name}</strong>
                  {step.role ? <span>{step.role}</span> : null}
                </li>
              )}
            </For>
          </ol>
        )}
      </For>
    </div>
  </figure>
)
