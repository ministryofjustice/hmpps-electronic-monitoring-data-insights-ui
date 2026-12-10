import type LocationsApiClient from '../data/locationsApiClient'
import type {
  ApiDataRecency,
  ApiLatestLocationResponse,
  ApiLocation,
  GetLocationsOptions,
} from '../data/locationsApiClient'

export type Location = {
  id: number | null
  deviceId: number | null
  gpsDate: string | null
  speed: number | null
  satellite: number | null
  direction: number | null
  precision: number | null
  lbs: number | null
  hdop: number | null
  geometry: string | null
  latitude: number | null
  longitude: number | null
  tagStatus: string | null
}

export type LocationsResult = {
  locations: Location[]
  nextToken: string | null
  dataRecency: ApiDataRecency | null
}

export default class LocationsService {
  constructor(private readonly locationsApiClient: LocationsApiClient) {}

  async getLocations(
    username: string,
    personIdentifier: string,
    from: string,
    to: string,
    options: GetLocationsOptions = {},
    nextToken?: string,
  ): Promise<LocationsResult> {
    const response = await this.locationsApiClient.getLocations(username, personIdentifier, from, to, options)

    return {
      locations: response.locations.map(location => this.mapLocation(location)),
      nextToken: response.nextToken,
      dataRecency: response.dataRecency ?? null,
    }
  }

  async getLocation(username: string, personIdentifier: string, positionId: string): Promise<Location[]> {
    const locations = await this.locationsApiClient.getLocation(username, personIdentifier, positionId)
    return locations.map(location => this.mapLocation(location))
  }

  async getLatestLocation(username: string, personIdentifier: string, crn: string): Promise<ApiLatestLocationResponse> {
    return this.locationsApiClient.getLatestLocation(username, personIdentifier, crn)
  }

  private mapLocation(location: ApiLocation): Location {
    return {
      id: location.positionId,
      deviceId: location.deviceId,
      gpsDate: location.gpsDate,
      speed: location.speed,
      satellite: location.satellite,
      direction: location.direction,
      precision: location.precision,
      lbs: location.lbs,
      hdop: location.hdop,
      geometry: location.geometry,
      latitude: location.latitude,
      longitude: location.longitude,
      tagStatus: location.tagStatus ?? null,
    }
  }
}
