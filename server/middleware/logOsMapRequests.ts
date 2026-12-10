import type { RequestHandler } from 'express'
import logger from '../../logger'

/**
 * Logs failed, slow, unanswered and aborted Ordnance Survey proxy requests so that
 * missing basemap tiles (the "blue map") can be diagnosed from the application logs.
 */
export default function logOsMapRequests(slowRequestThresholdMs = 5000): RequestHandler {
  return (req, res, next) => {
    const startedAt = Date.now()
    const url = req.originalUrl
    const elapsed = () => Date.now() - startedAt

    const pendingTimer = setTimeout(() => {
      logger.warn(`OS map request has had no response after ${elapsed()}ms: ${req.method} ${url}`)
    }, slowRequestThresholdMs)
    pendingTimer.unref()

    res.once('finish', () => {
      clearTimeout(pendingTimer)
      const durationMs = elapsed()
      if (res.statusCode >= 400) {
        logger.warn(`OS map request failed with status ${res.statusCode} in ${durationMs}ms: ${req.method} ${url}`)
      } else if (durationMs >= slowRequestThresholdMs) {
        logger.warn(`OS map request was slow (${durationMs}ms): ${req.method} ${url}`)
      }
    })

    res.once('close', () => {
      clearTimeout(pendingTimer)
      if (!res.writableFinished) {
        logger.warn(`OS map request closed before a response was sent after ${elapsed()}ms: ${req.method} ${url}`)
      }
    })

    next()
  }
}
