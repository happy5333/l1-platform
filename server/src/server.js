import { loadRuntimeEnv } from './config/env.js'
import { createDatabase } from './config/database.js'
import { createComposition } from './composition.js'
import { createApp } from './app.js'
import { createLogger } from './utils/logger.js'

const config = loadRuntimeEnv()
const logger = createLogger(config.LOG_LEVEL)
const database = createDatabase(config)
let server

try {
  await database.ping()
  const composition = await createComposition(config, { database, logger })
  const app = createApp({ config, ...composition })
  server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'L1 platform server started')
  })
} catch (error) {
  logger.error({ errorName: error.name, databaseCode: error.code }, 'server startup failed')
  await database.end()
  process.exitCode = 1
}

let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown || !server) return
  shuttingDown = true
  logger.info({ signal }, 'shutdown started')
  try {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
    await database.end()
    logger.info('shutdown completed')
  } catch (error) {
    logger.error({ errorName: error.name }, 'shutdown failed')
    process.exitCode = 1
  }
}

process.on('SIGTERM', () => { void shutdown('SIGTERM') })
process.on('SIGINT', () => { void shutdown('SIGINT') })
