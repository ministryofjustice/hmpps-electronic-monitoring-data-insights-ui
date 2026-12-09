import CaseLocationActivityService, { CaseLocationBasePosition } from './caseLocationActivityService'
import type { ApiLatestLocationResponse } from '../data/locationsApiClient'
import LocationsService from './locationsService'

describe('CaseLocationActivityService', () => {
  let locationsService: jest.Mocked<LocationsService>
  let caseLocationActivityService: CaseLocationActivityService

  beforeEach(() => {
    locationsService = {
      getLocations: jest.fn(),
      getLatestLocation: jest.fn(),
    } as unknown as jest.Mocked<LocationsService>

    caseLocationActivityService = new CaseLocationActivityService(locationsService)
  })

  it('maps API locations into base case positions', async () => {
    locationsService.getLocations.mockResolvedValue({
      locations: [
        {
          id: 12,
          deviceId: 34,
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
          tagStatus: 'Exclusion breach',
        },
      ],
      nextToken: null,
      dataRecency: null,
    })

    const result = await caseLocationActivityService.getPositions(
      'user1',
      'X172591',
      '2026-03-24T00:00:00Z',
      '2026-03-25T00:00:00Z',
    )

    expect(result).toEqual([
      expect.objectContaining({
        positionId: 12,
        latitude: 53.578,
        longitude: -2.429,
        timestamp: '2026-03-24T12:00:00Z',
        geolocationMechanism: 'GPS',
        sequenceNumber: 1,
      }),
    ])
  })

  it('returns positions with recency metadata from the locations search', async () => {
    const dataRecency = { messageCode: 'PERSON_DATA_DELAYED' as const, timestamp: '2026-03-24T12:00:00Z' }
    locationsService.getLocations.mockResolvedValue({ locations: [], nextToken: null, dataRecency })

    const result = await caseLocationActivityService.getPositionsWithRecency(
      'user1',
      'X172591',
      '2026-03-24T00:00:00Z',
      '2026-03-25T00:00:00Z',
      { crn: 'X31092' },
    )

    expect(result).toEqual({ positions: [], dataRecency })
  })

  it('fetches latest location recency through the locations service', async () => {
    const response: ApiLatestLocationResponse = {
      locations: [],
      dataRecency: {
        messageCode: 'PERSON_DATA_CURRENT',
        timestamp: '2026-03-24T12:00:00Z',
      },
    }
    locationsService.getLatestLocation.mockResolvedValue(response)

    await expect(caseLocationActivityService.getLatestLocation('user1', '41591', 'X31092')).resolves.toEqual(response)
    expect(locationsService.getLatestLocation).toHaveBeenCalledWith('user1', '41591', 'X31092')
  })

  it('annotates positions with ping card display fields', () => {
    const result = caseLocationActivityService.annotatePositionsWithDisplayProperties([
      {
        positionId: 1,
        latitude: 51.5,
        longitude: -0.1,
        precision: 10,
        speed: 16.09344,
        direction: null,
        timestamp: '',
        geolocationMechanism: 'Unknown',
        sequenceNumber: 1,
        deviceId: null,
        hdop: null,
        geometry: null,
        satellite: null,
        lbs: null,
        gpsDate: null,
        tagStatus: null,
      },
    ])

    expect(result[0]).toEqual(
      expect.objectContaining({
        displayPointNumber: 1,
        displayGpsDate: 'N/A',
        displayAccuracy: '10 metres',
        displaySpeed: '10 miles per hour',
        displayGeolocationMechanism: 'Unknown',
        positionCardHeader: 'Point',
        positionCardHeaderConjuction: 'of',
        positionCardAccuracyLabel: 'Accuracy',
        positionCardDateTimeLabel: 'Date, time',
        positionCardSpeedLabel: 'Speed',
        positionCardGeolocationMechanismLabel: 'Signal type',
        positionCardTagStatusLabel: 'Tag status',
      }),
    )
  })

  it('uses N/A when the speed is unavailable', () => {
    const position: CaseLocationBasePosition = {
      positionId: 1,
      latitude: 51.5,
      longitude: -0.1,
      precision: null,
      speed: null,
      direction: null,
      timestamp: '',
      geolocationMechanism: 'Unknown',
      sequenceNumber: 1,
      deviceId: null,
      hdop: null,
      geometry: null,
      satellite: null,
      lbs: null,
      gpsDate: null,
      tagStatus: null,
    }

    const result = caseLocationActivityService.annotatePositionsWithDisplayProperties([position])

    expect(result[0].displaySpeed).toBe('N/A')
  })

  it('filters out locations without coordinates', async () => {
    locationsService.getLocations.mockResolvedValue({
      locations: [
        {
          id: null,
          deviceId: null,
          gpsDate: null,
          speed: null,
          satellite: null,
          direction: null,
          precision: null,
          lbs: null,
          hdop: null,
          geometry: null,
          latitude: null,
          longitude: null,
          tagStatus: null,
        },
        {
          id: null,
          deviceId: null,
          gpsDate: null,
          speed: null,
          satellite: null,
          direction: null,
          precision: null,
          lbs: null,
          hdop: null,
          geometry: null,
          latitude: 51.5,
          longitude: -0.1,
          tagStatus: null,
        },
      ],
      nextToken: null,
      dataRecency: null,
    })

    const result = await caseLocationActivityService.getPositions(
      'user1',
      'X172591',
      '2026-03-24T00:00:00Z',
      '2026-03-25T00:00:00Z',
    )

    expect(result).toHaveLength(1)
    expect(result[0]).toEqual(
      expect.objectContaining({
        positionId: 1,
        latitude: 51.5,
        longitude: -0.1,
      }),
    )
  })
})
