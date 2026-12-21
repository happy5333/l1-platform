import { errors } from '../utils/app-error.js'
import { GROUP_AUDIT_ACTIONS, GROUP_STATUS } from '../models/group.js'

const TRANSACTION_OPTIONS = { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 }

function isGroupCodeConflict(error) {
  if (error.errno !== 1062 && error.code !== 'ER_DUP_ENTRY') return false
  const message = `${error.sqlMessage ?? ''} ${error.message ?? ''}`
  return message.includes('uk_tenant_groups_code')
}

export function createGroupService({
  groupRepository,
  groupAuditRepository,
  membershipRepository,
  withTransaction,
  logger = { warn() {} },
  operationHooks = {}
}) {
  const hooks = { afterDisablePrecheckBeforeGroupLock: async () => {}, ...operationHooks }

  function warnOnDisabledMemberships(groupIds, operation) {
    const targets = [...new Set(groupIds)]
    if (targets.length === 0) return
    logger.warn({ operation, anomaly: 'disabled_group_with_tenants', groupIds: targets },
      'read path found disabled groups with memberships')
  }

  return {
    async list(query) {
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await groupRepository.list({
        keyword: query.keyword,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      warnOnDisabledMemberships(result.items
        .filter((group) => group.status === GROUP_STATUS.DISABLED && group.tenantCount > 0)
        .map((group) => group.id), 'group.list')
      return { ...result, page: query.page, pageSize: query.pageSize }
    },

    async create(input, actorAdminId) {
      return withTransaction(async (connection) => {
        let groupId
        try {
          groupId = await groupRepository.insert(connection, input)
        } catch (error) {
          if (isGroupCodeConflict(error)) throw errors.groupCodeConflict()
          throw error
        }
        const group = await groupRepository.findById(groupId, connection)
        await groupAuditRepository.insert(connection, {
          groupId,
          actorAdminId,
          action: GROUP_AUDIT_ACTIONS.CREATE,
          beforeValue: null,
          afterValue: {
            code: group.code,
            name: group.name,
            status: group.status,
            remark: group.remark
          }
        })
        return { ...group, tenantCount: 0 }
      }, TRANSACTION_OPTIONS)
    },

    async getById(id) {
      const group = await groupRepository.findDetail(id)
      if (!group) throw errors.groupNotFound()
      if (group.status === GROUP_STATUS.DISABLED && group.tenantCount > 0) {
        warnOnDisabledMemberships([group.id], 'group.detail')
      }
      return group
    },

    async update(id, input, actorAdminId) {
      return withTransaction(async (connection) => {
        const current = await groupRepository.findByIdForUpdate(connection, id)
        if (!current) throw errors.groupNotFound()

        const beforeValue = {}
        const afterValue = {}
        if (current.name !== input.name) {
          beforeValue.name = current.name
          afterValue.name = input.name
        }
        if (current.remark !== input.remark) {
          beforeValue.remark = current.remark
          afterValue.remark = input.remark
        }

        let group = current
        if (Object.keys(afterValue).length > 0) {
          group = await groupRepository.updateFields(connection, id, {
            name: input.name,
            remark: input.remark
          })
          await groupAuditRepository.insert(connection, {
            groupId: id,
            actorAdminId,
            action: GROUP_AUDIT_ACTIONS.UPDATE,
            beforeValue,
            afterValue
          })
        }
        const tenantCount = await membershipRepository.countByGroupId(connection, id)
        return { ...group, tenantCount }
      }, TRANSACTION_OPTIONS)
    },

    async setStatus(id, targetStatus, actorAdminId) {
      if (targetStatus === GROUP_STATUS.DISABLED) {
        return withTransaction(async (connection) => {
          const precheck = await groupRepository.findById(id, connection)
          if (!precheck) throw errors.groupNotFound()
          await hooks.afterDisablePrecheckBeforeGroupLock()

          const current = await groupRepository.findByIdForUpdate(connection, id)
          if (!current) throw errors.groupNotFound()
          const tenantCount = await membershipRepository.countByGroupIdForUpdate(connection, id)

          if (tenantCount > 0) {
            if (current.status === GROUP_STATUS.DISABLED) {
              logger.warn({ groupId: id, tenantCount, anomaly: 'disabled_group_with_tenants' },
                'disabled group still holds memberships')
              throw errors.groupDataInconsistent()
            }
            throw errors.groupHasTenants()
          }
          if (current.status === GROUP_STATUS.DISABLED) {
            return { ...current, tenantCount }
          }

          const updated = await groupRepository.updateStatus(connection, id, GROUP_STATUS.DISABLED)
          await groupAuditRepository.insert(connection, {
            groupId: id,
            actorAdminId,
            action: GROUP_AUDIT_ACTIONS.DISABLE,
            beforeValue: { status: GROUP_STATUS.ENABLED },
            afterValue: { status: GROUP_STATUS.DISABLED }
          })
          return { ...updated, tenantCount }
        }, TRANSACTION_OPTIONS)
      }

      return withTransaction(async (connection) => {
        const current = await groupRepository.findByIdForUpdate(connection, id)
        if (!current) throw errors.groupNotFound()
        const tenantCount = await membershipRepository.countByGroupId(connection, id)

        if (current.status === GROUP_STATUS.ENABLED) {
          return { ...current, tenantCount }
        }
        if (tenantCount > 0) {
          logger.warn({ groupId: id, tenantCount, anomaly: 'disabled_group_with_tenants' },
            'disabled group still holds memberships')
          throw errors.groupDataInconsistent()
        }

        const updated = await groupRepository.updateStatus(connection, id, GROUP_STATUS.ENABLED)
        await groupAuditRepository.insert(connection, {
          groupId: id,
          actorAdminId,
          action: GROUP_AUDIT_ACTIONS.ENABLE,
          beforeValue: { status: GROUP_STATUS.DISABLED },
          afterValue: { status: GROUP_STATUS.ENABLED }
        })
        return { ...updated, tenantCount }
      }, TRANSACTION_OPTIONS)
    },

    async listTenants(id, query) {
      const group = await groupRepository.findById(id)
      if (!group) throw errors.groupNotFound()
      const offset = ((BigInt(query.page) - 1n) * BigInt(query.pageSize)).toString()
      const result = await membershipRepository.listTenantsByGroup({
        groupId: id,
        status: query.status,
        pageSize: query.pageSize,
        offset
      })
      if (group.status === GROUP_STATUS.DISABLED && result.total > 0) {
        warnOnDisabledMemberships([group.id], 'group.tenants.list')
      }
      return { ...result, page: query.page, pageSize: query.pageSize }
    }
  }
}
