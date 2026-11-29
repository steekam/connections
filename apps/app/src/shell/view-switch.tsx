/** "List | Tree": the two ways to look at the family. */
export const ViewSwitch = (props: { view: 'list' | 'tree'; personId?: string }) => {
  const to = (view: 'list' | 'tree') =>
    props.personId ? `/family/${view}/${props.personId}` : `/family/${view}`

  return (
    <nav class="view-switch" aria-label="Way of looking">
      <a href={to('list')} aria-current={props.view === 'list' ? 'page' : undefined}>
        List
      </a>
      <a href={to('tree')} aria-current={props.view === 'tree' ? 'page' : undefined}>
        Tree
      </a>
    </nav>
  )
}
