import { toIsoUtc, toSafeCount, toUint64String } from './tenant.js'

export const GROUP_CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export const MAX_GROUPS_PER_TENANT = 3

export const GROUP_STATUS = Object.freeze({ ENABLED: 'enabled', DISABLED: 'disabled' })

export const GROUP_AUDIT_ACTIONS = Object.freeze({
  CREATE: 'group_create',
  ENABLE: 'group_enable',
  DISABLE: 'group_disable',
  UPDATE: 'group_update'
})

export const MEMBERSHIP_AUDIT_ACTIONS = Object.freeze({
  ADD: 'group_membership_add',
  REMOVE: 'group_membership_remove'
})

export function compareGroupIds(left, right) {
  const leftId = BigInt(left)
  const rightId = BigInt(right)
  if (leftId < rightId) return -1
  return leftId > rightId ? 1 : 0
}

export function sortGroupIds(groupIds) {
  return [...groupIds].sort(compareGroupIds).map((id) => String(id))
}

export function unionGroupIds(...collections) {
  return sortGroupIds([...new Set(collections.flat().map((id) => String(id)))])
}

export function diffGroupIds(currentIds, targetIds) {
  const current = new Set(currentIds.map((id) => String(id)))
  const target = new Set(targetIds.map((id) => String(id)))
  return {
    toAdd: sortGroupIds([...target].filter((id) => !current.has(id))),
    toRemove: sortGroupIds([...current].filter((id) => !target.has(id)))
  }
}

export function mapGroup(row) {
  return {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status,
    remark: row.remark,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at)
  }
}

export function mapGroupListItem(row) {
  return {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status,
    tenantCount: toSafeCount(row.tenant_count),
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at)
  }
}
