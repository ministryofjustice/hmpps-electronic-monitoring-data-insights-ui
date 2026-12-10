import { Request, Response } from 'express'
import type session from 'express-session'
import type { Person } from '../../services/peopleService'
import type PeopleService from '../../services/peopleService'
import { user } from '../../routes/testutils/appSetup'
import AuditService, { Page } from '../../services/auditService'
import CaseLocationActivityService, {
  type CaseLocationBasePosition,
  type PositionsWithRecency,
} from '../../services/caseLocationActivityService'
import DateSearchValidationService from '../../services/dateSearchValidationService'
import PeopleExclusionService from '../../services/peopleExclusionService'
import casesLocationLocale from '../cases/cases-location.locale.json'
import PeopleController from './peopleController'
import { Geometry } from '../../data/peopleExclusionApiClient'

jest.mock('../../services/auditService')
jest.mock('../../services/peopleExclusionService')

describe('PeopleController', () => {
  let peopleService: jest.Mocked<PeopleService>
  let auditService: jest.Mocked<AuditService>
  let caseLocationActivityService: {
    getPositionsWithRecency: jest.Mock
    getLatestLocation: jest.Mock
    annotatePositionsWithDisplayProperties: jest.Mock
  }
  let dateSearchValidationService: jest.Mocked<DateSearchValidationService>
  let peopleExclusionService: jest.Mocked<PeopleExclusionService>
  let controller: PeopleController
  let req: Partial<Request>
  let res: Partial<Response>

  const firstPerson: Person = {
    id: '41591',
    consumerId: '9b74b1071beb2210743d8551f54bcbcc',
    name: 'DEVWR0004718',
    nomisId: 'Q0788IA',
    pncId: 'MU50/038758B',
    deliusId: 'X31092',
    horId: 'C5011307',
    ceprId: null,
    prisonId: 'J05007',
    dateOfBirth: '2020-01-01',
    address: {
      postcode: 'BL2 1EW',
      city: 'Bolton',
      street: '2 Dunlin Close',
    },
  }

  beforeEach(() => {
    auditService = new AuditService(null) as jest.Mocked<AuditService>

    caseLocationActivityService = {
      getPositionsWithRecency: jest.fn(),
      getLatestLocation: jest.fn().mockResolvedValue({ locations: [], dataRecency: null }),
      annotatePositionsWithDisplayProperties: jest.fn(positions => positions),
    }

    dateSearchValidationService = {
      validateDateSearchRequest: jest.fn().mockReturnValue({ success: true }),
    } as unknown as jest.Mocked<DateSearchValidationService>

    peopleService = {
      searchPeople: jest.fn(),
    } as unknown as jest.Mocked<PeopleService>

    peopleExclusionService = new PeopleExclusionService(null) as jest.Mocked<PeopleExclusionService>

    req = {
      id: 'test-correlation-id',
      params: { delius_id: 'X31092' },
      query: {},
      originalUrl: '/people/X31092/locations',
      session: {} as Request['session'],
    }

    res = {
      locals: { user },
      render: jest.fn(),
      redirect: jest.fn(),
    }

    controller = new PeopleController(
      peopleService,
      auditService,
      caseLocationActivityService as unknown as CaseLocationActivityService,
      dateSearchValidationService,
      peopleExclusionService,
    )
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  it('renders the first person for the supplied delius id', async () => {
    peopleService.searchPeople.mockResolvedValue({
      people: [firstPerson],
      nextToken: null,
    })

    await controller.getPersonByDeliusId(req as Request, res as Response)

    expect(peopleService.searchPeople).toHaveBeenCalledWith(user.username, 'X31092')
    expect(req.session).toEqual({
      peopleSelection: {
        X31092: {
          personId: '41591',
          consumerId: '9b74b1071beb2210743d8551f54bcbcc',
          fullName: 'DEVWR0004718',
          dateOfBirth: '2020-01-01',
        },
      },
    })
    expect(res.render).toHaveBeenCalledWith('pages/person', {
      activeNav: 'people',
      fullName: firstPerson.name,
      popData: {
        crn: firstPerson.deliusId,
        dateOfBirth: firstPerson.dateOfBirth,
      },
      showComplianceBadge: false,
      person: firstPerson,
    })
  })

  it('redirects onward after hydrating session when redirectTo is provided', async () => {
    peopleService.searchPeople.mockResolvedValue({
      people: [firstPerson],
      nextToken: null,
    })
    req.query = { redirectTo: '/people/X31092/locations' }

    await controller.getPersonByDeliusId(req as Request, res as Response)

    expect(res.redirect).toHaveBeenCalledWith('/people/X31092/locations')
    expect(res.render).not.toHaveBeenCalled()
    expect(req.session).toEqual({
      peopleSelection: {
        X31092: {
          personId: '41591',
          consumerId: '9b74b1071beb2210743d8551f54bcbcc',
          fullName: 'DEVWR0004718',
          dateOfBirth: '2020-01-01',
        },
      },
    })
  })

  it('renders person not found instead of redirecting onward when redirectTo is provided and no person is found', async () => {
    peopleService.searchPeople.mockResolvedValue({
      people: [],
      nextToken: null,
    })
    req.query = { redirectTo: '/people/X31092/locations' }

    await controller.getPersonByDeliusId(req as Request, res as Response)

    expect(res.redirect).not.toHaveBeenCalled()
    expect(req.session).toEqual({})
    expect(res.render).toHaveBeenCalledWith('pages/person', {
      activeNav: 'people',
      fullName: 'Person not found',
      popData: null,
      showComplianceBadge: false,
      person: null,
    })
  })

  it('does not redirect to an unrecognised redirectTo path', async () => {
    peopleService.searchPeople.mockResolvedValue({
      people: [firstPerson],
      nextToken: null,
    })
    req.query = { redirectTo: 'https://example.com' }

    await controller.getPersonByDeliusId(req as Request, res as Response)

    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith('pages/person', {
      activeNav: 'people',
      fullName: firstPerson.name,
      popData: {
        crn: firstPerson.deliusId,
        dateOfBirth: firstPerson.dateOfBirth,
      },
      showComplianceBadge: false,
      person: firstPerson,
    })
  })

  const setPersonContext = (overrides: Partial<session.SessionData['peopleSelection'][string]> = {}) => {
    req.session = {
      peopleSelection: {
        X31092: {
          personId: '41591',
          consumerId: '9b74b1071beb2210743d8551f54bcbcc',
          fullName: 'DEVWR0004718',
          dateOfBirth: '2020-01-01',
          ...overrides,
        },
      },
    } as unknown as session.Session & Partial<session.SessionData>
  }

  it('renders the initial location map page when state exists in session for the delius id', async () => {
    setPersonContext()

    await controller.location(req as Request, res as Response)

    expect(auditService.logPageView).toHaveBeenCalledWith(Page.PEOPLE_LOCATION_PAGE, {
      who: user.username,
      correlationId: 'test-correlation-id',
    })
    expect(caseLocationActivityService.getPositionsWithRecency).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        activeNav: 'cases',
        activeTab: 'locations',
        locale: casesLocationLocale,
        fullName: 'DEVWR0004718',
        popData: {
          age: 6,
          crn: 'X31092',
          dateOfBirth: '2020-01-01',
        },
        showComplianceBadge: false,
        personContext: {
          personId: '41591',
          consumerId: '9b74b1071beb2210743d8551f54bcbcc',
          fullName: 'DEVWR0004718',
          dateOfBirth: '2020-01-01',
        },
        positions: [],
        dateFilterForm: {
          action: '/people/X31092/locations',
          values: {
            fromDate: { date: '', hour: '', minute: '' },
            toDate: { date: '', hour: '', minute: '' },
          },
          errors: [],
          errorSummary: [],
          showCrn: false,
        },
        hasSearched: false,
        isMapLoading: false,
        fromDate: '',
        toDate: '',
        locationAlert: null,
        exclusionZones: null,
        mapControls: {
          baseLayer: 'street',
          tracks: true,
          confidence: true,
          numbers: true,
          heatmap: false,
          heatmapLevels: { veryHigh: true, high: true, medium: true, low: true },
          exclusion: false,
          inclusion: false,
        },
        currentUrl: encodeURIComponent('/people/X31092/locations'),
      }),
    )
  })

  it('fetches locations using person context personId for a valid search', async () => {
    setPersonContext()
    req.query = {
      start: { date: '12/01/2026', hour: '10', minute: '00' },
      end: { date: '14/01/2026', hour: '11', minute: '00' },
    }
    req.originalUrl =
      '/people/X31092/locations?start[date]=12/01/2026&start[hour]=10&start[minute]=00&end[date]=14/01/2026&end[hour]=11&end[minute]=00'
    const positions: CaseLocationBasePosition[] = [
      {
        positionId: 1,
        latitude: 51.5,
        longitude: -0.1,
        precision: 10,
        speed: 0,
        direction: 0,
        timestamp: '2026-01-12T10:00:00.000Z',
        geolocationMechanism: 'GPS',
        sequenceNumber: 1,
        deviceId: null,
        hdop: null,
        geometry: null,
        satellite: null,
        lbs: null,
        gpsDate: '2026-01-12T10:00:00.000Z',
        tagStatus: 'Exclusion breach',
      },
    ]
    const annotatedPositions = [{ ...positions[0], displayPointNumber: 1 }]
    caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions, dataRecency: null })
    caseLocationActivityService.annotatePositionsWithDisplayProperties.mockReturnValue(annotatedPositions)

    await controller.location(req as Request, res as Response)

    expect(caseLocationActivityService.getPositionsWithRecency).toHaveBeenCalledWith(
      user.username,
      '41591',
      '2026-01-12T10:00:00.000Z',
      '2026-01-14T11:00:00.000Z',
      { crn: 'X31092' },
    )
    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        positions: annotatedPositions,
        hasSearched: true,
        isMapLoading: true,
        fromDate: '2026-01-12T10:00:00.000Z',
        toDate: '2026-01-14T11:00:00.000Z',
        locationAlert: null,
        exclusionZones: null,
        dateFilterForm: expect.objectContaining({
          showCrn: false,
          values: {
            fromDate: { date: '12/01/2026', hour: '10', minute: '00', second: '00' },
            toDate: { date: '14/01/2026', hour: '11', minute: '00', second: '00' },
          },
        }),
      }),
    )
  })

  it('preserves submitted date formatting in the location search form', async () => {
    setPersonContext()
    req.query = {
      start: { date: '02/06/2026', hour: '01', minute: '05' },
      end: { date: '03/06/2026', hour: '02', minute: '06' },
    }
    caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions: [], dataRecency: null })

    await controller.location(req as Request, res as Response)

    expect(caseLocationActivityService.getPositionsWithRecency).toHaveBeenCalledWith(
      user.username,
      '41591',
      '2026-06-02T00:05:00.000Z',
      '2026-06-03T01:06:00.000Z',
      { crn: 'X31092' },
    )
    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        dateFilterForm: expect.objectContaining({
          values: {
            fromDate: { date: '02/06/2026', hour: '01', minute: '05', second: '00' },
            toDate: { date: '03/06/2026', hour: '02', minute: '06', second: '00' },
          },
        }),
      }),
    )
  })

  it('renders validation errors for an invalid search and does not fetch locations', async () => {
    setPersonContext()
    res.locals.enableExclusionZones = true
    req.query = {
      start: { date: '', hour: '', minute: '' },
      end: { date: '14/01/2026', hour: '11', minute: '00' },
    }

    await controller.location(req as Request, res as Response)

    expect(caseLocationActivityService.getPositionsWithRecency).not.toHaveBeenCalled()
    expect(peopleExclusionService.getRestrictionZones).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        hasSearched: true,
        isMapLoading: false,
        locationAlert: null,
        exclusionZones: null,
        dateFilterForm: expect.objectContaining({
          showCrn: false,
          errors: expect.arrayContaining([
            expect.objectContaining({
              field: expect.stringContaining('start'),
            }),
          ]),
          errorSummary: expect.arrayContaining([
            expect.objectContaining({
              href: expect.stringContaining('#start'),
            }),
          ]),
        }),
      }),
    )
  })

  it('shows a no results alert for a valid search with no positions', async () => {
    setPersonContext()
    req.query = {
      start: { date: '12/01/2026', hour: '10', minute: '00' },
      end: { date: '14/01/2026', hour: '11', minute: '00' },
    }
    caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions: [], dataRecency: null })

    await controller.location(req as Request, res as Response)

    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        locationAlert: { text: casesLocationLocale.alerts.noResults },
      }),
    )
  })

  it('shows a fetch error alert when the location service fails', async () => {
    setPersonContext()
    res.locals.enableExclusionZones = true
    req.query = {
      start: { date: '12/01/2026', hour: '10', minute: '00' },
      end: { date: '14/01/2026', hour: '11', minute: '00' },
    }
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
    caseLocationActivityService.getPositionsWithRecency.mockRejectedValue(new Error('Search service error'))
    peopleExclusionService.getRestrictionZones.mockResolvedValue({ exclusionZones: [], inclusionZones: [] })

    await controller.location(req as Request, res as Response)

    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        locationAlert: { text: casesLocationLocale.alerts.fetchError },
        exclusionZones: [],
        inclusionZones: [],
      }),
    )
    expect(consoleErrorSpy).toHaveBeenCalledWith('Error fetching locations:', expect.any(Error))
    consoleErrorSpy.mockRestore()
  })

  it('shows a fetch error alert when person context does not include personId', async () => {
    setPersonContext({ personId: '' })
    req.query = {
      start: { date: '12/01/2026', hour: '10', minute: '00' },
      end: { date: '14/01/2026', hour: '11', minute: '00' },
    }

    await controller.location(req as Request, res as Response)

    expect(caseLocationActivityService.getPositionsWithRecency).not.toHaveBeenCalled()
    expect(caseLocationActivityService.getLatestLocation).not.toHaveBeenCalled()
    expect(peopleExclusionService.getRestrictionZones).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith(
      'pages/personLocation',
      expect.objectContaining({
        locationAlert: { text: casesLocationLocale.alerts.fetchError },
      }),
    )
  })

  it('redirects back through the person page when location state is missing', async () => {
    await controller.location(req as Request, res as Response)

    expect(res.redirect).toHaveBeenCalledWith('/people/X31092?redirectTo=%2Fpeople%2FX31092%2Flocations')
    expect(res.render).not.toHaveBeenCalled()
    expect(caseLocationActivityService.getPositionsWithRecency).not.toHaveBeenCalled()
    expect(caseLocationActivityService.getLatestLocation).not.toHaveBeenCalled()
    expect(peopleExclusionService.getRestrictionZones).not.toHaveBeenCalled()
  })

  describe('exclusion zones feature', () => {
    beforeEach(() => {
      setPersonContext()
      req.query = {
        start: { date: '12/01/2026', hour: '10', minute: '00' },
        end: { date: '14/01/2026', hour: '11', minute: '00' },
      }
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions: [], dataRecency: null })
    })

    it('starts the restriction lookup before the positions request completes', async () => {
      res.locals.enableExclusionZones = true
      let releasePositions!: (result: PositionsWithRecency) => void
      caseLocationActivityService.getPositionsWithRecency.mockImplementation(
        () =>
          new Promise<PositionsWithRecency>(resolve => {
            releasePositions = resolve
          }),
      )
      peopleExclusionService.getRestrictionZones.mockResolvedValue({ exclusionZones: [], inclusionZones: [] })

      const locationRequest = controller.location(req as Request, res as Response)
      await new Promise<void>(resolve => {
        setImmediate(resolve)
      })

      expect(caseLocationActivityService.getPositionsWithRecency).toHaveBeenCalled()
      expect(peopleExclusionService.getRestrictionZones).toHaveBeenCalled()

      releasePositions({ positions: [], dataRecency: null })
      await locationRequest
    })

    it('fetches and passes exclusion zones when enableExclusionZones feature flag is true', async () => {
      res.locals.enableExclusionZones = true
      const mockExclusionZones = [
        {
          restrictionZoneId: 1,
          name: 'Zone A',
          address: '1 Test St',
          geometry: {} as Geometry,
          restrictionType: 'EXCLUSION' as const,
          schedule: {
            scheduleType: 'SCHEDULED',
            activeFrom: '',
            activeTo: '',
            applicableFrom: '',
            applicableTo: '',
          },
        },
      ]
      peopleExclusionService.getRestrictionZones.mockResolvedValue({
        exclusionZones: mockExclusionZones,
        inclusionZones: [],
      })

      await controller.location(req as Request, res as Response)

      expect(peopleExclusionService.getRestrictionZones).toHaveBeenCalledWith(
        user.username,
        '41591',
        'X31092',
        true,
        true,
      )
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          exclusionZones: mockExclusionZones,
        }),
      )
    })

    it('handles service errors gracefully when fetching exclusion zones fails', async () => {
      res.locals.enableExclusionZones = true
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
      const positions: CaseLocationBasePosition[] = [
        {
          positionId: 1,
          latitude: 51.5,
          longitude: -0.1,
          precision: 10,
          speed: 0,
          direction: 0,
          timestamp: '2026-01-12T10:00:00.000Z',
          geolocationMechanism: 'GPS',
          sequenceNumber: 1,
          deviceId: null,
          hdop: null,
          geometry: null,
          satellite: null,
          lbs: null,
          gpsDate: '2026-01-12T10:00:00.000Z',
          tagStatus: null,
        },
      ]
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions, dataRecency: null })
      peopleExclusionService.getRestrictionZones.mockRejectedValue(new Error('Exclusion service down'))

      await controller.location(req as Request, res as Response)

      expect(peopleExclusionService.getRestrictionZones).toHaveBeenCalledWith(
        user.username,
        '41591',
        'X31092',
        true,
        true,
      )

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error fetching exclusion zones:', expect.any(Error))
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          positions,
          exclusionZones: null,
          inclusionZones: null,
        }),
      )

      consoleErrorSpy.mockRestore()
    })

    it('does not attempt to fetch exclusion zones when enableExclusionZones is false or undefined', async () => {
      res.locals.enableExclusionZones = false

      await controller.location(req as Request, res as Response)

      expect(peopleExclusionService.getRestrictionZones).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          exclusionZones: null,
        }),
      )
    })
  })

  describe('data recency', () => {
    beforeEach(() => {
      setPersonContext()
      req.query = {
        start: { date: '12/01/2026', hour: '10', minute: '00' },
        end: { date: '14/01/2026', hour: '11', minute: '00' },
      }
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({ positions: [], dataRecency: null })
    })

    it('fetches latest recency when there are no location search parameters', async () => {
      req.query = {}
      const timestamp = new Date(Date.now() - 60_000).toISOString()
      caseLocationActivityService.getLatestLocation.mockResolvedValue({
        locations: [],
        dataRecency: { messageCode: 'PERSON_DATA_CURRENT', timestamp },
      })

      await controller.location(req as Request, res as Response)

      expect(caseLocationActivityService.getLatestLocation).toHaveBeenCalledWith(user.username, '41591', 'X31092')
      expect(caseLocationActivityService.getPositionsWithRecency).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          dataRecencyState: 'current',
          dataRecencyLatestDate: expect.any(String),
          dataRecencyLatestTime: expect.any(String),
        }),
      )
      expect(caseLocationActivityService.getLatestLocation.mock.invocationCallOrder[0]).toBeLessThan(
        (res.render as jest.Mock).mock.invocationCallOrder[0],
      )
    })

    it('uses recency from the location search response without calling the cached endpoint', async () => {
      const timestamp = new Date(Date.now() - 60_000).toISOString()
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({
        positions: [],
        dataRecency: { messageCode: 'PERSON_DATA_CURRENT', timestamp },
      })

      await controller.location(req as Request, res as Response)

      expect(caseLocationActivityService.getLatestLocation).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({ dataRecencyState: 'current' }),
      )
    })

    it('marks current-coded data as delayed when its timestamp is outside the 15-minute window', async () => {
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({
        positions: [],
        dataRecency: {
          messageCode: 'PERSON_DATA_CURRENT',
          timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
        },
      })

      await controller.location(req as Request, res as Response)

      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          dataRecencyState: 'person-delayed',
        }),
      )
    })

    it.each([
      ['PERSON_DATA_DELAYED', 'person-delayed'],
      ['GLOBAL_DATA_DELAYED', 'global-delayed'],
    ] as const)('maps %s recency to %s', async (messageCode, expectedState) => {
      caseLocationActivityService.getPositionsWithRecency.mockResolvedValue({
        positions: [],
        dataRecency: { messageCode, timestamp: new Date().toISOString() },
      })

      await controller.location(req as Request, res as Response)

      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({ dataRecencyState: expectedState }),
      )
    })

    it('uses fallback messaging when latest recency is unavailable', async () => {
      req.query = {}
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
      caseLocationActivityService.getLatestLocation.mockRejectedValue(new Error('Recency service down'))

      await controller.location(req as Request, res as Response)

      expect(caseLocationActivityService.getLatestLocation).toHaveBeenCalledWith(user.username, '41591', 'X31092')
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error fetching data recency:', expect.any(Error))
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({ dataRecencyState: null }),
      )

      consoleErrorSpy.mockRestore()
    })

    it('uses fallback messaging when the latest-location cache has no timestamp', async () => {
      req.query = {}
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
      caseLocationActivityService.getLatestLocation.mockRejectedValue(
        Object.assign(new Error('No cached location timestamp'), { status: 404 }),
      )

      await controller.location(req as Request, res as Response)

      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({ dataRecencyState: null }),
      )
      expect(consoleErrorSpy).not.toHaveBeenCalled()
      consoleErrorSpy.mockRestore()
    })

    it('does not request cached recency when the location search fails', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation()
      caseLocationActivityService.getPositionsWithRecency.mockRejectedValue(new Error('Location service down'))
      await controller.location(req as Request, res as Response)

      expect(caseLocationActivityService.getLatestLocation).not.toHaveBeenCalled()
      expect(res.render).toHaveBeenCalledWith(
        'pages/personLocation',
        expect.objectContaining({
          hasSearched: true,
          dataRecencyState: null,
        }),
      )
      consoleErrorSpy.mockRestore()
    })
  })
})
