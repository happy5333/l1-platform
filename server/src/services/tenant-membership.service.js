import { errors } from '../utils/app-error.js'
import {
  GROUP_STATUS,
  MAX_GROUPS_PER_TENANT,
  MEMBERSHIP_AUDIT_ACTIONS,
  compareGroupIds,
  diffGroupIds,
  sortGroupIds,
  unionGroupIds
} from '../models/group.js'
import { withGroups } from '../models/tenant.js'

const TRANSACTION_OPTIONS = { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 }

function isDuplicateKey(error) {
  return error.errno === 1062 || error.code === 'ER_DUP_ENTRY'
}

export function createTenantMembershipService({
  tenantRepository,
  groupRepository,
  membershipRepository,
  membershipAuditRepository,
  withTransaction,
  logger = { warn() {} }
}) {
  return {
    async replaceGroups(tenantId, groupIds, actorAdminId) {
      const targetIds = sortGroupIds(groupIds ?? [])
      if (targetIds.length > MAX_GROUPS_PER_TENANT) {
        throw errors.badRequest()
      }

      return withTransaction(async (connection) => {
        const tenant = await tenantRepository.findByIdForUpdate(connection, tenantId)
        if (!tenant) throw errors.tenantNotFound()

        const preReadIds = await membershipRepository.listGroupIds(tenantId, connection)
        const lockedGroups = new Map()
        for (const groupId of unionGroupIds(preReadIds, targetIds)) {
          const group = await groupRepository.findByIdForUpdate(connection, groupId)
          if (group) lockedGroups.set(group.id, group)
        }

        const memberships = await membershipRepository.lockMemberships(connection, tenantId)
        const currentIds = []
        for (const membership of memberships) {
          let group = lockedGroups.get(membership.groupId)
          if (!group) {
            group = await groupRepository.findByIdForUpdate(connection, membership.groupId)
            if (!group) throw errors.groupDataInconsistent()
            lockedGroups.set(group.id, group)
          }
          currentIds.push(membership.groupId)
        }

        if (currentIds.some((groupId) => lockedGroups.get(groupId).status !== GROUP_STATUS.ENABLED)) {
          logger.warn({ tenantId, beforeGroupIds: sortGroupIds(currentIds), anomaly: 'membership_with_disabled_group' },
            'tenant membership references a disabled group')
          throw errors.groupDataInconsistent()
        }

        if (targetIds.some((groupId) => !lockedGroups.has(groupId))) {
          throw errors.groupNotFound()
        }
        if (targetIds.some((groupId) => lockedGroups.get(groupId).status !== GROUP_STATUS.ENABLED)) {
          throw errors.groupDisabled()
        }

        const beforeGroupIds = sortGroupIds(currentIds)
        if (targetIds.length > MAX_GROUPS_PER_TENANT) {
          throw errors.badRequest()
        }
        const afterGroupIds = targetIds
        const { toAdd, toRemove } = diffGroupIds(beforeGroupIds, afterGroupIds)
        if (toAdd.length === 0 && toRemove.length === 0) {
          return withGroups(tenant, await membershipRepository.listGroupsForTenant(tenantId, connection))
        }

        const operationAt = await membershipRepository.readUtcNow(connection)
        const changes = [
          ...toRemove.map((groupId) => ({ action: MEMBERSHIP_AUDIT_ACTIONS.REMOVE, groupId })),
          ...toAdd.map((groupId) => ({ action: MEMBERSHIP_AUDIT_ACTIONS.ADD, groupId }))
        ].sort((left, right) => compareGroupIds(left.groupId, right.groupId))

        for (const change of changes) {
          try {
            if (change.action === MEMBERSHIP_AUDIT_ACTIONS.ADD) {
              await membershipRepository.insert(connection, { tenantId, groupId: change.groupId })
            } else {
              await membershipRepository.remove(connection, { tenantId, groupId: change.groupId })
            }
          } catch (error) {
            if (isDuplicateKey(error)) {
              logger.warn({ tenantId, groupId: change.groupId, anomaly: 'membership_unique_conflict' },
                'unexpected membership unique conflict')
              throw errors.groupDataInconsistent()
            }
            throw error
          }
          await membershipAuditRepository.insert(connection, {
            tenantId,
            groupId: change.groupId,
            actorAdminId,
            action: change.action,
            beforeGroupId: change.action === MEMBERSHIP_AUDIT_ACTIONS.REMOVE ? change.groupId : null,
            afterGroupId: change.action === MEMBERSHIP_AUDIT_ACTIONS.ADD ? change.groupId : null,
            beforeGroupIds,
            afterGroupIds,
            createdAt: operationAt
          })
        }

        const updated = await tenantRepository.touchUpdatedAt(connection, tenantId)
        return withGroups(updated, await membershipRepository.listGroupsForTenant(tenantId, connection))
      }, TRANSACTION_OPTIONS)
    }
  }
}
