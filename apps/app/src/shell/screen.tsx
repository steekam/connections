import type { JSX } from '@solidjs/web'
import { createSignal, For, onSettled, Show, type ParentProps } from 'solid-js'
import { IconButton } from '../ui/icon-button'
import { BackIcon, TextSizeIcon } from '../ui/icons'
import { Wordmark } from '../ui/mark'
import type { MenuAction } from '../ui/menu'
import { HeaderMenu } from './header-menu'
import { hasNavigated, useBack } from './history'
import { SaveStatusButton } from './save-status'
import { TabBar, type TabId } from './tab-bar'
import { TextSizeSheet } from './text-size'

export type ScreenProps = ParentProps<{
  title: string
  /** Where the person is: shown above the title, like ["Kamau's family"]. */
  crumbs?: string[]
  /** Where Back goes when this screen was opened directly. Leave out on Home. */
  parent?: string
  tab?: TabId
  /** Lines under the title, inside the header. */
  summary?: JSX.Element
  menu?: MenuAction[]
  /** One primary button and at most one quiet link (screens.md, rule 1). */
  actions?: JSX.Element
  /** Home only: the night header with one printed band under it. */
  hero?: boolean
  /** The body takes all the room between header and footer, as the tree view's canvas does. */
  fill?: boolean
}>

/**
 * The layout every screen follows: the header says where you are, one task in the
 * middle, one primary button at the bottom within thumb reach, then the four tabs.
 */
export const Screen = (props: ScreenProps) => {
  const back = useBack()
  const [sizeOpen, setSizeOpen] = createSignal(false)
  const isHome = () => props.parent === undefined
  let heading: HTMLHeadingElement | undefined
  let footer: HTMLElement | undefined

  onSettled(() => {
    document.title = isHome() ? 'Tawi' : `${props.title} · Tawi`
    // After moving between screens, start screen readers at the new title.
    if (hasNavigated()) {
      window.scrollTo(0, 0)
      heading?.focus({ preventScroll: true })
    }
    if (!footer) return
    const root = document.documentElement
    const observer = new ResizeObserver(([entry]) => {
      const height = getComputedStyle(footer!).position === 'sticky' ? entry!.contentRect.height : 0
      root.style.setProperty('--footer-height', `${height}px`)
    })
    observer.observe(footer)
    return () => observer.disconnect()
  })

  return (
    <div class={props.fill ? 'screen screen-fill' : 'screen'}>
      <header class={props.hero ? 'appbar appbar-night' : 'appbar'}>
        <div class="appbar-field">
          <div class="appbar-inner">
            <div class="appbar-row">
              <Show
                when={!isHome()}
                fallback={
                  <span class="appbar-brand">
                    <Wordmark />
                  </span>
                }
              >
                <IconButton
                  class="appbar-back"
                  label="Back"
                  caption="Back"
                  icon={<BackIcon />}
                  onClick={() => back(props.parent!)}
                />
              </Show>
              <div class="appbar-tools">
                <SaveStatusButton />
                <Show when={isHome()}>
                  <IconButton
                    label="Writing size"
                    caption="Writing"
                    icon={<TextSizeIcon />}
                    onClick={() => setSizeOpen(true)}
                  />
                  <TextSizeSheet open={sizeOpen()} onOpenChange={setSizeOpen} />
                </Show>
                <HeaderMenu extra={props.menu} />
              </div>
            </div>
            <div class="appbar-title" data-read>
              <Show when={props.crumbs?.length}>
                <p class="crumbs">
                  <For each={props.crumbs}>{(crumb) => <span>{crumb}</span>}</For>
                </p>
              </Show>
              <h1 ref={(el) => (heading = el)} tabindex="-1">
                {props.title}
              </h1>
              {props.summary}
            </div>
          </div>
        </div>
        <Show when={props.hero}>
          <div class="band" aria-hidden="true" />
        </Show>
      </header>

      <main class="screen-body" data-read>
        {props.children}
      </main>

      <footer class="screen-footer" ref={(el) => (footer = el)}>
        <Show when={props.actions}>
          <div class="screen-actions">
            <div class="screen-actions-inner">{props.actions}</div>
          </div>
        </Show>
        <TabBar current={props.tab} />
      </footer>
    </div>
  )
}
