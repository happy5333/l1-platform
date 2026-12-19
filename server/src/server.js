import { app } from './app.js'
import { env } from './config/env.js'
import { logger } from './utils/logger.js'

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'L1 platform server started')
})

function shutdown(signal) {
  logger.info({ signal }, 'shutdown started')
  server.close((err) => {
    if (err) {
      logger.error({ err }, 'shutdown failed')
      process.exitCode = 1
      return
    }
    logger.info('shutdown completed')
  })
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
