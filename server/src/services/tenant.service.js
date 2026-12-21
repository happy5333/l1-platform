import { errors } from '../utils/app-error.js'
import { GROUP_STATUS, MAX_GROUPS_PER_TENANT, sortGroupIds } from '../models/group.js'
import { withGroups } from '../models/tenant.js'

const TRANSACTION_OPTIONS = { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 }

function isTenantCodeConflict(error) {
  return error.errno === 1062 || error.code === 'ER_DUP_ENTRY'
}

export function createTenantService({
  tenantRepository,
  tenantAuditRepository,
  groupRepository,
  membershipRepository,
  snapshotRepository,
  withTransaction,
  logger = { warn() {} },
  operationHooks = {}
}) {
  const hooks = { afterTenantStatusPrecheckBeforeTenantLock: async () => {}, ...operationHooks }

  function warnOnExcessGroups(tenantId, groupCount) {
    if (groupCount <= MAX_GROUPS_PER_TENANT) return
    logger.warn({ tenantId, groupCount, anomaly: 'group_limit_exceeded' },
      'tenant exceeds the maximum group membership count')
  }

  function warnOnDisabledMemberships({ operation, tenantId, tenantIds = [], groupIds = [] }) {
    const targetTenantIds = tenantId ? [tenantId] : [...new Set(tenantIds)]
    if (targetTenantIds.length === 0) return
    logger.warn({
      operation,
      anomaly: 'membership_with_disabled_group',
      tenantIds: targetTenantIds,
      groupIds: [...new Set(groupIds)]
    }, 'read path found memberships with disabled groups')
  }

  return {
    async list(query) {
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await tenantRepository.list({
        keyword: query.keyword,
        status: query.status,
        group: query.group,
        pageSize: query.pageSize,
        offset
      })
      const excess = result.items.filter((item) => item.groupCount > MAX_GROUPS_PER_TENANT)
      if (excess.length > 0) {
        logger.warn({ tenantIds: excess.map((item) => item.id), anomaly: 'group_limit_exceeded' },
          'tenant list contains tenants exceeding the maximum group membership count')
      }
      warnOnDisabledMemberships({
        operation: 'tenant.list',
        tenantIds: result.disabledGroupTenantIds || []
      })
      return { items: result.items, total: result.total, page: query.page, pageSize: query.pageSize }
    },

    async getById(id) {
      const tenant = await tenantRepository.findById(id)
      if (!tenant) throw errors.tenantNotFound()
      const groups = await membershipRepository.listGroupsForTenant(id)
      warnOnExcessGroups(id, groups.length)
      warnOnDisabledMemberships({
        operation: 'tenant.detail',
        tenantId: id,
        groupIds: groups.filter((group) => group.status === GROUP_STATUS.DISABLED).map((group) => group.id)
      })
      return withGroups(tenant, groups)
    },

    async create(input, actorAdminId) {
      const initialGroupIds = sortGroupIds(input.groupIds ?? [])
      return withTransaction(async (connection) => {
        let tenantId
        try {
          tenantId = await tenantRepository.insert(connection, input)
        } catch (error) {
          if (isTenantCodeConflict(error)) throw errors.tenantCodeConflict()
          throw error
        }
        const tenant = await tenantRepository.findByIdForUpdate(connection, tenantId)
        const groups = []
        for (const groupId of initialGroupIds) {
          const group = await groupRepository.findByIdForUpdate(connection, groupId)
          if (!group) throw errors.groupNotFound()
          if (group.status !== GROUP_STATUS.ENABLED) throw errors.groupDisabled()
          groups.push(group)
        }
        for (const group of groups) {
          await membershipRepository.insert(connection, { tenantId, groupId: group.id })
        }
        const auditId = await tenantAuditRepository.insert(connection, {
          tenantId,
          actorAdminId,
          action: 'create',
          beforeStatus: null,
          afterStatus: 'enabled'
        })
        await snapshotRepository.insert(connection, {
          tenantAuditLogId: auditId,
          initialGroupIds
        })
        return withGroups(tenant, groups)
      }, TRANSACTION_OPTIONS)
    },

    async setStatus(id, targetStatus, actorAdminId) {
      return withTransaction(async (connection) => {
        await hooks.afterTenantStatusPrecheckBeforeTenantLock()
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
      }, TRANSACTION_OPTIONS)
    }
  }
}
