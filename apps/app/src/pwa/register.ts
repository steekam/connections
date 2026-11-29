import { registerSW } from 'virtual:pwa-register'
import { showToast } from '../ui/toast'

export const registerServiceWorker = (): void => {
  const update = registerSW({
    onNeedRefresh() {
      showToast('A new version of Tawi is ready.', {
        action: { label: 'Update now', onAction: () => void update(true) },
        duration: Infinity,
      })
    },
  })
}
