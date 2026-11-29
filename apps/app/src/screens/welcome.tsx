import { createSignal, onSettled, Show } from 'solid-js'
import { canInstall, isInstalled, isIos, promptInstall } from '../pwa/install'
import { requestPersistentStorage } from '../pwa/persist'
import { hasNavigated } from '../shell/history'
import { TextSizeSheet } from '../shell/text-size'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { IllustrationSlot } from '../ui/illustration'
import { InstallIcon, TextSizeIcon } from '../ui/icons'
import { Wordmark } from '../ui/mark'
import { RelationExample } from './relation-example'

const InstallHint = () => (
  <Show when={!isInstalled()}>
    <Show
      when={canInstall()}
      fallback={
        <Show when={isIos()}>
          <p class="install-hint">
            <InstallIcon />
            <span>
              To keep Tawi on this phone: tap <strong>Share</strong>, then{' '}
              <strong>Add to Home Screen</strong>.
            </span>
          </p>
        </Show>
      }
    >
      <Button variant="secondary" icon={<InstallIcon />} onClick={() => promptInstall()}>
        Install on this phone
      </Button>
    </Show>
  </Show>
)

export const Welcome = () => {
  const [sizeOpen, setSizeOpen] = createSignal(false)
  let heading: HTMLHeadingElement | undefined

  onSettled(() => {
    document.title = 'Welcome · Tawi'
    if (hasNavigated()) heading?.focus()
  })

  return (
    <div class="welcome pindo">
      <div class="welcome-field">
        <header class="welcome-head">
          <Wordmark />
          <IconButton
            label="Bigger writing"
            caption="Bigger writing"
            icon={<TextSizeIcon />}
            onClick={() => setSizeOpen(true)}
          />
          <TextSizeSheet open={sizeOpen()} onOpenChange={setSizeOpen} />
        </header>

        <main class="welcome-body">
          <div class="welcome-copy">
            <IllustrationSlot name="welcome" />
            <h1 ref={(el) => (heading = el)} tabindex="-1">
              Know your people. <span>Find how you are related.</span>
            </h1>
            <p>Keep your family’s story. Only the people you choose can see it, not even us.</p>
          </div>

          <RelationExample />

          <div class="welcome-actions">
            <Button
              block
              href="/welcome/who"
              onClick={() => {
                void requestPersistentStorage()
              }}
            >
              Start my family
            </Button>
            <Button variant="quiet" href="/sign-in">
              I already have an account
            </Button>
          </div>

          <div class="welcome-extra">
            <InstallHint />
            <p class="proverb">
              <strong>Mtu ni watu</strong> <span>A person is people.</span>
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}
