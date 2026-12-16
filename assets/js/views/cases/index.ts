import { EmMap, Position } from '@ministryofjustice/hmpps-electronic-monitoring-components/map'

import {
  LocationsLayer,
  TracksLayer,
  CirclesLayer,
  TextLayer,
  type ComposableLayer,
} from '@ministryofjustice/hmpps-electronic-monitoring-components/map/layers'

import { getCenter, isEmpty } from 'ol/extent'
import VectorLayer from 'ol/layer/Vector'
import { Interaction } from 'ol/interaction'
import HeatmapLayer from 'ol/layer/Heatmap'
import VectorSource from 'ol/source/Vector'
import Feature from 'ol/Feature'
import { Point } from 'ol/geom'
import { fromLonLat } from 'ol/proj'
import { Coordinate } from 'ol/coordinate'
import { Fill, Stroke, Style } from 'ol/style'
import { getContext } from 'ol/webgl'
import { queryElement } from '../../utils/utils'
import getRotatedDirection from './controls/getRotatedDirection'
import MapLayersControl, { MapControlInitialState } from './controls/mapLayersControls'
import { getNavVisibilityState, resolveNavTargetIndex } from '../../utils/pingCard'
import isHeatmapVisible from './controls/heatmapGradient'
import BandedHeatmap from './controls/bandedHeatmap'
import { buildExclusionZoneFeatures } from '../../utils/exclusionZoneFeatures'
import MapFullscreenControl, { mapFullscreenStyles } from './controls/mapFullscreenControl'
import {
  MAP_INITIALISATION_TIMEOUT_MS,
  monitorTileLoadErrors,
  reportMapInitialisationTimeout,
} from './mapLoadMonitoring'
import { monitorCanvasContextLoss } from './mapContextMonitoring'

type MapAdapter = Parameters<ComposableLayer<HeatmapLayer>['attach']>[0]
type AttachOptions = Parameters<ComposableLayer<HeatmapLayer>['attach']>[1]

class ComposableHeatmapLayer implements ComposableLayer<HeatmapLayer> {
  id = 'heatmapLayer'

  private layer: HeatmapLayer

  constructor(layer: HeatmapLayer) {
    this.layer = layer
  }

  attach(adapter: MapAdapter, _options?: AttachOptions) {
    if (!adapter.openlayers) {
      throw new Error('ComposableHeatmapLayer only supports the OpenLayers adapter')
    }
    adapter.openlayers.map.addLayer(this.layer)
  }

  detach(adapter: MapAdapter) {
    if (!adapter.openlayers) {
      throw new Error('ComposableHeatmapLayer only supports the OpenLayers adapter')
    }
    adapter.openlayers.map.removeLayer(this.layer)
  }

  getNativeLayer() {
    return this.layer
  }

  getPrimaryLayer() {
    return this.layer
  }
}
interface ShadowRootHost extends HTMLElement {
  shadowRoot: ShadowRoot | null
}

export interface TrackPosition extends Position {
  gpsDate?: string
  displayPointNumber?: number
}

export type OverlayInteraction = Interaction & {
  overlay?: {
    showAtCoordinate?: (coords: number[], properties?: Record<string, unknown>) => void
    setPositioning?: (positioning: 'top-center' | 'bottom-center') => void
    setOffset?: (offset: number[]) => void
  }
}

const TIME_GAP_THRESHOLD_MINS = 50
const getShadowRoot = (emMap: EmMap): ShadowRoot | null => (emMap as ShadowRootHost).shadowRoot

const defaultMapControlState: MapControlInitialState = {
  baseLayer: 'street',
  tracks: true,
  confidence: true,
  numbers: true,
  heatmap: false,
  exclusion: false,
}

const parseBooleanDataValue = (value: string | undefined): boolean | undefined => {
  if (value === 'true') return true
  if (value === 'false') return false
  return undefined
}

const escapeOverlayValue = (value: unknown): string =>
  String(value ?? 'N/A')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const zoneDateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const zoneTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const formatZoneValue = (value: string | undefined, formatter: Intl.DateTimeFormat): string => {
  if (!value) return ''
  if (formatter === zoneTimeFormat && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) return value.slice(0, 5)
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : formatter.format(date)
}

