import { useParams } from '@solidjs/router'
import { For, Show } from 'solid-js'
import { Screen } from '../shell/screen'
import { family } from '../state/family'
import { settings } from '../state/settings'
import { Button } from '../ui/button'
import { IllustrationSlot } from '../ui/illustration'
import { List, ListRow } from '../ui/list'
import { FAMILY, familyMenu, type Params, type ScreenSpec } from './registry'

export const Placeholder = (props: { spec: ScreenSpec }) => {
  const params = useParams() as Params
  const named = (value: string) =>
    value.replace(FAMILY, family()?.state.meta.title ?? 'Your family')
  const text = (value: string | ((params: Params) => string)) =>
    named(typeof value === 'function' ? value(params) : value)
  const links = () => {
    const all =
      typeof props.spec.links === 'function' ? props.spec.links(params) : (props.spec.links ?? [])
    // In simple mode the Connections and Search tabs move inside "Me".
    return props.spec.path === '/me' && settings().simpleMode
      ? [
          { href: '/search', title: 'Search' },
          { href: '/connections', title: 'Connections' },
          ...all,
        ]
      : all
  }

  return (
    <Screen
      title={text(props.spec.title)}
      crumbs={props.spec.crumbs?.map(named)}
      parent={text(props.spec.parent)}
      tab={props.spec.tab}
      menu={props.spec.tab === 'family' ? familyMenu : undefined}
      actions={
        <>
          <Button block href={text(props.spec.primary.href)}>
            {props.spec.primary.label}
          </Button>
          <Show when={props.spec.secondary}>
            {(secondary) => (
              <Button variant="quiet" href={text(secondary().href)}>
                {secondary().label}
              </Button>
            )}
          </Show>
        </>
      }
    >
      <Show when={props.spec.illustration}>{(name) => <IllustrationSlot name={name()} />}</Show>
      <p>{props.spec.purpose}</p>
      <Show when={links().length}>
        <List>
          <For each={links()}>
            {(link) => <ListRow href={link.href} title={link.title} detail={link.detail} />}
          </For>
        </List>
      </Show>
      <p class="note">This page is still being built. Nothing here is saved yet.</p>
    </Screen>
  )
}
