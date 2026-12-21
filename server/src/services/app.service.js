import { errors } from '../utils/app-error.js'
import { APP_AUDIT_ACTIONS, APP_STATUS } from '../models/app.js'

const TRANSACTION_OPTIONS = { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 }

function isAppCodeConflict(error) {
  if (error.errno !== 1062 && error.code !== 'ER_DUP_ENTRY') return false
  const message = `${error.sqlMessage ?? ''} ${error.message ?? ''}`
  return message.includes('uk_apps_code')
}

export function createAppService({
  appRepository,
  appAuditRepository,
  withTransaction,
  operationHooks = {}
}) {
  const hooks = { afterAppStatusPrecheckBeforeAppLock: async () => {}, ...operationHooks }

  return {
    async list(query) {
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await appRepository.list({
        keyword: query.keyword,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      return { items: result.items, total: result.total, page: query.page, pageSize: query.pageSize }
    },

    async getById(id) {
      const app = await appRepository.findById(id)
      if (!app) throw errors.appNotFound()
      return app
    },

    async create(input, actorAdminId) {
      return withTransaction(async (connection) => {
        let appId
        try {
          appId = await appRepository.insert(connection, input)
        } catch (error) {
          if (isAppCodeConflict(error)) throw errors.appCodeConflict()
          throw error
        }
        const app = await appRepository.findById(appId, connection)
        await appAuditRepository.insert(connection, {
          appId,
          actorAdminId,
          action: APP_AUDIT_ACTIONS.CREATE,
          beforeStatus: null,
          afterStatus: APP_STATUS.ENABLED
        })
        return app
      }, TRANSACTION_OPTIONS)
    },

    async setStatus(id, targetStatus, actorAdminId) {
      return withTransaction(async (connection) => {
        const precheck = await appRepository.findById(id, connection)
        if (!precheck) throw errors.appNotFound()
        await hooks.afterAppStatusPrecheckBeforeAppLock()

        const current = await appRepository.findByIdForUpdate(connection, id)
        if (!current) throw errors.appNotFound()
        if (current.status === targetStatus) return current

        const updated = await appRepository.updateStatus(connection, id, targetStatus)
        await appAuditRepository.insert(connection, {
          appId: id,
          actorAdminId,
          action: targetStatus === APP_STATUS.ENABLED ? APP_AUDIT_ACTIONS.ENABLE : APP_AUDIT_ACTIONS.DISABLE,
          beforeStatus: current.status,
          afterStatus: targetStatus
        })
        return updated
      }, TRANSACTION_OPTIONS)
    }
  }
}
