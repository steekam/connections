import type { ParentProps } from 'solid-js'
import { IllustrationSlot, type IllustrationName } from './illustration'

export type EmptyStateProps = ParentProps<{
  illustration: IllustrationName
  /** What happened. The children offer the one next step. */
  title: string
}>

export const EmptyState = (props: EmptyStateProps) => (
  <div class="empty-state">
    <IllustrationSlot name={props.illustration} />
    <h2>{props.title}</h2>
    {props.children}
  </div>
)
