import express from 'express'
import nunjucksSetup from '../../utils/nunjucksSetup'
import casesLocationLocale from '../../controllers/cases/cases-location.locale.json'

interface RenderOverrides {
  enablePingCardsUpdate?: boolean
  hasErrors?: boolean
  isDataFreshnessError?: boolean
  dataFreshness?: { statuses: Array<{ code: string; description: string; latestPosition: string }> }
  locationAlert?: { text: string } | null
  dataFreshnessLatestDate?: string | null
  dataFreshnessLatestTime?: string | null
}

const renderPersonLocation = async (
  overrides: RenderOverrides = {},
  page: 'personLocation' | 'casesLocation' = 'personLocation',
): Promise<string> => {
  const {
    hasErrors = false,
    isDataFreshnessError = false,
    dataFreshness = { statuses: [] },
    locationAlert = null,
    dataFreshnessLatestDate = null,
    dataFreshnessLatestTime = null,
  } = overrides
  const app = express()
  nunjucksSetup(app)
  app.locals.feComponents = {
    jsIncludes: [],
    cssIncludes: [],
    header: '',
    footer: '',
  }

  return new Promise((resolve, reject) => {
    app.render(
      `pages/${page}`,
      {
        locale: casesLocationLocale,
        cspNonce: 'test-nonce',
        currentUrl: encodeURIComponent('/people/X31092/locations'),
        fullName: 'DEVWR0004718',
        popData: {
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
        mapControls: {
          baseLayer: 'street',
          tracks: true,
          confidence: true,
          numbers: true,
          heatmap: false,
          heatmapLevels: { veryHigh: true, high: true, medium: true, low: true },
        },
        dateFilterForm: {
          action: '/people/X31092/locations',
          showCrn: false,
          errors: hasErrors ? [{ field: 'start.hour', message: 'Enter a correct hour' }] : [],
          errorSummary: hasErrors ? [{ text: 'Enter a correct hour', href: '#start-hour' }] : [],
          values: {
            fromDate: { date: '', hour: '', minute: '' },
            toDate: { date: '', hour: '', minute: '' },
          },
        },
        isDataFreshnessError,
        dataFreshness,
        locationAlert,
        dataFreshnessLatestDate,
        dataFreshnessLatestTime,
        ...(overrides.enablePingCardsUpdate === undefined
          ? {}
          : { enablePingCardsUpdate: overrides.enablePingCardsUpdate }),
      },
      (error, html) => {
        if (error) {
          reject(error)
          return
        }

        resolve(html)
      },
    )
  })
}

describe('personLocation template', () => {
  it.each(['personLocation', 'casesLocation'] as const)(
    'renders one reusable fullscreen workspace in %s',
    async page => {
      const html = await renderPersonLocation({}, page)

      expect(html.match(/data-map-workspace/g)).toHaveLength(1)
      expect(html.match(/data-map-sidebar/g)).toHaveLength(1)
      expect(html.match(/data-map-search/g)).toHaveLength(1)
      expect(html.match(/id="dateFilterForm"/g)).toHaveLength(1)
      expect(html.match(/data-qa="em-map"/g)).toHaveLength(1)
      expect(html).toContain('map-workspace__main')
    },
  )

  it.each([
    { state: 'off', enabled: false },
    { state: 'on', enabled: true },
    { state: 'unset', enabled: undefined },
  ])('renders the correct ping card fields when the enablePingCardsUpdate flag is $state', async ({ enabled }) => {
    const html = await renderPersonLocation({ enablePingCardsUpdate: enabled })
    const body = html.match(/<template id="overlay-body-mdss-location">([\s\S]*?)<\/template>/)?.[1]

    expect(body).toBeDefined()
    if (!body) throw new Error('Expected the ping card body template')

    expect(body).not.toContain('{%')
    expect(body).toContain('{{ displayAccuracy }}')
    expect(body).toContain('{{ displayGpsDate }}')
    expect(body).toContain('{{ displaySpeed }}')
    expect(body).toContain('{{ displayGeolocationMechanism }}')

    if (enabled) {
      expect(body).toContain('{{ positionCardTagStatusLabel }}')
      expect(body).toContain('{{ displayTagStatus }}')
      expect(body).not.toContain('{{ positionCardLatLngLabel }}')
      expect(body).not.toContain('{{ displayLatitude }}')
      expect(body).not.toContain('{{ displayLongitude }}')
      expect(body).not.toContain('app-map__overlay-value--coords')
    } else {
      expect(body).toContain('{{ positionCardLatLngLabel }}')
      expect(body).toContain('{{ displayLatitude }} {{ displayLongitude }}')
      expect(body.match(/app-map__overlay-value--coords/g)).toHaveLength(1)
      expect(body).not.toContain('{{ positionCardTagStatusLabel }}')
      expect(body).not.toContain('{{ displayTagStatus }}')
    }
  })

  it('renders the map search page without a CRN input', async () => {
    const html = await renderPersonLocation()

    expect(html).toContain('GPS data')
    expect(html).toContain('Electronic monitoring - GPS data')
    expect(html).toContain('data-qa="em-map"')
    expect(html).toContain('action="/people/X31092/locations"')
    expect(html).not.toContain('name="crn"')
  })

  it('renders a separate restriction card template with schedule and address rows', async () => {
    const html = await renderPersonLocation({ enablePingCardsUpdate: true })
    const pingBody = html.match(/<template id="overlay-body-mdss-location">([\s\S]*?)<\/template>/)?.[1]
    const zoneBody = html.match(/<template id="overlay-body-mdss-restriction-zone">([\s\S]*?)<\/template>/)?.[1]
    const zoneTitle = html.match(/<template id="overlay-title-mdss-restriction-zone">([\s\S]*?)<\/template>/)?.[1]

    expect(pingBody).not.toContain('overlay-title-mdss-restriction-zone')
    expect(zoneTitle?.indexOf('data-zone-nav="previous"')).toBeLessThan(
      zoneTitle?.indexOf('{{ restrictionZoneCardTitle }}'),
    )
    expect(zoneTitle?.indexOf('{{ restrictionZoneCardTitle }}')).toBeLessThan(
      zoneTitle?.indexOf('data-zone-nav="next"'),
    )
    expect(html).toContain('data-exclusion-zone-title="Exclusion zone"')
    expect(html).toContain('data-inclusion-zone-title="Inclusion zone"')
    expect(html).toContain('.zone-details-popup__header {')
    expect(html).toContain('justify-content: space-between;')
    expect(html).toContain('transform: translateX(-50%);')
    expect(zoneBody).toContain('Date, time')
    expect(zoneBody).toContain('{{ restrictionZoneSchedule }}')
    expect(zoneBody).toContain('Address')
    expect(zoneBody).toContain('{{ restrictionZoneAddress }}')
  })

  it('renders person details as a labelled region rather than a second header', async () => {
    const html = await renderPersonLocation()

    expect(html).toContain('<div class="profile-info-header" role="region" aria-label="Person details">')
    expect(html).not.toContain('<header class="profile-info-header"')
  })

  it('front-loads the page title when the form has errors', async () => {
    const html = await renderPersonLocation({ hasErrors: true })

    expect(html).toContain('<title>Error: HMPPS Electronic Monitoring Data Insights Ui - Person Location</title>')
  })

  describe('data freshness banner', () => {
    it('shows the standard service error banner when the data freshness service is unavailable', async () => {
      const html = await renderPersonLocation({ isDataFreshnessError: true })

      expect(html).toContain('data-qa="data-freshness-error"')
      expect(html).toContain('Sorry, there is a problem with the service')
      expect(html).toContain('Some information on this page may be unavailable. Try again later.')
      expect(html).not.toContain('The data sync service is currently down')
    })

    it('shows the stale-data banner with formatted date and time when data is out of sync', async () => {
      const html = await renderPersonLocation({
        isDataFreshnessError: false,
        dataFreshness: {
          statuses: [
            { code: 'DATA_OUT_OF_SYNC', description: 'Data out of sync', latestPosition: '2026-08-28T14:54:25Z' },
          ],
        },
        dataFreshnessLatestDate: '28 August 2026',
        dataFreshnessLatestTime: '15:54',
      })

      expect(html).toContain('28 August 2026')
      expect(html).toContain('15:54')
      expect(html).toContain('There is currently a problem connecting to the trail data')
      expect(html).toContain('The tag is still recording')
    })

    it('prioritises the service error banner over the stale-data banner when both apply', async () => {
      const html = await renderPersonLocation({
        isDataFreshnessError: true,
        dataFreshness: {
          statuses: [
            { code: 'DATA_OUT_OF_SYNC', description: 'Data out of sync', latestPosition: '2026-08-28T14:54:25Z' },
          ],
        },
      })

      expect(html).toContain('Sorry, there is a problem with the service')
      expect(html).not.toContain('problem connecting to the trail data')
    })

    it('renders the dataRecency partial when there is no freshness error and no out-of-sync status', async () => {
      const html = await renderPersonLocation({
        isDataFreshnessError: false,
        dataFreshness: { statuses: [] },
      })
      expect(html).toContain('Service data is updated every 15 minutes.')
      expect(html).not.toContain('Sorry, there is a problem with the service')
      expect(html).not.toContain('problem connecting to the trail data')
    })
  })

  describe('location alert', () => {
    it('does not render the alert when locationAlert is null', async () => {
      const html = await renderPersonLocation({ locationAlert: null })

      expect(html).not.toContain('data-qa="location-data-error"')
    })

    it('renders the alert text when locationAlert has text', async () => {
      const html = await renderPersonLocation({ locationAlert: { text: 'No results found for this search' } })

      expect(html).toContain('data-qa="location-data-error"')
      expect(html).toContain('No results found for this search')
    })
  })
})
