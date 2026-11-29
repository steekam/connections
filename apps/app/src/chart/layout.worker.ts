/** Lays a chart out away from the main thread, so panning and tapping never wait for it. */
import { layoutChart } from './layout'
import type { ChartModel, Metrics, Scene } from './types'

export type LayoutRequest = { id: number; model: ChartModel; metrics: Metrics }
export type LayoutReply = { id: number; scene: Scene; ms: number }

addEventListener('message', ({ data }: MessageEvent<LayoutRequest>) => {
  const started = performance.now()
  const scene = layoutChart(data.model, data.metrics)
  const reply: LayoutReply = { id: data.id, scene, ms: performance.now() - started }
  postMessage(reply)
})
