import express, { type Express, type Request, type Response } from 'express'
import request from 'supertest'
import createErrorHandler from './errorHandler'
import { appWithAllRoutes } from './routes/testutils/appSetup'
import nunjucksSetup from './utils/nunjucksSetup'
import PeopleService from './services/peopleService'

let app: Express

beforeEach(() => {
  app = appWithAllRoutes({})
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('GET 404', () => {
  it('should render the error message in dev mode', () => {
    return request(app)
      .get('/unknown')
      .expect(404)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Not Found')
        expect(res.text).not.toContain('Something went wrong. The error has been logged. Please try again')
      })
  })

  it('should render content without stack in production mode', () => {
    return request(appWithAllRoutes({ production: true }))
      .get('/unknown')
      .expect(404)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Something went wrong. The error has been logged. Please try again')
        expect(res.text).not.toContain('NotFoundError: Not Found')
      })
  })
})

describe('Hidden records', () => {
  it.each([403, 404, 409, 422])(
    'should render the data-matching error without EM data when person lookup returns %s',
    async responseStatus => {
      const peopleService = new PeopleService(null)
      const searchPeople = jest.spyOn(peopleService, 'searchPeople').mockRejectedValue(
        Object.assign(new Error('Hidden EM record details'), {
          responseStatus,
          data: {
            code: 'LOW_MATCH_SCORE',
            userMessage: 'Hidden EM record details',
            metadata: { personName: 'Hidden EM person name' },
          },
        }),
      )
      const errorApp = appWithAllRoutes({ production: true, services: { peopleService } })

      const response = await request(errorApp)
        .get('/people/X31092?redirectTo=%2Fpeople%2FX31092%2Flocations')
        .expect(responseStatus)
        .expect('Content-Type', /html/)

      expect(searchPeople).toHaveBeenCalledWith('user1', 'X31092')
      expect(response.text).toContain('<h1>This case cannot currently be viewed in EMDI</h1>')
      expect(response.text).toContain(
        'The identifying information recorded in Delius does not closely enough match the identifying information held in the electronic monitoring data.',
      )
      expect(response.text).toContain(
        'To make sure we do not show electronic monitoring information for the wrong person, this case has been hidden from view.',
      )
      expect(response.text).toContain(
        'Please contact EMDI Live Services using the ‘Report a problem’ link and provide the CRN of the case you are trying to view and the Data Matching error code. They can investigate this for you.',
      )
      expect(response.text).toContain('Reference code: LOW_MATCH_SCORE')
      expect(response.text).not.toMatch(/person not found/i)
      expect(response.text).not.toContain('This person could not be found in EMDI')
      expect(response.text).not.toContain('Hidden EM record details')
      expect(response.text).not.toContain('Hidden EM person name')
      expect(response.headers.location).toBeUndefined()
    },
  )

  it('should render the data-matching error without an API userMessage', () => {
    const error = Object.assign(new Error('Hidden EM record details'), {
      responseStatus: 403,
      data: { code: 'LOW_MATCH_SCORE' },
    })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/people/X31092' } as Request, res, jest.fn())

    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.locals.message).toBe('This case cannot currently be viewed in EMDI')
    expect(res.status).toHaveBeenCalledWith(403)
    expect(res.render).toHaveBeenCalledWith('pages/error')
  })
})

