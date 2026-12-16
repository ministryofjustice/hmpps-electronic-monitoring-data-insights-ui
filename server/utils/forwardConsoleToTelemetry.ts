/* eslint-disable no-console */
import { format } from 'util'
import { logs, SeverityNumber } from '@opentelemetry/api'

/**
 * hmpps-azure-telemetry only collects bunyan logs, so forward console warnings and errors as well,
 * e.g. the Ordnance Survey map proxy (emOrdnanceSurveyAuth) logs failures with console.error
 */
export default function forwardConsoleToTelemetry(): void {
  const logger = logs.getLogger('console')
  const levels = [
    ['warn', SeverityNumber.WARN],
    ['error', SeverityNumber.ERROR],
  ] as const

  levels.forEach(([method, severityNumber]) => {
    const original = console[method]
    console[method] = (...args: unknown[]) => {
      original(...args)
      logger.emit({ severityNumber, severityText: method.toUpperCase(), body: format(...args) })
    }
  })
}
