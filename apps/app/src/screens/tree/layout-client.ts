/** Asks the layout worker for a scene. One worker serves the tree view for as long as it lives. */
import type { LayoutReply, LayoutRequest } from '../../chart/layout.worker'
import type { ChartModel, Metrics } from '../../chart/types'
import { layoutWorkerUrl } from '../../pwa/trusted-types'

let worker: Worker | undefined
let last = 0
const waiting = new Map<number, (reply: LayoutReply) => void>()

const start = (): Worker => {
  const started = new Worker(layoutWorkerUrl(), { type: 'module' })
  started.addEventListener('message', ({ data }: MessageEvent<LayoutReply>) => {
    waiting.get(data.id)?.(data)
    waiting.delete(data.id)
  })
  return started
}

export const layout = (model: ChartModel, metrics: Metrics): Promise<LayoutReply> =>
  new Promise((resolve) => {
    worker ??= start()
    last += 1
    waiting.set(last, resolve)
    const request: LayoutRequest = { id: last, model, metrics }
    worker.postMessage(request)
  })
