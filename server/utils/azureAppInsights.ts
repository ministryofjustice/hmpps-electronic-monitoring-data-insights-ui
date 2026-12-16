import { initialiseTelemetry, flushTelemetry, telemetry } from '@ministryofjustice/hmpps-azure-telemetry'
import applicationInfo from '../applicationInfo'
import forwardConsoleToTelemetry from './forwardConsoleToTelemetry'

const { applicationName, version } = applicationInfo()
const connectionString = process.env.APPLICATIONINSIGHTS_CONNECTION_STRING

initialiseTelemetry({
  serviceName: applicationName,
  serviceVersion: version || 'unknown',
  connectionString,
  debug: process.env.DEBUG_TELEMETRY === 'true',
})
  .addFilter(
    telemetry.processors.filterSpanWherePath(['/health', '/ping', '/info', '/metrics', '/assets/*', '/favicon.ico']),
  )
  .addModifier(telemetry.processors.enrichSpanNameWithHttpRoute())
  .startRecording()

if (connectionString) {
  forwardConsoleToTelemetry()
}

const shutdown = async () => {
  await flushTelemetry()
  process.exit(0)
}

process.on('SIGTERM', () => shutdown())
process.on('SIGINT', () => shutdown())
