import { pathToFileURL } from 'node:url'
import { loadRuntimeEnv } from '../config/env.js'
import { createDatabase } from '../config/database.js'
import { createSessionRepository } from '../repositories/session.repository.js'
import { createLoginThrottleRepository } from '../repositories/login-throttle.repository.js'
import { createAuthCleanupService } from '../services/auth-cleanup.service.js'
import { createLogger } from '../utils/logger.js'

export async function runAuthCleanup({
  envLoader = loadRuntimeEnv,
  databaseFactory = createDatabase,
  loggerFactory = createLogger
} = {}) {
  const config = envLoader()
  const logger = loggerFactory(config.LOG_LEVEL)
  const database = databaseFactory(config)
  try {
    const service = createAuthCleanupService({
      sessionRepository: createSessionRepository(database.pool),
      loginThrottleRepository: createLoginThrottleRepository(database.pool),
      database
    })
    const result = await service.cleanup()
    logger.info(result, 'authentication cleanup finished')
    return result
  } catch (error) {
    const details = {
      errorName: typeof error?.name === 'string' ? error.name : 'Error'
    }
    if (typeof error?.code === 'string' || typeof error?.code === 'number') details.databaseCode = error.code
    if (Number.isInteger(error?.errno)) details.databaseErrno = error.errno
    if (typeof error?.sqlState === 'string') details.sqlState = error.sqlState
    logger.error(details, 'authentication cleanup failed')
    throw error
  } finally {
    await database.end()
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    await runAuthCleanup()
  } catch {
    process.stderr.write('认证数据清理失败：请检查服务日志\n')
    process.exitCode = 1
  }
}
