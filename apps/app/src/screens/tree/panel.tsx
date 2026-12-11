/**
 * The panel of whoever is selected on the tree. On a wide window it is a column at the right with
 * "Add a relative"; on a phone it is a bar at the foot. The add form opens in the same place and
 * covers nothing else: no backdrop, so the place the new person will take stays in sight.
 */
import { personDetails, type PersonId } from '@tawi/domain'
import type { JSX } from '@solidjs/web'
import { createUniqueId, For, lazy, onSettled, Show } from 'solid-js'
import { lifeYears } from '../../data/format'
import { nameOf, ordinal, shortName } from '../../data/words'
import { tieToMe } from '../../finder/client'
import { TaskForm } from '../../forms/task-form'
import type { Family } from '../../state/family'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'
import { CloseIcon, PlusIcon } from '../../ui/icons'
import { retryImport } from '../../support/retry-import'
import type { FormShellProps } from '../add-relative'
import { partnersOf, type Adding } from './adding'
import type { Point } from './points'
import type { Inset } from './viewport'

export type Couple = { a: PersonId; b: PersonId; married: boolean; children: number }

const RelativeForm = lazy(() =>
  retryImport(() => import('../add-relative')).then((m) => ({ default: m.RelativeForm })),
)

/** Tells the tree how much of its window the panel covers. */
const Frame = (props: {
  label: string
  wide: boolean
  form?: boolean
  onInset: (inset: Inset) => void
  onEscape: () => void
  children: JSX.Element
}) => {
  let panel!: HTMLElement
  onSettled(() => {
    const observer = new ResizeObserver(() => {
      props.onInset(
        props.wide
          ? { right: panel.offsetWidth, bottom: 0 }
          : { right: 0, bottom: panel.offsetHeight },
      )
    })
    observer.observe(panel)
    return () => {
      observer.disconnect()
      props.onInset({ right: 0, bottom: 0 })
    }
  })
  return (
    <aside
      class={[
        'tree-panel',
        { 'tree-panel-side': props.wide, 'tree-panel-form': props.form === true },
      ]}
      ref={(el) => (panel = el)}
      aria-label={props.label}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === 'Escape') props.onEscape()
      }}
    >
      {props.children}
    </aside>
  )
}

const Head = (props: { title: string; line: string; onClose: () => void }) => (
  <div class="tree-panel-head">
    <div>
      <h2 class="tree-panel-title">{props.title}</h2>
      <Show when={props.line}>
        <p class="tree-panel-line">{props.line}</p>
      </Show>
    </div>
    <IconButton label="Close" icon={<CloseIcon />} onClick={() => props.onClose()} />
  </div>
)

type Common = {
  family: Family
  wide: boolean
  mayAdd: boolean
  /** The add buttons the chart had no clear room for. A wide panel lists them all anyway. */
  crowded: Point[]
  onInset: (inset: Inset) => void
  onClose: () => void
  onAdd: (adding: Adding) => void
}

const Crowded = (props: Pick<Common, 'wide' | 'crowded' | 'onAdd'>) => (
  <Show when={!props.wide && props.crowded.length > 0}>
    <div class="tree-panel-actions" role="group" aria-label="Add a relative">
      <For each={props.crowded}>
        {(point) => (
          <Button
            variant="secondary"
            icon={<PlusIcon />}
            aria-label={point.label}
            onClick={() => props.onAdd(point.adding)}
          >
            {point.caption}
          </Button>
        )}
      </For>
    </div>
  </Show>
)

