import type OlMap from 'ol/Map'
import trackEvent from '../../utils/appInsights'

// Diagnostics for EPT-1361: maps going blank after the browser loses its GPU-backed canvas contexts.
// Only reports counts, timings and browser state; never positions, coordinates, identifiers or URLs.

export const LOSS_BATCH_MS = 250
export const RESTORE_TIMEOUT_MS = 30000
export const RENDER_AFTER_RESTORE_TIMEOUT_MS = 10000
export const MAX_EVENTS_PER_TYPE = 5

type CanvasKind = 'webgl' | '2d'

type Incident = {
  index: number
  startedAt: number
  lost: Map<HTMLCanvasElement, CanvasKind>
  restored: Set<HTMLCanvasElement>
  batchTimer?: ReturnType<typeof setTimeout>
  restoreTimer?: ReturnType<typeof setTimeout>
}

const browserBrand = (): string => {
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: { brands?: Array<{ brand: string; version: string }> }
  }
  const brand = userAgentData?.brands?.find(({ brand: name }) => /^(Microsoft Edge|Google Chrome)$/.test(name))
  return brand ? `${brand.brand} ${brand.version}` : 'unknown'
}

// OpenLayers deliberately loses and shrinks a WebGL canvas to 1x1 when it disposes a renderer,
// including when it rebuilds a renderer after a restore. Those losses are not failures.
const isDisposedByOpenLayers = (canvas: HTMLCanvasElement): boolean =>
  !canvas.isConnected || (canvas.width <= 1 && canvas.height <= 1)

export const monitorCanvasContextLoss = (map: OlMap): (() => void) => {
  const pageStartedAt = performance.now()
  const watched = new WeakSet<HTMLCanvasElement>()
  const eventCounts: Record<string, number> = {}
  let incidentCount = 0
  let incident: Incident | undefined
  const reportedLosses = new Set<number>()

  const report = (name: string, properties: Record<string, unknown>) => {
    eventCounts[name] = (eventCounts[name] ?? 0) + 1
    if (eventCounts[name] > MAX_EVENTS_PER_TYPE) return
    trackEvent(name, {
      ...properties,
      browser: browserBrand(),
      visibilityState: document.visibilityState,
      msSincePageLoad: Math.round(performance.now() - pageStartedAt),
    })
  }

  const countKinds = (current: Incident) => {
    const kinds = [...current.lost.values()]
    return {
      webglCanvasCount: kinds.filter(kind => kind === 'webgl').length,
      canvas2dCount: kinds.filter(kind => kind === '2d').length,
    }
  }

  const reportLost = (current: Incident) => {
    if (reportedLosses.has(current.index)) return
    clearTimeout(current.batchTimer)
    reportedLosses.add(current.index)
    report('mapCanvasContextLost', { incidentIndex: current.index, ...countKinds(current) })
  }

  const closeIncident = (current: Incident) => {
    clearTimeout(current.batchTimer)
    clearTimeout(current.restoreTimer)
    if (incident === current) incident = undefined
  }

  const watchForRenderAfterRestore = (current: Incident, msSinceLost: number) => {
    let rendered = false
    const onRender = () => {
      rendered = true
    }
    map.once('postrender', onRender)
    setTimeout(() => {
      if (rendered) return
      map.un('postrender', onRender)
      report('mapCanvasRecoveryFailed', {
        incidentIndex: current.index,
        reason: 'noRenderAfterRestore',
        msSinceLost,
        ...countKinds(current),
      })
    }, RENDER_AFTER_RESTORE_TIMEOUT_MS)
  }

  const onLost = (canvas: HTMLCanvasElement, kind: CanvasKind) => {
    if (isDisposedByOpenLayers(canvas)) return

    if (!incident) {
      incidentCount += 1
      const current: Incident = {
        index: incidentCount,
        startedAt: performance.now(),
        lost: new Map(),
        restored: new Set(),
      }
      current.batchTimer = setTimeout(() => reportLost(current), LOSS_BATCH_MS)
      current.restoreTimer = setTimeout(() => {
        reportLost(current)
        report('mapCanvasRecoveryFailed', {
          incidentIndex: current.index,
          reason: 'notRestored',
          msSinceLost: RESTORE_TIMEOUT_MS,
          restoredCount: current.restored.size,
          ...countKinds(current),
        })
        closeIncident(current)
      }, RESTORE_TIMEOUT_MS)
      incident = current
    }
    incident.lost.set(canvas, kind)
  }

  const onRestored = (canvas: HTMLCanvasElement) => {
    const current = incident
    if (!current?.lost.has(canvas)) return
    current.restored.add(canvas)
    if (current.restored.size < current.lost.size) return

    reportLost(current)
    const msSinceLost = Math.round(performance.now() - current.startedAt)
    report('mapCanvasContextRestored', { incidentIndex: current.index, msSinceLost, ...countKinds(current) })
    closeIncident(current)
    watchForRenderAfterRestore(current, msSinceLost)
  }

  const watchCanvas = (canvas: HTMLCanvasElement) => {
    if (watched.has(canvas)) return
    watched.add(canvas)
    canvas.addEventListener('webglcontextlost', () => onLost(canvas, 'webgl'))
    canvas.addEventListener('contextlost', () => onLost(canvas, '2d'))
    canvas.addEventListener('webglcontextrestored', () => onRestored(canvas))
    canvas.addEventListener('contextrestored', () => onRestored(canvas))
  }

  const watchViewportCanvases = () => {
    map.getViewport().querySelectorAll('canvas').forEach(watchCanvas)
  }

  watchViewportCanvases()
  map.on('postrender', watchViewportCanvases)

  // A WebGL context that cannot be created leaves OpenLayers with a null context, which throws on every frame.
  let creationFailureReported = false
  const onError = (event: ErrorEvent) => {
    if (creationFailureReported || !(event.error instanceof TypeError)) return
    if (!/reading '(canvas|getExtension|createBuffer|createProgram)'/.test(event.error.message)) return
    creationFailureReported = true
    report('mapCanvasContextCreationFailed', { errorName: event.error.name })
  }
  window.addEventListener('error', onError)

  return () => {
    map.un('postrender', watchViewportCanvases)
    window.removeEventListener('error', onError)
  }
}
