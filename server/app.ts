import express from 'express'
import pdsComponents from '@ministryofjustice/hmpps-probation-frontend-components'
import createError from 'http-errors'
import { telemetryMiddleware } from '@ministryofjustice/hmpps-azure-telemetry'
import { emOrdnanceSurveyAuth } from '@ministryofjustice/hmpps-electronic-monitoring-components/map/ordnance-survey-auth'

import nunjucksSetup from './utils/nunjucksSetup'
import errorHandler from './errorHandler'
import authorisationMiddleware from './middleware/authorisationMiddleware'

import setUpAuthentication from './middleware/setUpAuthentication'
import setUpCsrf from './middleware/setUpCsrf'
import setUpCurrentUser from './middleware/setUpCurrentUser'
import setUpHealthChecks from './middleware/setUpHealthChecks'
import setUpStaticResources from './middleware/setUpStaticResources'
import setUpWebRequestParsing from './middleware/setupRequestParsing'
import setUpWebSecurity from './middleware/setUpWebSecurity'
import setUpWebSession from './middleware/setUpWebSession'
import evaluateFeatureFlags from './middleware/evaluateFeatureFlags'
import setTechnicalUpdatesBannerVisibility from './middleware/setTechnicalUpdatesBannerVisibility'
import logOsMapRequests from './middleware/logOsMapRequests'

import routes from './routes'
import satelliteMapRoutes from './routes/satelliteMap'
import type { Services } from './services'
import logger from '../logger'
import config from './config'
import baseController from './baseController'

export default function createApp(services: Services): express.Application {
  const app = express()

  app.set('json spaces', 2)
  app.set('trust proxy', 1)
  app.set('port', process.env.PORT || 3000)

  app.use('/os-map', logOsMapRequests())
  app.use(
    emOrdnanceSurveyAuth({
      apiKey: process.env.OS_MAPS_API_KEY!, // from Ordance Survey
      apiSecret: process.env.OS_MAPS_API_SECRET!, // from Ordnance Survey
      // Optional: Redis cache + expiry override
      // redisClient, // connected redis client
      // cacheExpiry: 3600, // seconds; default is 7 days in production, 0 in dev
    }),
  )
  app.use(setUpHealthChecks(services.applicationInfo as Parameters<typeof setUpHealthChecks>[0]))
  app.use(setUpWebSecurity())
  app.use(setUpWebSession())
  app.use(setUpWebRequestParsing())
  app.use(setUpStaticResources())
  app.use(baseController())
  nunjucksSetup(app)
  app.use(setUpAuthentication())
  app.use(authorisationMiddleware(['ROLE_MANAGE_SUPERVISIONS']))
  app.use(setUpCsrf())
  app.use(setUpCurrentUser())
  app.use(telemetryMiddleware.addUserMetadataToTelemetry())

  // Map clients request many tiles for a single page view. Keep these authenticated
  // requests ahead of page-only middleware that calls Flipt and the component API.
  app.use(satelliteMapRoutes(services.satelliteMapService))

  app.use(setTechnicalUpdatesBannerVisibility())
  app.use(evaluateFeatureFlags(services.flagService))

  app.use(
    '*',
    pdsComponents.getPageComponents({
      pdsUrl: config.apis.probationApi.url,
      logger,
    }),
  )

  app.use(routes(services))

  app.use((req, res, next) => next(createError(404, 'Not found')))
  app.use(errorHandler(process.env.NODE_ENV === 'production'))

  return app
}