describe('API errors with a userMessage', () => {
  const userMessage =
    'Person exists in EMDI but is associated with region Probation North West which is not trial region.'

  it.each([
    { status: 403, production: true, apiMessage: userMessage },
    { status: 404, production: true, apiMessage: userMessage },
    { status: 422, production: true, apiMessage: userMessage },
    { status: 404, production: false, apiMessage: userMessage },
    { status: 403, production: true, apiMessage: undefined },
  ])(
    'should render the generic fallback for an unknown code ($status, production=$production, userMessage=$apiMessage)',
    async ({ status, production, apiMessage }) => {
      const peopleService = new PeopleService(null)
      jest.spyOn(peopleService, 'searchPeople').mockRejectedValue(
        Object.assign(new Error('Unexpected API failure details'), {
          responseStatus: status,
          data: { code: 'UNRECOGNISED_CODE', userMessage: apiMessage },
        }),
      )
      const errorApp = appWithAllRoutes({ production, services: { peopleService } })

      const response = await request(errorApp).get('/people/X31092').expect(status).expect('Content-Type', /html/)

      expect(response.text).toContain('Something went wrong. The error has been logged. Please try again')
      expect(response.text).not.toContain(userMessage)
      expect(response.text).not.toContain('Unexpected API failure details')
      expect(response.text).not.toContain('UNRECOGNISED_CODE')
      expect(response.text).not.toMatch(/person not found/i)
      expect(response.headers.location).toBeUndefined()
    },
  )

  it.each([
    ['PERSON_NOT_FOUND', {}, 'This person could not be found in EMDI'],
    [
      'PERSON_NO_POSITION_DATA',
      { isMonitored: false },
      'No location data can currently be displayed by the tool for this case.',
    ],
    [
      'PERSON_NO_POSITION_DATA',
      { isMonitored: true },
      'No location data can currently be displayed by the tool for this case.',
    ],
    [
      'PERSON_OUTSIDE_ORDER_PERIOD',
      {},
      'This case is no longer available to view via this tool as the monitoring period is recorded as ended within Delius.',
    ],
    [
      'PERSON_NO_LOCATION_MONITORING',
      { enforceableConditions: 'Curfew, Exclusion' },
      'This case is available to view, however EMS does not have a location monitoring condition recorded as part of their GPS tag requirement.',
    ],
  ])('should use the localized content for %s', (code, metadata, title) => {
    const error = Object.assign(new Error('boom'), { status: 404, data: { code, metadata, userMessage } })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.locals.message).toBe(title)
    expect(res.locals.errorContent).toBeDefined()
    expect(res.status).toHaveBeenCalledWith(404)
    expect(res.render).toHaveBeenCalledWith('pages/error')
  })

  it.each([
    [
      'PERSON_NO_LOCATION_MONITORING',
      { enforceableConditions: 'Curfew, Exclusion' },
      [
        ['East Midlands', 'emps.electronicmonitoringqueries@justice.gov.uk'],
        ['East of England', 'EoEPS.EMSRegional@justice.gov.uk'],
        ['Greater Manchester', 'GMElectronicMonitoring@justice.gov.uk'],
        ['Kent Surrey Sussex (KSS)', 'KSS.ElectronicMonitoring@justice.gov.uk'],
        ['London', 'LondonPS.EMQueries@justice.gov.uk'],
        ['North-East', 'NEPS.EMenquiries@justice.gov.uk'],
        ['North-West', 'NWPS.EM@justice.gov.uk'],
        ['South Central', 'scps.electronicmon@justice.gov.uk'],
        ['South-West', 'sSWPS.ElectronicMonitoring@justice.gov.uk'],
        ['Wales', 'ElectronicMonitoringWales@justice.gov.uk'],
        ['West Midlands', 'WMPS.ElectronicMonitoring@justice.gov.uk'],
        ['Yorkshire &amp; the Humber (YATH)', 'yathps.ems@justice.gov.uk'],
      ],
    ],
  ])('should render regional contact email links for %s', async (code, metadata, contacts) => {
    const errorApp = express()
    nunjucksSetup(errorApp)
    errorApp.locals.feComponents = { jsIncludes: [], cssIncludes: [], header: '', footer: '' }
    errorApp.get('/', (req, res, next) => {
      next(Object.assign(new Error('Not Found'), { status: 404, data: { code, metadata, userMessage } }))
    })
    errorApp.use(createErrorHandler(true))

    const response = await request(errorApp).get('/').expect(404).expect('Content-Type', /html/)
    const links = Array.from(
      response.text.matchAll(/<li><a class="govuk-link" href="mailto:([^"]+)">(.+?) - ([^<]+)<\/a><\/li>/g),
      ([, href, name, email]) => [name, email, href],
    )

    expect(links).toEqual(contacts.map(([name, email]) => [name, email, email]))
  })

  it('should include metadata-specific content for position data errors', () => {
    const error = Object.assign(new Error('boom'), {
      status: 404,
      data: { code: 'PERSON_NO_POSITION_DATA', metadata: { isMonitored: true }, userMessage },
    })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.locals.errorContent.paragraphs).toContain(
      'If you require this information urgently, please escalate your request through EMS.',
    )
  })

  it('should separate the person-not-found intro, bullets, and closing paragraphs', () => {
    const error = Object.assign(new Error('boom'), {
      status: 404,
      data: { code: 'PERSON_NOT_FOUND', metadata: {}, userMessage },
    })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.locals.errorContent.introParagraphs).toEqual(['This could be because:'])
    expect(res.locals.errorContent.bullets).toHaveLength(2)
    expect(res.locals.errorContent.paragraphs).toHaveLength(2)
    expect(res.locals.errorContent.paragraphs[0]).toMatch(/^This can sometimes be corrected/)
  })

  it('should fall back to the API userMessage when required metadata is missing', () => {
    const error = Object.assign(new Error('boom'), {
      status: 404,
      data: { code: 'PERSON_NO_LOCATION_MONITORING', userMessage },
    })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.locals.message).toEqual(userMessage)
    expect(res.locals.errorContent).toBeUndefined()
  })

  it('should read the status from responseStatus as set by hmpps-rest-client', () => {
    const error = Object.assign(new Error('Not Found'), { responseStatus: 404, data: { userMessage } })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.locals.message).toEqual(userMessage)
    expect(res.status).toHaveBeenCalledWith(404)
  })

  it.each([undefined, 'UNRECOGNISED_CODE'])('should preserve restricted offender guidance with code %s', code => {
    const restrictedMessage =
      'Forbidden: This is a restricted offender record. Please contact Team: Nuneaton & Rugby Team 2, xxx'
    const handler = createErrorHandler(true)
    const error = Object.assign(new Error('boom'), { status: 403, data: { code, userMessage: restrictedMessage } })
    const res = { locals: {}, redirect: jest.fn(), status: jest.fn(), render: jest.fn() } as unknown as Response

    handler(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.locals.title).toEqual('You cannot access this page')
    expect(res.locals.message).toEqual(restrictedMessage)
    expect(res.locals.errorContent).toBeUndefined()
    expect(res.status).toHaveBeenCalledWith(403)
    expect(res.render).toHaveBeenCalledWith('pages/error')
  })

  it('should still sign out on a 403 without a userMessage', () => {
    const res = { locals: {}, redirect: jest.fn() } as unknown as Response
    handler403(res)
    expect(res.redirect).toHaveBeenCalledWith('/sign-out')
  })

  it('should still sign out on a 401 with an unknown error code', () => {
    const error = Object.assign(new Error('Unauthorised'), {
      status: 401,
      data: { code: 'UNRECOGNISED_CODE' },
    })
    const res = { locals: {}, redirect: jest.fn() } as unknown as Response

    createErrorHandler(true)(error as never, { originalUrl: '/x' } as Request, res, jest.fn())

    expect(res.redirect).toHaveBeenCalledWith('/sign-out')
  })
})

function handler403(res: Response) {
  createErrorHandler(true)(
    Object.assign(new Error('x'), { status: 403 }) as never,
    { originalUrl: '/x' } as Request,
    res,
    jest.fn(),
  )
}
