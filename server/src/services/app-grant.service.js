import { errors } from '../utils/app-error.js'
import { APP_STATUS } from '../models/app.js'
import {
  GRANT_AUDIT_ACTIONS,
  GRANT_OUTCOMES,
  GRANT_STATUS,
  mapGrant
} from '../models/app-grant.js'

const TRANSACTION_OPTIONS = { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 }
const MAX_INSERT_ATTEMPTS = 2

function isGrantUniqueConflict(error) {
  if (error.errno !== 1062 && error.code !== 'ER_DUP_ENTRY') return false
  const message = `${error.sqlMessage ?? ''} ${error.message ?? ''}`
  return message.includes('uk_tenant_app_grants_tenant_app')
}

function grantView(grant, tenant, app) {
  return mapGrant({
    id: grant.id,
    status: grant.status,
    created_at: grant.createdAt,
    updated_at: grant.updatedAt,
    tenant_id: tenant.id,
    tenant_code: tenant.code,
    tenant_name: tenant.name,
    tenant_status: tenant.status,
    app_id: app.id,
    app_code: app.code,
    app_name: app.name,
    app_status: app.status
  })
}

export function createAppGrantService({
  tenantRepository,
  appRepository,
  grantRepository,
  grantAuditRepository,
  withTransaction,
  logger = { warn() {} },
  operationHooks = {}
}) {
  const hooks = { afterGrantPrecheckBeforeLock: async () => {}, ...operationHooks }

  function ensureMainDataWritable(tenant, app) {
    if (tenant.status !== APP_STATUS.ENABLED) throw errors.tenantDisabled()
    if (app.status !== APP_STATUS.ENABLED) throw errors.appDisabled()
  }

  async function decideLocked(connection, { tenant, app, actorAdminId }, { allowInsert = true } = {}) {
    const locked = await grantRepository.findByTenantAndAppForUpdate(connection, tenant.id, app.id)
    if (!locked) {
      if (!allowInsert) return null
      ensureMainDataWritable(tenant, app)
      await grantRepository.insert(connection, { tenantId: tenant.id, appId: app.id })
      const created = await grantRepository.findByTenantAndApp(tenant.id, app.id, connection)
      await grantAuditRepository.insert(connection, {
        tenantId: tenant.id,
        appId: app.id,
        actorAdminId,
        action: GRANT_AUDIT_ACTIONS.CREATE,
        beforeStatus: null,
        afterStatus: GRANT_STATUS.ENABLED
      })
      return { grant: created, outcome: GRANT_OUTCOMES.CREATED }
    }
    if (locked.status === GRANT_STATUS.ENABLED) {
      return { grant: locked, outcome: GRANT_OUTCOMES.UNCHANGED }
    }
    ensureMainDataWritable(tenant, app)
    const restored = await grantRepository.updateStatus(connection, tenant.id, app.id, GRANT_STATUS.ENABLED)
    await grantAuditRepository.insert(connection, {
      tenantId: tenant.id,
      appId: app.id,
      actorAdminId,
      action: GRANT_AUDIT_ACTIONS.RESTORE,
      beforeStatus: GRANT_STATUS.DISABLED,
      afterStatus: GRANT_STATUS.ENABLED
    })
    return { grant: restored, outcome: GRANT_OUTCOMES.RESTORED }
  }

  async function loadLockedObjects(connection, tenantId, appId) {
    const tenant = await tenantRepository.findByIdForUpdate(connection, tenantId)
    if (!tenant) throw errors.tenantNotFound()
    const app = await appRepository.findByIdForUpdate(connection, appId)
    if (!app) throw errors.appNotFound()
    return { tenant, app }
  }

  return {
    async ensureGrantEffective(tenantId, appId, actorAdminId) {
      return withTransaction(async (connection) => {
        const tenantPrecheck = await tenantRepository.findById(tenantId, connection)
        if (!tenantPrecheck) throw errors.tenantNotFound()
        const appPrecheck = await appRepository.findById(appId, connection)
        if (!appPrecheck) throw errors.appNotFound()
        const grantPrecheck = await grantRepository.findByTenantAndApp(tenantId, appId, connection)
        if (grantPrecheck?.status !== GRANT_STATUS.ENABLED) {
          ensureMainDataWritable(tenantPrecheck, appPrecheck)
        }
        await hooks.afterGrantPrecheckBeforeLock()

        const { tenant, app } = await loadLockedObjects(connection, tenantId, appId)
        let attempts = 0
        for (;;) {
          try {
            const decision = await decideLocked(connection, { tenant, app, actorAdminId })
            return { ...grantView(decision.grant, tenant, app), outcome: decision.outcome }
          } catch (error) {
            if (!isGrantUniqueConflict(error)) throw error
            attempts += 1
            if (attempts >= MAX_INSERT_ATTEMPTS) {
              const finalDecision = await decideLocked(connection, { tenant, app, actorAdminId }, { allowInsert: false })
              if (finalDecision) {
                return { ...grantView(finalDecision.grant, tenant, app), outcome: finalDecision.outcome }
              }
              logger.warn({ tenantId, appId, anomaly: 'grant_unique_conflict_unresolved' },
                'grant unique conflict could not be resolved within the retry bound')
              throw error
            }
          }
        }
      }, TRANSACTION_OPTIONS)
    },

    async disableGrant(tenantId, appId, actorAdminId) {
      return withTransaction(async (connection) => {
        const tenantPrecheck = await tenantRepository.findById(tenantId, connection)
        if (!tenantPrecheck) throw errors.tenantNotFound()
        const appPrecheck = await appRepository.findById(appId, connection)
        if (!appPrecheck) throw errors.appNotFound()
        const grantPrecheck = await grantRepository.findByTenantAndApp(tenantId, appId, connection)
        if (!grantPrecheck) throw errors.grantNotFound()
        await hooks.afterGrantPrecheckBeforeLock()

        const { tenant, app } = await loadLockedObjects(connection, tenantId, appId)
        const locked = await grantRepository.findByTenantAndAppForUpdate(connection, tenantId, appId)
        if (!locked) throw errors.grantNotFound()
        if (locked.status === GRANT_STATUS.DISABLED) {
          return grantView(locked, tenant, app)
        }

        const disabled = await grantRepository.updateStatus(connection, tenantId, appId, GRANT_STATUS.DISABLED)
        await grantAuditRepository.insert(connection, {
          tenantId,
          appId,
          actorAdminId,
          action: GRANT_AUDIT_ACTIONS.DISABLE,
          beforeStatus: GRANT_STATUS.ENABLED,
          afterStatus: GRANT_STATUS.DISABLED
        })
        return grantView(disabled, tenant, app)
      }, TRANSACTION_OPTIONS)
    },

    async listByTenant(tenantId, query) {
      const tenant = await tenantRepository.findById(tenantId)
      if (!tenant) throw errors.tenantNotFound()
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await grantRepository.listByTenant({
        tenantId,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      return { items: result.items, total: result.total, page: query.page, pageSize: query.pageSize }
    },

    async listByApp(appId, query) {
      const app = await appRepository.findById(appId)
      if (!app) throw errors.appNotFound()
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await grantRepository.listByApp({
        appId,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      return { items: result.items, total: result.total, page: query.page, pageSize: query.pageSize }
    }
  }
}
