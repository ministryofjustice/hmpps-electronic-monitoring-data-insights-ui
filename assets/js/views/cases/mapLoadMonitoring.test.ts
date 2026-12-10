/**
 * @jest-environment jsdom
 */

import type OlMap from 'ol/Map'
import trackEvent from '../../utils/appInsights'
import { monitorTileLoadErrors } from './mapLoadMonitoring'

jest.mock('../../utils/appInsights', () => ({ __esModule: true, default: jest.fn() }))

const buildMap = (layers: unknown[]) => ({ getLayers: () => ({ getArray: () => layers }) }) as unknown as OlMap

const buildTileLayer = () => {
  const listeners: Record<string, () => void> = {}
  const source = {
    getTileGrid: jest.fn(),
    on: jest.fn((type: string, listener: () => void) => {
      listeners[type] = listener
    }),
  }
  return {
    layer: { getSource: () => source, getClassName: () => 'ol-layer' },
    emitTileLoadError: () => listeners.tileloaderror(),
  }
}

describe('monitorTileLoadErrors', () => {
  afterEach(() => jest.clearAllMocks())

  it('reports the first tile load error for each tile layer only once', () => {
    const basemap = buildTileLayer()
    monitorTileLoadErrors(buildMap([basemap.layer]))

    basemap.emitTileLoadError()
    basemap.emitTileLoadError()

    expect(trackEvent).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith('mapTileLoadError', { layerIndex: 0, layerClass: 'ol-layer' })
  })

  it('ignores layers without a tile source', () => {
    const vectorSource = { on: jest.fn() }
    monitorTileLoadErrors(buildMap([{ getSource: () => vectorSource }, {}]))

    expect(vectorSource.on).not.toHaveBeenCalled()
  })
})
