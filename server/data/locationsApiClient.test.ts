import { asSystem } from '@ministryofjustice/hmpps-rest-client'
import type { AuthenticationClient } from '@ministryofjustice/hmpps-auth-clients'
import LocationsApiClient, {
  type ApiLatestLocationResponse,
  type ApiLocation,
  type ApiLocationsResponse,
} from './locationsApiClient'

describe('LocationsApiClient', () => {
  const authenticationClient = {} as AuthenticationClient
  const username = 'user1'
  const personId = '41591'
  const crn = 'X31092'
  const positionId = '98765'
  const from = '2026-03-24T00:00:00Z'
  const to = '2026-03-25T00:00:00Z'
  const nextToken = 'next-page-token'

  let locationsApiClient: LocationsApiClient

  const locationsResponse: ApiLocationsResponse = {
    locations: [
      {
        positionId: 98765,
        deviceId: 12345,
        gpsDate: '2026-03-24T12:00:00Z',
        speed: 0,
        satellite: 8,
        direction: 180,
        precision: 10,
        lbs: 1,
        hdop: 1,
        geometry: 'POINT(-2.429 53.578)',
        latitude: 53.578,
        longitude: -2.429,
        tagStatus: null,
      },
    ],
    nextToken: null,
  }

  const locationResponse: ApiLocation[] = locationsResponse.locations
  const latestLocationResponse: ApiLatestLocationResponse = {
    locations: [],
    latestPositionGpsDate: '2026-03-24T12:00:00Z',
    dataRecency: {
      messageCode: 'PERSON_DATA_CURRENT',
      timestamp: '2026-03-24T12:00:00Z',
    },
  }

  beforeEach(() => {
    locationsApiClient = new LocationsApiClient(authenticationClient)
  })

  describe('getLocations', () => {
    it('calls the locations endpoint with personId and date range using the system token for the username', async () => {
      const getSpy = jest.spyOn(locationsApiClient, 'get').mockResolvedValue(locationsResponse)

      const result = await locationsApiClient.getLocations(username, personId, from, to, { crn })
      expect(result).toEqual(locationsResponse)
      expect(getSpy).toHaveBeenCalledWith(
        {
          path: `/people/${personId}/locations`,
          query: { from, to, crn },
        },
        asSystem(username),
      )
    })

    it('includes nextToken when provided', async () => {
      const getSpy = jest.spyOn(locationsApiClient, 'get').mockResolvedValue(locationsResponse)

      await locationsApiClient.getLocations(username, personId, from, to, { nextToken })
      expect(getSpy).toHaveBeenCalledWith(
        {
          path: `/people/${personId}/locations`,
          query: { from, to, nextToken },
        },
        asSystem(username),
      )
    })
  })

  describe('getLocation', () => {
    it('calls the single location endpoint with personId and positionId using the system token for the username', async () => {
      const getSpy = jest.spyOn(locationsApiClient, 'get').mockResolvedValue(locationResponse)

      const result = await locationsApiClient.getLocation(username, personId, positionId)

      expect(result).toEqual(locationResponse)
      expect(getSpy).toHaveBeenCalledWith(
        {
          path: `/people/${personId}/locations/${positionId}`,
        },
        asSystem(username),
      )
    })
  })

  describe('getLatestLocation', () => {
    it('calls the latest location endpoint with personId and CRN using the system token for the username', async () => {
      const getSpy = jest.spyOn(locationsApiClient, 'get').mockResolvedValue(latestLocationResponse)

      const result = await locationsApiClient.getLatestLocation(username, personId, crn)

      expect(result).toEqual(latestLocationResponse)
      expect(getSpy).toHaveBeenCalledWith(
        {
          path: `/people/${personId}/locations/latest`,
          query: { crn },
        },
        asSystem(username),
      )
    })
  })
})