export const PersonPanel = (
  props: Common & {
    id: PersonId
    /** True while the tree shows only this person's branch. */
    focused: boolean
    onFocus: () => void
    /** The first family's hint is above the panel, so the panel stays short. */
    hinted: boolean
  },
) => {
  const state = () => props.family.state
  // "about 1920 – 1998" breaks nowhere, so the years go to the next line whole.
  const line = () =>
    [
      tieToMe(props.family, props.id),
      lifeYears(personDetails(state(), props.id)).replaceAll(' ', '\u00a0'),
    ]
      .filter(Boolean)
      .join(' · ')
  const rows = (): { label: string; hint?: string; adding: Adding }[] => {
    const id = props.id
    const partners = partnersOf(props.family, id)
    const add = (relative: Adding['relative']) => ({ relative, id })
    return [
      { label: 'Parent', adding: add('parent') },
      {
        label: 'Partner',
        adding: add('partner'),
        ...(partners.length > 0 ? { hint: `${ordinal(partners.length + 1)} partner` } : {}),
      },
      { label: 'Brother or sister', adding: add('sibling') },
      ...(partners.length > 1
        ? partners.map((partner) => ({
            label: `Child with ${shortName(state(), partner)}`,
            adding: { relative: 'child' as const, id, otherParent: partner },
          }))
        : [{ label: 'Child', adding: add('child') }]),
    ]
  }

  return (
    <Frame
      label="Selected person"
      wide={props.wide}
      onInset={props.onInset}
      onEscape={props.onClose}
    >
      <Head title={nameOf(state(), props.id)} line={line()} onClose={props.onClose} />
      <Crowded wide={props.wide} crowded={props.crowded} onAdd={props.onAdd} />
      <div class="tree-panel-actions">
        <Button variant="secondary" href={`/family/person/${props.id}`}>
          Open page
        </Button>
        <Show when={props.mayAdd}>
          <Button variant="secondary" href={`/family/person/${props.id}/edit`}>
            Edit
          </Button>
        </Show>
        <Show when={props.focused || !props.hinted}>
          <Button variant="secondary" onClick={() => props.onFocus()}>
            {props.focused ? 'Show everyone' : 'Focus on this branch'}
          </Button>
        </Show>
      </div>
      <Show when={props.wide && props.mayAdd}>
        <h3 class="tree-panel-heading">Add a relative</h3>
        <ul class="tree-rows">
          <For each={rows()}>
            {(row) => (
              <li>
                <button type="button" onClick={() => props.onAdd(row.adding)}>
                  <PlusIcon />
                  <span>{row.label}</span>
                  <Show when={row.hint}>
                    <span class="tree-panel-line">{row.hint}</span>
                  </Show>
                </button>
              </li>
            )}
          </For>
          <li>
            <a href={`/family/person/${props.id}/relationship`}>Someone already in the family</a>
          </li>
        </ul>
      </Show>
    </Frame>
  )
}

export const CouplePanel = (props: Common & { couple: Couple }) => {
  const names = () =>
    `${shortName(props.family.state, props.couple.a)} and ${shortName(props.family.state, props.couple.b)}`
  const line = () => {
    const { married, children } = props.couple
    const shown = `${children}\u00a0${children === 1 ? 'child' : 'children'}\u00a0shown`
    return `${married ? 'Married' : 'No marriage recorded'} · ${shown}`
  }
  return (
    <Frame
      label="Selected couple"
      wide={props.wide}
      onInset={props.onInset}
      onEscape={props.onClose}
    >
      <Head title={names()} line={line()} onClose={props.onClose} />
      <Crowded wide={props.wide} crowded={props.crowded} onAdd={props.onAdd} />
      <Show when={props.wide && props.mayAdd}>
        <Button
          block
          variant="secondary"
          onClick={() =>
            props.onAdd({ relative: 'child', id: props.couple.a, otherParent: props.couple.b })
          }
        >
          Add a child
        </Button>
      </Show>
    </Frame>
  )
}

/** The same form as the add pages, with the same checks, saved through `change()` with Undo. */
export const AddPanel = (props: {
  family: Family
  wide: boolean
  adding: Adding
  onInset: (inset: Inset) => void
  onCancel: () => void
  onAdded: (added: PersonId, another: boolean, otherParent?: PersonId) => void
}) => {
  let another = false

  const Shell = (shell: FormShellProps) => {
    const heading = createUniqueId()
    let section!: HTMLElement
    onSettled(() => {
      // A phone's keyboard would cover half the screen before anyone asked to type.
      requestAnimationFrame(() =>
        section.querySelector<HTMLElement>(props.wide ? 'input' : 'h2')?.focus(),
      )
    })
    return (
      <section class="tree-add" ref={(el) => (section = el)} aria-labelledby={heading}>
        <h2 class="tree-panel-title" id={heading} tabindex="-1">
          {shell.title}
        </h2>
        <TaskForm onSave={shell.onSave} problem={shell.problem} notice={shell.notice}>
          {shell.children}
          <div class="tree-add-actions">
            <Button block type="submit" onClick={() => (another = false)}>
              Save
            </Button>
            <Button
              block
              variant="secondary"
              onClick={(event) => {
                another = true
                ;(event.currentTarget as HTMLButtonElement).form!.requestSubmit()
              }}
            >
              Save and add another
            </Button>
            <Button variant="quiet" onClick={() => props.onCancel()}>
              Cancel
            </Button>
          </div>
        </TaskForm>
      </section>
    )
  }

  return (
    <Frame
      label="New relative"
      wide={props.wide}
      form
      onInset={props.onInset}
      onEscape={props.onCancel}
    >
      <RelativeForm
        id={props.adding.id}
        family={props.family}
        relative={props.adding.relative}
        chosen={props.adding.chosen}
        panel={{
          Shell,
          ...(props.adding.otherParent ? { otherParent: props.adding.otherParent } : {}),
          onAdded: (added, otherParent) => props.onAdded(added, another, otherParent),
        }}
      />
    </Frame>
  )
}
