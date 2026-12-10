import net, { type AddressInfo } from 'net'
import express from 'express'
import request from 'supertest'
import logger from '../../logger'
import logOsMapRequests from './logOsMapRequests'

jest.mock('../../logger')

const buildApp = (handler: express.RequestHandler, slowRequestThresholdMs = 5000) => {
  const app = express()
  app.use('/os-map', logOsMapRequests(slowRequestThresholdMs))
  app.get('/os-map/vector/tiles/:z/:x/:y.pbf', handler)
  return app
}

describe('logOsMapRequests', () => {
  beforeEach(() => {
    jest.resetAllMocks()
  })

  it('does not log successful fast requests', async () => {
    await request(
      buildApp((req, res) => {
        res.send('tile')
      }),
    )
      .get('/os-map/vector/tiles/7/1/2.pbf')
      .expect(200)

    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('logs failed requests with status and url', async () => {
    await request(
      buildApp((req, res) => {
        res.sendStatus(502)
      }),
    )
      .get('/os-map/vector/tiles/7/1/2.pbf')
      .expect(502)

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^OS map request failed with status 502 in \d+ms: GET \/os-map\/vector\/tiles\/7\/1\/2\.pbf$/,
      ),
    )
  })

  it('logs slow and still-pending requests', async () => {
    const app = buildApp((req, res) => {
      setTimeout(() => res.send('tile'), 40)
    }, 10)

    await request(app).get('/os-map/vector/tiles/7/1/2.pbf').expect(200)

    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/^OS map request has had no response after \d+ms/))
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/^OS map request was slow \(\d+ms\)/))
  })

  it('logs requests closed before a response is sent', async () => {
    let markHandlerReached = () => undefined as void
    const handlerReached = new Promise<void>(resolve => {
      markHandlerReached = resolve
    })
    const warned = new Promise<void>(resolve => {
      jest.mocked(logger.warn).mockImplementation(() => resolve())
    })
    // The handler never responds, simulating the proxy hanging, e.g. when fetching
    // the OS token rejects outside a try/catch
    const server = buildApp(() => markHandlerReached()).listen(0)

    try {
      await new Promise(resolve => {
        server.once('listening', resolve)
      })
      const { port } = server.address() as AddressInfo
      // Raw socket rather than an HTTP client, which other test suites may have patched (e.g. MSW)
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.write('GET /os-map/vector/tiles/7/1/2.pbf HTTP/1.1\r\nHost: localhost\r\n\r\n')
      })
      socket.on('error', () => undefined)

      // Only disconnect once the server has the request, so the test doesn't depend on timing
      await handlerReached
      socket.destroy()
      await warned

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringMatching(/^OS map request closed before a response was sent after \d+ms: GET \/os-map/),
      )
    } finally {
      server.closeAllConnections()
      await new Promise(resolve => {
        server.close(resolve)
      })
    }
  })
})
