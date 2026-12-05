/** "Also in other families": where this person is linked to someone in another family. */
import { standingOf, type PersonId, type PersonRef } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { allLinks, openTreeId } from '../../cross/state'
import { familyTitle, refName, STANDING_WORDS } from '../../cross/words'
import { List, ListRow } from '../../ui/list'

const OtherFamilies = (props: { id: PersonId }) => {
  const links = () =>
    allLinks().flatMap((link) => {
      const standing = standingOf(link.sides)
      if (standing === 'cancelled') return []
      const here = (ref: PersonRef) => ref.treeId === openTreeId() && ref.personId === props.id
      if (here(link.a)) return [{ other: link.b, standing }]
      if (here(link.b)) return [{ other: link.a, standing }]
      return []
    })
  return (
    <Show when={links().length > 0}>
      <section class="section" aria-labelledby="other-families-title">
        <h2 id="other-families-title">Also in other families</h2>
        <List>
          <For each={links()}>
            {(link) => (
              <ListRow
                href="/connections/links"
                title={refName(link.other)}
                detail={`${familyTitle(link.other.treeId)} · ${STANDING_WORDS[link.standing]}`}
              />
            )}
          </For>
        </List>
      </section>
    </Show>
  )
}

export default OtherFamilies