export const bindPointKeyboardNavigation = (
  mapContainer: HTMLElement,
  pointCount: number,
  openPoint: (index: number, moveFocusToOverlay: boolean) => void,
) => {
  mapContainer.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.target !== mapContainer || (event.key !== 'Enter' && event.key !== ' ')) return
    if (pointCount === 0) return

    event.preventDefault()
    openPoint(0, true)
  })
}

const getInitialMapControlState = (mapContainer: HTMLElement): MapControlInitialState => ({
  baseLayer: mapContainer.dataset.mapControlBaseLayer === 'satellite' ? 'satellite' : 'street',
  tracks: parseBooleanDataValue(mapContainer.dataset.mapControlTracks) ?? defaultMapControlState.tracks,
  confidence: parseBooleanDataValue(mapContainer.dataset.mapControlConfidence) ?? defaultMapControlState.confidence,
  numbers: parseBooleanDataValue(mapContainer.dataset.mapControlNumbers) ?? defaultMapControlState.numbers,
  heatmap: parseBooleanDataValue(mapContainer.dataset.mapControlHeatmap) ?? defaultMapControlState.heatmap,
  heatmapLevels: {
    veryHigh: parseBooleanDataValue(mapContainer.dataset.mapControlHeatmapLevelVeryHigh) ?? true,
    high: parseBooleanDataValue(mapContainer.dataset.mapControlHeatmapLevelHigh) ?? true,
    medium: parseBooleanDataValue(mapContainer.dataset.mapControlHeatmapLevelMedium) ?? true,
    low: parseBooleanDataValue(mapContainer.dataset.mapControlHeatmapLevelLow) ?? true,
  },
  exclusion: parseBooleanDataValue(mapContainer.dataset.mapControlExclusion) ?? defaultMapControlState.exclusion,
  inclusion: parseBooleanDataValue(mapContainer.dataset.mapControlInclusion) ?? defaultMapControlState.inclusion,
})

const syncMapControlInputs = (state: MapControlInitialState) => {
  ;(Object.keys(state) as Array<keyof MapControlInitialState>).forEach(key => {
    if (key === 'heatmapLevels') return
    const input = document.querySelector<HTMLInputElement>(`[data-map-control-input="${key}"]`)
    if (input) {
      input.value = String(state[key])
    }
  })

  Object.entries(state.heatmapLevels ?? {}).forEach(([level, enabled]) => {
    const input = document.querySelector<HTMLInputElement>(
      `[data-map-control-input="heatmapLevel${level[0].toUpperCase()}${level.slice(1)}"]`,
    )
    if (input) input.value = String(enabled)
  })
}

const initialiseDirectionScreenReader = () => {
  const emMap = queryElement(document, 'em-map') as EmMap
  const panAnnounce = queryElement(document, '#map-pan-announce') as HTMLElement

  const viewport = emMap.olMapInstance?.getViewport()

  viewport?.addEventListener('keydown', (e: KeyboardEvent) => {
    const rotation = emMap.olMapInstance?.getView().getRotation() ?? 0
    const label = getRotatedDirection(e.key, rotation)
    if (label && panAnnounce) {
      panAnnounce.textContent = label
    }
  })

  viewport?.addEventListener('mouseup', () => {
    const rotation = emMap.olMapInstance?.getView().getRotation() ?? 0
    const label = getRotatedDirection('ArrowUp', rotation)
    if (label && panAnnounce) {
      panAnnounce.textContent = label
    }
  })
}

