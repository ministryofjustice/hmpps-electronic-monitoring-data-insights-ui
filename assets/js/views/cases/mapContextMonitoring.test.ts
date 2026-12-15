/**
 * @jest-environment jsdom
 */

import type OlMap from 'ol/Map'
import trackEvent from '../../utils/appInsights'
import {
  LOSS_BATCH_MS,
  MAX_EVENTS_PER_TYPE,
  RENDER_AFTER_RESTORE_TIMEOUT_MS,
  RESTORE_TIMEOUT_MS,
  monitorCanvasContextLoss,
} from './mapContextMonitoring'

jest.mock('../../utils/appInsights', () => ({ __esModule: true, default: jest.fn() }))

const buildMap = () => {
  const viewport = document.createElement('div')
  document.body.appendChild(viewport)
  const listeners: Record<string, Array<() => void>> = {}
  const map = {
    getViewport: () => viewport,
    on: jest.fn((type: string, listener: () => void) => {
      listeners[type] = [...(listeners[type] ?? []), listener]
    }),
    once: jest.fn((type: string, listener: () => void) => {
      const wrapped = () => {
        listeners[type] = listeners[type].filter(l => l !== wrapped)
        listener()
      }
      listeners[type] = [...(listeners[type] ?? []), wrapped]
    }),
    un: jest.fn(),
  } as unknown as OlMap
  const postrender = () => [...(listeners.postrender ?? [])].forEach(listener => listener())
  const addCanvas = (width = 800, height = 600) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    viewport.appendChild(canvas)
    postrender()
    return canvas
  }
  return { map, viewport, postrender, addCanvas }
}

const fire = (canvas: HTMLCanvasElement, type: string) => canvas.dispatchEvent(new Event(type))

const eventsNamed = (name: string) => (trackEvent as jest.Mock).mock.calls.filter(([eventName]) => eventName === name)

describe('monitorCanvasContextLoss', () => {
  let stopMonitoring: () => void

  const monitor = (map: OlMap) => {
    stopMonitoring = monitorCanvasContextLoss(map)
  }

  beforeEach(() => {
    jest.useFakeTimers()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    stopMonitoring?.()
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  it('reports simultaneous canvas losses as one incident, then the restore', () => {
    const { map, addCanvas, postrender } = buildMap()
    monitor(map)
    const webglCanvas = addCanvas()
    const canvas2d = addCanvas()

    fire(webglCanvas, 'webglcontextlost')
    fire(canvas2d, 'contextlost')
    jest.advanceTimersByTime(LOSS_BATCH_MS)

    expect(trackEvent).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith(
      'mapCanvasContextLost',
      expect.objectContaining({ incidentIndex: 1, webglCanvasCount: 1, canvas2dCount: 1 }),
    )

    fire(webglCanvas, 'webglcontextrestored')
    expect(eventsNamed('mapCanvasContextRestored')).toHaveLength(0)
    fire(canvas2d, 'contextrestored')
    expect(eventsNamed('mapCanvasContextRestored')).toHaveLength(1)

    postrender()
    jest.advanceTimersByTime(RESTORE_TIMEOUT_MS)
    expect(eventsNamed('mapCanvasRecoveryFailed')).toHaveLength(0)
  })

  it('reports a recovery failure when the map does not render after the restore', () => {
    const { map, addCanvas } = buildMap()
    monitor(map)
    const canvas = addCanvas()

    fire(canvas, 'webglcontextlost')
    fire(canvas, 'webglcontextrestored')
    jest.advanceTimersByTime(RENDER_AFTER_RESTORE_TIMEOUT_MS)

    expect(trackEvent).toHaveBeenCalledWith(
      'mapCanvasRecoveryFailed',
      expect.objectContaining({ incidentIndex: 1, reason: 'noRenderAfterRestore' }),
    )
  })

  it('reports a recovery failure when the context is never restored', () => {
    const { map, addCanvas } = buildMap()
    monitor(map)
    const canvas = addCanvas()

    fire(canvas, 'webglcontextlost')
    jest.advanceTimersByTime(RESTORE_TIMEOUT_MS)

    expect(trackEvent).toHaveBeenCalledWith(
      'mapCanvasRecoveryFailed',
      expect.objectContaining({ reason: 'notRestored', restoredCount: 0, webglCanvasCount: 1 }),
    )
  })

  it('ignores contexts that OpenLayers deliberately releases', () => {
    const { map, addCanvas } = buildMap()
    monitor(map)
    const released = addCanvas(1, 1)
    const detached = addCanvas()
    detached.remove()

    fire(released, 'webglcontextlost')
    fire(detached, 'webglcontextlost')
    jest.advanceTimersByTime(RESTORE_TIMEOUT_MS)

    expect(trackEvent).not.toHaveBeenCalled()
  })

  it('attaches listeners to each canvas only once', () => {
    const { map, addCanvas, postrender } = buildMap()
    monitor(map)
    const canvas = addCanvas()
    postrender()
    postrender()

    fire(canvas, 'webglcontextlost')
    jest.advanceTimersByTime(LOSS_BATCH_MS)

    expect(trackEvent).toHaveBeenCalledWith('mapCanvasContextLost', expect.objectContaining({ webglCanvasCount: 1 }))
  })

  it('limits how many events of each type are sent per page', () => {
    const { map, addCanvas } = buildMap()
    monitor(map)
    const canvas = addCanvas()

    for (let i = 0; i < MAX_EVENTS_PER_TYPE + 3; i += 1) {
      fire(canvas, 'webglcontextlost')
      jest.advanceTimersByTime(LOSS_BATCH_MS)
      fire(canvas, 'webglcontextrestored')
    }

    expect(eventsNamed('mapCanvasContextLost')).toHaveLength(MAX_EVENTS_PER_TYPE)
    expect(eventsNamed('mapCanvasContextRestored')).toHaveLength(MAX_EVENTS_PER_TYPE)
  })

  it('only sends counts, timings and browser state', () => {
    const { map, addCanvas } = buildMap()
    monitor(map)
    fire(addCanvas(), 'webglcontextlost')
    jest.advanceTimersByTime(LOSS_BATCH_MS)

    const [, properties] = (trackEvent as jest.Mock).mock.calls[0]
    expect(Object.keys(properties).sort()).toEqual([
      'browser',
      'canvas2dCount',
      'incidentIndex',
      'msSincePageLoad',
      'visibilityState',
      'webglCanvasCount',
    ])
  })

  it('reports a context creation failure once', () => {
    const { map } = buildMap()
    monitor(map)
    const error = new TypeError("Cannot read properties of null (reading 'getExtension')")

    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }))
    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }))
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('unrelated') }))

    expect(eventsNamed('mapCanvasContextCreationFailed')).toEqual([
      ['mapCanvasContextCreationFailed', expect.objectContaining({ errorName: 'TypeError' })],
    ])
  })
})
