import { errors } from '../utils/app-error.js'

function isTenantCodeConflict(error) {
  return error.errno === 1062 || error.code === 'ER_DUP_ENTRY'
}

export function createTenantService({ tenantRepository, tenantAuditRepository, withTransaction }) {
  return {
    async list(query) {
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await tenantRepository.list({
        keyword: query.keyword,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      return { ...result, page: query.page, pageSize: query.pageSize }
    },

    async getById(id) {
      const tenant = await tenantRepository.findById(id)
      if (!tenant) throw errors.tenantNotFound()
      return tenant
    },

    async create(input, actorAdminId) {
      return withTransaction(async (connection) => {
        let tenantId
        try {
          tenantId = await tenantRepository.insert(connection, input)
        } catch (error) {
          if (isTenantCodeConflict(error)) throw errors.tenantCodeConflict()
          throw error
        }
        const tenant = await tenantRepository.findById(tenantId, connection)
        await tenantAuditRepository.insert(connection, {
          tenantId,
          actorAdminId,
          action: 'create',
          beforeStatus: null,
          afterStatus: 'enabled'
        })
        return tenant
      })
    },

    async setStatus(id, targetStatus, actorAdminId) {
      return withTransaction(async (connection) => {
        const current = await tenantRepository.findByIdForUpdate(connection, id)
        if (!current) throw errors.tenantNotFound()
        if (current.status === targetStatus) return current

        const updated = await tenantRepository.updateStatus(connection, id, targetStatus)
        await tenantAuditRepository.insert(connection, {
          tenantId: id,
          actorAdminId,
          action: targetStatus === 'enabled' ? 'enable' : 'disable',
          beforeStatus: current.status,
          afterStatus: targetStatus
        })
        return updated
      })
    }
  }
}
