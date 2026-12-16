/* eslint-disable no-console */
import { logs, SeverityNumber } from '@opentelemetry/api'
import forwardConsoleToTelemetry from './forwardConsoleToTelemetry'

describe('forwardConsoleToTelemetry', () => {
  const emit = jest.fn()
  const originalWarn = console.warn
  const originalError = console.error
  const writtenWarn = jest.fn()
  const writtenError = jest.fn()

  beforeEach(() => {
    jest.spyOn(logs, 'getLogger').mockReturnValue({ emit } as unknown as ReturnType<typeof logs.getLogger>)
    console.warn = writtenWarn
    console.error = writtenError
    forwardConsoleToTelemetry()
  })

  afterEach(() => {
    console.warn = originalWarn
    console.error = originalError
    jest.restoreAllMocks()
    emit.mockReset()
    writtenWarn.mockReset()
    writtenError.mockReset()
  })

  it('forwards console.error as an error log record and still writes it to the console', () => {
    const error = new Error('token request failed')

    console.error('[os-auth] Failed to fetch OS token:', error)

    expect(writtenError).toHaveBeenCalledWith('[os-auth] Failed to fetch OS token:', error)
    expect(emit).toHaveBeenCalledWith({
      severityNumber: SeverityNumber.ERROR,
      severityText: 'ERROR',
      body: expect.stringContaining('[os-auth] Failed to fetch OS token: Error: token request failed'),
    })
  })

  it('forwards console.warn as a warning log record and still writes it to the console', () => {
    console.warn('Trail Service - URL: %s', 'https://example.com')

    expect(writtenWarn).toHaveBeenCalledWith('Trail Service - URL: %s', 'https://example.com')
    expect(emit).toHaveBeenCalledWith({
      severityNumber: SeverityNumber.WARN,
      severityText: 'WARN',
      body: 'Trail Service - URL: https://example.com',
    })
  })

  it('leaves console.log alone', () => {
    const originalLog = console.log
    console.log = jest.fn()

    console.log('not forwarded')

    expect(emit).not.toHaveBeenCalled()
    console.log = originalLog
  })
})