const injectShadowFocusStyles = (emMap: EmMap) => {
  const shadowRoot = getShadowRoot(emMap)
  if (!shadowRoot) return

  const zoomInButton = shadowRoot.querySelector<HTMLButtonElement>('.ol-zoom-in')
  const zoomOutButton = shadowRoot.querySelector<HTMLButtonElement>('.ol-zoom-out')
  zoomInButton?.setAttribute('aria-label', 'Zoom in')
  zoomOutButton?.setAttribute('aria-label', 'Zoom out')

  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
     ${mapFullscreenStyles}
     :host .ol-control button:focus,
     :host .ol-zoom-in:focus,
     :host .ol-zoom-out:focus {
       color: #0b0c0c !important;
       outline: 3px solid #ffdd00 !important;
       outline-offset: 0 !important;
       box-shadow: inset 0 0 0 2px !important;
       text-decoration: none;
     }

     :host .ol-control button:focus:not(:focus-visible),
     :host .ol-zoom-in:focus:not(:focus-visible),
     :host .ol-zoom-out:focus:not(:focus-visible) {
       background-color: revert;
       box-shadow: none;
       color: revert;
     }
   `)
  shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet]
}

const initialiseLocationDataView = () => {
  const mapContainer = queryElement(document, '[data-qa="em-map"]') as HTMLElement
  const emMap = queryElement(mapContainer, 'em-map') as unknown as EmMap
  const mapSetupStartedAt = Date.now()
  let initialisationTimeoutReported = false

  const setupMap = () => {
    const map = emMap.olMapInstance
    if (!map) {
      if (!initialisationTimeoutReported && Date.now() - mapSetupStartedAt >= MAP_INITIALISATION_TIMEOUT_MS) {
        initialisationTimeoutReported = true
        reportMapInitialisationTimeout()
      }
      setTimeout(setupMap, 200)
      return
    }

    monitorTileLoadErrors(map)
    monitorCanvasContextLoss(map)

    const updateMapButton = queryElement(document, '#update-map-button') as HTMLButtonElement
    map.on('loadend', () => {
      updateMapButton.disabled = false
    })

    injectShadowFocusStyles(emMap as EmMap)
    map.addControl(new MapFullscreenControl(mapContainer))
    const { positions } = emMap
    const heatmapConfigured = mapContainer.dataset.enableHeatmap === 'true'
    const heatmapContext = heatmapConfigured ? getContext(document.createElement('canvas')) : null
    const enableHeatmap = heatmapContext !== null && !heatmapContext.isContextLost()
    heatmapContext?.getExtension('WEBGL_lose_context')?.loseContext()
    const enableExclusionZones = mapContainer.dataset.enableExclusionZones === 'true'

    const mapControlState = getInitialMapControlState(mapContainer)

    if (!enableHeatmap) {
      mapControlState.heatmap = false
    }
    if (!enableExclusionZones) {
      mapControlState.exclusion = false
      mapControlState.inclusion = false
      mapControlState.inclusion = false
    }
    syncMapControlInputs(mapControlState)

    const locationsLayer = emMap.addLayer(
      new LocationsLayer({
        title: 'pointsLayer',
        positions,
        zIndex: 4,
        renderer: 'vector',
        style: {
          fill: 'rgba(76, 128, 182, 1)',
          stroke: {
            color: 'rgba(76, 128, 182, 1)',
          },
        },
      }),
    )!

    const getTimestamp = (position: Position): number | null => {
      const ts = (position as TrackPosition).gpsDate
      if (!ts) return null
      return new Date(ts).getTime()
    }

    const shouldDash = (from: Position, to: Position): boolean => {
      const t1 = getTimestamp(from)
      const t2 = getTimestamp(to)
      if (t1 === null || t2 === null) return false
      const diffMinutes = (t2 - t1) / 60000
      return diffMinutes > TIME_GAP_THRESHOLD_MINS
    }

    const tracksLayer = new TracksLayer({
      id: 'tracksLayer',
      positions,
      visible: mapControlState.tracks,
      zIndex: 1,
      style: { stroke: { color: 'rgba(76, 128, 182, 1)' } },
      segmentStyle: ({ positions: [from, to] }) => ({
        stroke: {
          lineDash: shouldDash(from, to) ? [8, 6] : undefined,
        },
      }),
    })

    const confidenceLayer = new CirclesLayer({
      positions,
      id: 'confidenceLayer',
      title: 'confidenceLayer',
      visible: mapControlState.confidence,
      zIndex: 3,
      style: {
        fill: 'rgba(0, 0, 0, 0)',
        stroke: {
          color: 'rgba(76, 128, 182, 1)',
          width: 2,
        },
      },
    })
    const numbersLayer = new TextLayer({
      positions,
      textProperty: 'displayPointNumber',
      id: 'numbersLayer',
      title: 'numbersLayer',
      visible: mapControlState.numbers,
      zIndex: 3,
      style: {
        offset: { x: 0, y: 30 },
        textAlign: 'center',
      },
    })

    const olHeatmapLayer = enableHeatmap
      ? new BandedHeatmap({
          source: new VectorSource({
            features: positions.map(
              position =>
                new Feature({
                  geometry: new Point(
                    fromLonLat([(position as TrackPosition).longitude, (position as TrackPosition).latitude]),
                  ),
                }),
            ),
          }),
          blur: 15,
          radius: 10,
          visible: mapControlState.heatmap,
          zIndex: 2,
        })
      : undefined
    const heatmapLayer = olHeatmapLayer ? new ComposableHeatmapLayer(olHeatmapLayer) : undefined
    if (heatmapLayer) emMap.addLayer(heatmapLayer)
    const parseRestrictionFeatures = (zonesData: string | undefined): Feature[] => {
      if (!zonesData || !enableExclusionZones) return []

      try {
        return buildExclusionZoneFeatures(JSON.parse(zonesData))
      } catch (error) {
        /* eslint no-console: ["error", { allow: ["warn", "error"] }] */
        console.error('Error parsing restriction zone data:', error)
        return []
      }
    }

    const exclusionFeatures = parseRestrictionFeatures(mapContainer.dataset.exclusionZones)
    const inclusionFeatures = parseRestrictionFeatures(mapContainer.dataset.inclusionZones)
    const createRestrictionLayer = (
      features: Feature[],
      fillColor: string,
      strokeColor: string,
      visible: boolean,
    ): VectorLayer | undefined => {
      if (features.length === 0) return undefined

      const layer = new VectorLayer({
        source: new VectorSource({ features }),
        style: new Style({
          fill: new Fill({ color: fillColor }),
          stroke: new Stroke({ color: strokeColor, width: 2 }),
        }),
        zIndex: 5,
        visible,
      })
      map.addLayer(layer) // native ol.Map, not emMap.addLayer
      return layer
    }
    const exclusionLayer = createRestrictionLayer(
      exclusionFeatures,
      'rgba(255, 0, 0, 0.3)',
      'rgba(255, 0, 0, 1)',
      mapControlState.exclusion,
    )
    const inclusionLayer = createRestrictionLayer(
      inclusionFeatures,
      'rgba(111, 66, 193, 0.2)',
      'rgba(111, 66, 193, 1)',
      mapControlState.inclusion,
    )

    emMap.addLayer(locationsLayer)
    emMap.addLayer(tracksLayer)
    emMap.addLayer(confidenceLayer)
    emMap.addLayer(numbersLayer)

    emMap.fitToAllLayers({ padding: 80 })

    const mapLayersControl = new MapLayersControl({
      mapContainer,
      map: emMap,
      tracksLayer,
      confidenceLayer,
      numbersLayer,
      heatmapLayer,
      enableHeatmap,
      heatmapUnavailable: heatmapConfigured && !enableHeatmap,
      exclusionLayer,
      inclusionLayer,
      enableExclusionZones,
      initialState: mapControlState,
      onHeatmapLevelsChange: levels => olHeatmapLayer?.setLevels(levels),
      onChange: state => {
        syncMapControlInputs(state)
        olHeatmapLayer?.setVisible(isHeatmapVisible(state.heatmap, state.heatmapLevels))
      },
    })
    map.addControl(mapLayersControl)

    const updateNavVisibility = (index: number) => {
      const shadowRootNav = getShadowRoot(emMap as EmMap)
      if (!shadowRootNav) return
      const firstBtn = shadowRootNav.querySelector('[data-nav="first"]') as HTMLButtonElement | null
      const prevBtn = shadowRootNav.querySelector('[data-nav="prev"]') as HTMLButtonElement | null
      const nextBtn = shadowRootNav.querySelector('[data-nav="next"]') as HTMLButtonElement | null
      const lastBtn = shadowRootNav.querySelector('[data-nav="last"]') as HTMLButtonElement | null

      const state = getNavVisibilityState(index, positions.length)
      if (firstBtn) firstBtn.style.visibility = state.first
      if (prevBtn) prevBtn.style.visibility = state.prev
      if (nextBtn) nextBtn.style.visibility = state.next
      if (lastBtn) lastBtn.style.visibility = state.last
    }

    let currentPointIndex: number | null = null

    const offsetMapCenterForOverlay = (
      targetMap: NonNullable<EmMap['olMapInstance']>,
      coords: Coordinate,
      above = false,
    ) => {
      const view = targetMap.getView()
      const resolution = view.getResolution() ?? 1
      const overlayHeightPx = 300
      const offsetMetres = (overlayHeightPx / 2) * resolution
      const offsetCenter: [number, number] = [coords[0], coords[1] + (above ? offsetMetres : -offsetMetres)]
      view.animate({ center: offsetCenter, duration: 300 })
    }

    const openOverlayForIndex = (index: number, moveFocusToOverlay = false) => {
      const position = positions[index] as TrackPosition
      currentPointIndex = index

      const nativeLayers = locationsLayer.getNativeLayer()
      const vectorLayer = Array.isArray(nativeLayers) ? (nativeLayers[0] as VectorLayer) : null
      const source = vectorLayer?.getSource?.()
      if (!source) return

      const feature = source
        .getFeatures()
        .find(f => f.getProperties().displayPointNumber === position.displayPointNumber)
      if (!feature) return

      const geometry = feature.getGeometry()
      if (!(geometry instanceof Point)) return
      const coords = geometry.getCoordinates()

      offsetMapCenterForOverlay(map, coords)

      const interactions = map.getInteractions().getArray()
      const clickInteraction = interactions.find((i: OverlayInteraction) => i.overlay?.showAtCoordinate)
      if (clickInteraction) {
        ;(clickInteraction as OverlayInteraction).overlay.showAtCoordinate(coords, feature.getProperties())
        if (moveFocusToOverlay) {
          const overlayControl = getShadowRoot(emMap as EmMap)?.querySelector<HTMLElement>(
            '.app-map__overlay-close, [data-nav="next"], [data-nav="last"]',
          )
          overlayControl?.focus()
        }
      }
    }

    bindPointKeyboardNavigation(mapContainer, positions.length, openOverlayForIndex)

    const shadowRootMap = getShadowRoot(emMap as EmMap)

    shadowRootMap?.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement
      const navLink = target.closest('[data-nav]') as HTMLElement | null
      if (!navLink) return
      e.preventDefault()

      const direction = navLink.dataset.nav
      const targetIndex = resolveNavTargetIndex(direction, currentPointIndex, positions.length)
      if (targetIndex !== null) openOverlayForIndex(targetIndex)
    })

    let activeRestrictionFeatures: Feature[] = []
    let activeRestrictionType: 'exclusion' | 'inclusion' = 'exclusion'
    let activeRestrictionIndex = -1

    const interactions = map.getInteractions().getArray()
    const clickInteraction = interactions.find(
      (i): i is OverlayInteraction => !!(i as OverlayInteraction).overlay?.showAtCoordinate,
    )

    if (clickInteraction) {
      const originalShowAtCoordinate = clickInteraction.overlay!.showAtCoordinate!.bind(clickInteraction.overlay)
      clickInteraction.overlay!.showAtCoordinate = (coords, properties) => {
        const isRestrictionZone = properties?.overlayBodyTemplateId === 'overlay-body-mdss-restriction-zone'
        clickInteraction.overlay!.setPositioning?.(isRestrictionZone ? 'bottom-center' : 'top-center')
        clickInteraction.overlay!.setOffset?.(isRestrictionZone ? [0, -24] : [0, 0])
        const pointNumber = properties?.displayPointNumber
        const index = positions.findIndex(p => (p as TrackPosition).displayPointNumber === pointNumber)
        if (index !== -1) currentPointIndex = index
        originalShowAtCoordinate(coords, properties)
        if (index !== -1) updateNavVisibility(index)
      }
    }

    let highlightedExclusion: Feature | undefined
    const highlightStyle = new Style({
      fill: new Fill({ color: 'rgba(255, 0, 0, 0.3)' }),
      stroke: new Stroke({ color: 'rgba(255, 0, 0, 1)', width: 3 }),
    })

    const showRestrictionZone = (index: number, clickedCoordinate?: Coordinate) => {
      const feature = activeRestrictionFeatures[index]
      const geometry = feature?.getGeometry()
      if (!feature || !geometry) return

      const coordinate = clickedCoordinate ?? getCenter(geometry.getExtent())
      activeRestrictionIndex = index

      highlightedExclusion?.setStyle(undefined)
      highlightedExclusion = undefined
      if (activeRestrictionType === 'exclusion') {
        feature.setStyle(highlightStyle)
        highlightedExclusion = feature
      }

      const { address, schedule } = feature.getProperties()
      const dates = [
        formatZoneValue(schedule?.activeFrom, zoneDateFormat),
        formatZoneValue(schedule?.activeTo, zoneDateFormat),
      ].filter(Boolean)
      const times = [
        formatZoneValue(schedule?.applicableFrom, zoneTimeFormat),
        formatZoneValue(schedule?.applicableTo, zoneTimeFormat),
      ].filter(Boolean)
      const days = schedule?.recurrence?.daysOfWeek
        ?.map((day: string) => day.charAt(0).toUpperCase() + day.slice(1).toLowerCase())
        .join(', ')
      const scheduleLines = [dates.join(' - '), times.join(' to '), days].filter(Boolean)

      offsetMapCenterForOverlay(map, coordinate, true)
      clickInteraction!.overlay!.showAtCoordinate!(coordinate, {
        overlayTitleTemplateId: 'overlay-title-mdss-restriction-zone',
        overlayBodyTemplateId: 'overlay-body-mdss-restriction-zone',
        restrictionZoneCardTitle: escapeOverlayValue(
          activeRestrictionType === 'inclusion'
            ? mapContainer.dataset.inclusionZoneTitle
            : mapContainer.dataset.exclusionZoneTitle,
        ),
        restrictionZoneIndex: String(index + 1),
        restrictionZoneTotal: String(activeRestrictionFeatures.length),
        restrictionZoneFirstDisplay: index === 0 ? 'none' : 'inline-flex',
        restrictionZonePreviousDisplay: index === 0 ? 'none' : 'inline-flex',
        restrictionZoneNextDisplay: index === activeRestrictionFeatures.length - 1 ? 'none' : 'inline-flex',
        restrictionZoneLastDisplay: index === activeRestrictionFeatures.length - 1 ? 'none' : 'inline-flex',
        restrictionZoneSchedule: scheduleLines.length ? scheduleLines.map(escapeOverlayValue).join('<br>') : 'N/A',
        restrictionZoneAddress: escapeOverlayValue(address || undefined),
      })
      const overlay = getShadowRoot(emMap as EmMap)?.querySelector<HTMLElement>('.app-map__overlay')
      overlay?.setAttribute('role', 'dialog')
      overlay?.setAttribute('aria-modal', 'false')
      overlay?.setAttribute('tabindex', '-1')
    }

    map.on('singleclick', (event: { pixel: number[]; coordinate: Coordinate }) => {
      if ((!exclusionLayer && !inclusionLayer) || !clickInteraction?.overlay?.showAtCoordinate) return

      const zone = map.forEachFeatureAtPixel(
        event.pixel,
        (feature, layer) => ('setStyle' in feature ? { feature, layer } : undefined),
        { layerFilter: layer => layer === exclusionLayer || layer === inclusionLayer },
      )
      highlightedExclusion?.setStyle(undefined)
      highlightedExclusion = undefined
      if (!zone) return

      activeRestrictionType = zone.layer === inclusionLayer ? 'inclusion' : 'exclusion'
      activeRestrictionFeatures = activeRestrictionType === 'inclusion' ? inclusionFeatures : exclusionFeatures
      const zoneIndex = activeRestrictionFeatures.indexOf(zone.feature)
      if (zoneIndex !== -1) showRestrictionZone(zoneIndex, event.coordinate)
    })

    shadowRootMap?.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement
      const navButton = target.closest('[data-zone-nav]') as HTMLElement | null
      if (!navButton) return
      e.preventDefault()

      const indexByDirection: Record<string, number> = {
        first: 0,
        previous: activeRestrictionIndex - 1,
        next: activeRestrictionIndex + 1,
        last: activeRestrictionFeatures.length - 1,
      }
      const index = indexByDirection[navButton.dataset.zoneNav ?? '']
      if (index >= 0 && index < activeRestrictionFeatures.length) showRestrictionZone(index)
    })

    emMap.dispatchEvent(
      new CustomEvent('app:map:layers:ready', {
        bubbles: true,
        composed: true,
        detail: { message: 'All custom layers added' },
      }),
    )
    const nativeLayer = locationsLayer.getNativeLayer()
    if (nativeLayer && Array.isArray(nativeLayer)) {
      const layer = nativeLayer[0] as VectorLayer
      const locationSource = layer?.getSource?.()
      if (locationSource) {
        const extent = locationSource.getExtent()
        if (!isEmpty(extent)) {
          map.getView().fit(extent, {
            maxZoom: 20,
            padding: [30, 30, 30, 30],
            size: map.getSize(),
          })
        }
      }
    }

    if (document.querySelector('#map-pan-announce')) {
      initialiseDirectionScreenReader()
    }
  }

  setupMap()
}

export default initialiseLocationDataView
