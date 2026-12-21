import { createDatabase } from './config/database.js'
import { createAdminRepository } from './repositories/admin.repository.js'
import { createSessionRepository } from './repositories/session.repository.js'
import { createLoginThrottleRepository } from './repositories/login-throttle.repository.js'
import { createTenantRepository } from './repositories/tenant.repository.js'
import { createTenantAuditRepository } from './repositories/tenant-audit.repository.js'
import { createGroupRepository } from './repositories/group.repository.js'
import { createTenantGroupMembershipRepository } from './repositories/tenant-group-membership.repository.js'
import { createGroupAuditRepository } from './repositories/group-audit.repository.js'
import { createTenantGroupMembershipAuditRepository } from './repositories/tenant-group-membership-audit.repository.js'
import { createTenantCreationGroupSnapshotRepository } from './repositories/tenant-creation-group-snapshot.repository.js'
import { createAppRepository } from './repositories/app.repository.js'
import { createTenantAppGrantRepository } from './repositories/tenant-app-grant.repository.js'
import { createAppAuditRepository } from './repositories/app-audit.repository.js'
import { createTenantAppGrantAuditRepository } from './repositories/tenant-app-grant-audit.repository.js'
import { createAuthService } from './services/auth.service.js'
import { createTenantService } from './services/tenant.service.js'
import { createGroupService } from './services/group.service.js'
import { createTenantMembershipService } from './services/tenant-membership.service.js'
import { createAppService } from './services/app.service.js'
import { createAppGrantService } from './services/app-grant.service.js'
import { createLogger } from './utils/logger.js'

const NO_OP_OPERATION_HOOKS = Object.freeze({
  afterDisablePrecheckBeforeGroupLock: async () => {},
  afterAppStatusPrecheckBeforeAppLock: async () => {},
  afterGrantPrecheckBeforeLock: async () => {},
  afterTenantStatusPrecheckBeforeTenantLock: async () => {}
})

export async function createComposition(config, options = {}) {
  const logger = options.logger ?? createLogger(config.LOG_LEVEL)
  const database = options.database ?? createDatabase(config)
  const adminRepository = createAdminRepository(database.pool)
  const sessionRepository = createSessionRepository(database.pool)
  const loginThrottleRepository = createLoginThrottleRepository(database.pool)
  const tenantRepository = createTenantRepository(database.pool)
  const tenantAuditRepository = createTenantAuditRepository(database.pool)
  const groupRepository = createGroupRepository(database.pool)
  const membershipRepository = createTenantGroupMembershipRepository(database.pool)
  const groupAuditRepository = createGroupAuditRepository(database.pool)
  const membershipAuditRepository = createTenantGroupMembershipAuditRepository(database.pool)
  const snapshotRepository = createTenantCreationGroupSnapshotRepository(database.pool)
  const appRepository = createAppRepository(database.pool)
  const grantRepository = createTenantAppGrantRepository(database.pool)
  const appAuditRepository = createAppAuditRepository(database.pool)
  const grantAuditRepository = createTenantAppGrantAuditRepository(database.pool)
  const operationHooks = options.operationHooks ?? NO_OP_OPERATION_HOOKS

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
    groupRepository,
    membershipRepository,
    snapshotRepository,
    withTransaction: database.withTransaction,
    logger,
    operationHooks
  })
  const groupService = createGroupService({
    groupRepository,
    groupAuditRepository,
    membershipRepository,
    withTransaction: database.withTransaction,
    logger,
    operationHooks
  })
  const membershipService = createTenantMembershipService({
    tenantRepository,
    groupRepository,
    membershipRepository,
    membershipAuditRepository,
    withTransaction: database.withTransaction,
    logger
  })
  const appService = createAppService({
    appRepository,
    appAuditRepository,
    withTransaction: database.withTransaction,
    operationHooks
  })
  const appGrantService = createAppGrantService({
    tenantRepository,
    appRepository,
    grantRepository,
    grantAuditRepository,
    withTransaction: database.withTransaction,
    logger,
    operationHooks
  })

  return {
    database,
    logger,
    authService,
    tenantService,
    groupService,
    membershipService,
    appService,
    appGrantService
  }
}
