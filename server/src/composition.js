import { createDatabase } from './config/database.js'
import { createAdminRepository } from './repositories/admin.repository.js'
import { createSessionRepository } from './repositories/session.repository.js'
import { createLoginThrottleRepository } from './repositories/login-throttle.repository.js'
import { createTenantRepository } from './repositories/tenant.repository.js'
import { createTenantAuditRepository } from './repositories/tenant-audit.repository.js'
import { createAuthService } from './services/auth.service.js'
import { createTenantService } from './services/tenant.service.js'
import { createLogger } from './utils/logger.js'

export async function createComposition(config, options = {}) {
  const logger = options.logger ?? createLogger(config.LOG_LEVEL)
  const database = options.database ?? createDatabase(config)
  const adminRepository = createAdminRepository(database.pool)
  const sessionRepository = createSessionRepository(database.pool)
  const loginThrottleRepository = createLoginThrottleRepository(database.pool)
  const tenantRepository = createTenantRepository(database.pool)
  const tenantAuditRepository = createTenantAuditRepository(database.pool)

  const authService = await createAuthService({
    adminRepository,
    sessionRepository,
    loginThrottleRepository,
    withTransaction: database.withTransaction,
    sessionSecret: config.SESSION_SECRET,
    logger
  })
  const tenantService = createTenantService({
    tenantRepository,
    tenantAuditRepository,
    withTransaction: database.withTransaction
  })

  return { database, logger, authService, tenantService }
}
