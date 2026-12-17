import { formatDisplayValue } from '../presenters/helpers/formatters'
import GeolocationMechanism from '../types/entities/geolocationMechanism'
import { formatGpsDate } from '../utils/date'
import LocationsService, { type Location } from './locationsService'
import type { ApiDataRecency, ApiLatestLocationResponse } from '../data/locationsApiClient'
import casesLocationLocale from '../controllers/cases/cases-location.locale.json'
import { GetLocationsOptions } from '../data/locationsApiClient'

const KILOMETRES_PER_MILE = 1.609344

const convertKilometresPerHourToMilesPerHour = (speed: number | null): number | null =>
  typeof speed === 'number' ? Math.round((speed / KILOMETRES_PER_MILE) * 100) / 100 : speed

export interface CaseLocationBasePosition {
  positionId: number
  latitude: number
  longitude: number
  precision: number | null
  speed: number | null
  direction: number | null
  timestamp: string
  tagStatus: string | null
  geolocationMechanism: string
  sequenceNumber: number
  deviceId: number | null
  hdop: number | null
  geometry: string | null
  satellite: number | null
  lbs: number | null
  gpsDate: string | null
}

export interface CaseLocationPosition extends CaseLocationBasePosition {
  overlayTitleTemplateId: string
  overlayBodyTemplateId: string
  displayPointNumber: number
  displayTotalPoints: number
  displayGpsDate: string
  displayAccuracy: string
  displayLatitude: string
  displayLongitude: string
  displaySpeed: string
  displayGeolocationMechanism: string
  displayTagStatus?: string
  positionCardHeader: string
  positionCardHeaderConjuction: string
  positionCardAccuracyLabel: string
  positionCardDateTimeLabel: string
  positionCardLatLngLabel: string
  positionCardSpeedLabel: string
  positionCardGeolocationMechanismLabel: string
  positionCardTagStatusLabel?: string
}

export interface PositionsWithRecency {
  positions: CaseLocationBasePosition[]
  dataRecency: ApiDataRecency | null
}

export const getGeolocationMechanism = (value: number | null): GeolocationMechanism | 'Unknown' => {
  const mapping: Record<number, GeolocationMechanism> = {
    1: 'GPS',
    4: 'RF',
    5: 'LBS',
    6: 'WIFI',
  }

  if (value === null) {
    return 'Unknown'
  }

  return mapping[value] || 'Unknown'
}

const hasCoordinates = (location: Location): location is Location & { latitude: number; longitude: number } => {
  return typeof location.latitude === 'number' && typeof location.longitude === 'number'
}

export default class CaseLocationActivityService {
  constructor(private readonly locationsService: LocationsService) {}

  async getPositions(
    username: string,
    personIdentifier: string,
    from: string,
    to: string,
    options: GetLocationsOptions = {},
  ): Promise<CaseLocationBasePosition[]> {
    const { positions } = await this.getPositionsWithRecency(username, personIdentifier, from, to, options)
    return positions
  }

  async getPositionsWithRecency(
    username: string,
    personIdentifier: string,
    from: string,
    to: string,
    options: GetLocationsOptions = {},
  ): Promise<PositionsWithRecency> {
    const result = await this.locationsService.getLocations(username, personIdentifier, from, to, options)

    return {
      positions: result.locations.filter(hasCoordinates).map((location, index) => this.mapLocation(location, index)),
      dataRecency: result.dataRecency,
    }
  }

  async getLatestLocation(username: string, personIdentifier: string, crn: string): Promise<ApiLatestLocationResponse> {
    return this.locationsService.getLatestLocation(username, personIdentifier, crn)
  }

  annotatePositionsWithDisplayProperties(positions: Array<CaseLocationBasePosition>): Array<CaseLocationPosition> {
    return positions
      .sort((a, b) => new Date(a.gpsDate).getTime() - new Date(b.gpsDate).getTime())
      .map((position, index) => ({
        ...position,
        overlayTitleTemplateId: 'overlay-title-mdss-location',
        overlayBodyTemplateId: 'overlay-body-mdss-location',
        displayPointNumber: index + 1,
        displayTotalPoints: positions.length,
        displayGpsDate: formatGpsDate(position.gpsDate) || 'N/A',
        displayAccuracy: formatDisplayValue(position.precision, ' metres', 'N/A'),
        displayLatitude: formatDisplayValue(position.latitude, '', 'N/A'),
        displayLongitude: formatDisplayValue(position.longitude, '', 'N/A'),
        displaySpeed: formatDisplayValue(
          convertKilometresPerHourToMilesPerHour(position.speed),
          ' miles per hour',
          'N/A',
        ),
        displayGeolocationMechanism: position.geolocationMechanism,
        displayTagStatus: formatDisplayValue(position.tagStatus, '', 'N/A'),
        positionCardHeader: casesLocationLocale.overlay.point,
        positionCardHeaderConjuction: casesLocationLocale.overlay.conjuction,
        positionCardAccuracyLabel: casesLocationLocale.overlay.accuracy,
        positionCardDateTimeLabel: casesLocationLocale.overlay.dateTime,
        positionCardLatLngLabel: casesLocationLocale.overlay.latLng,
        positionCardSpeedLabel: casesLocationLocale.overlay.speed,
        positionCardGeolocationMechanismLabel: casesLocationLocale.overlay.geolocationMechanism,
        positionCardTagStatusLabel: casesLocationLocale.overlay.tagStatus,
      }))
  }

  private mapLocation(
    location: Location & { latitude: number; longitude: number },
    index: number,
  ): CaseLocationBasePosition {
    return {
      positionId: location.id ?? index + 1,
      latitude: location.latitude,
      longitude: location.longitude,
      precision: location.precision,
      speed: location.speed,
      direction: location.direction,
      timestamp: location.gpsDate ?? '',
      geolocationMechanism: getGeolocationMechanism(location.lbs),
      sequenceNumber: index + 1,
      deviceId: location.deviceId,
      hdop: location.hdop,
      geometry: location.geometry,
      satellite: location.satellite,
      lbs: location.lbs,
      gpsDate: location.gpsDate,
      tagStatus: location.tagStatus ?? null,
    }
  }
}
