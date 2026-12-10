import type OlMap from 'ol/Map'
import trackEvent from '../../utils/appInsights'

export const MAP_INITIALISATION_TIMEOUT_MS = 15000

type TileSourceWithEvents = {
  getTileGrid: () => unknown
  on: (type: 'tileloaderror', listener: () => void) => unknown
}

const isTileSource = (source: unknown): source is TileSourceWithEvents =>
  typeof (source as TileSourceWithEvents | undefined)?.getTileGrid === 'function' &&
  typeof (source as TileSourceWithEvents).on === 'function'

// Reports (once per layer) when basemap tiles fail to load, which leaves users with a blank blue map.
export const monitorTileLoadErrors = (map: OlMap): void => {
  map
    .getLayers()
    .getArray()
    .forEach((layer, layerIndex) => {
      const source = (layer as { getSource?: () => unknown }).getSource?.()
      if (!isTileSource(source)) return

      let reported = false
      source.on('tileloaderror', () => {
        if (reported) return
        reported = true
        trackEvent('mapTileLoadError', { layerIndex, layerClass: layer.getClassName() })
      })
    })
}

export const reportMapInitialisationTimeout = (): void => {
  trackEvent('mapInitialisationTimeout', { timeoutMs: MAP_INITIALISATION_TIMEOUT_MS })
}
