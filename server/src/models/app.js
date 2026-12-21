import { toIsoUtc, toUint64String } from './tenant.js'

export const APP_CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export const APP_STATUS = Object.freeze({ ENABLED: 'enabled', DISABLED: 'disabled' })

export const APP_STATUS_FILTER = Object.freeze({
  ALL: 'all',
  ENABLED: 'enabled',
  DISABLED: 'disabled'
})

export const APP_AUDIT_ACTIONS = Object.freeze({
  CREATE: 'app_create',
  ENABLE: 'app_enable',
  DISABLE: 'app_disable'
})

export function mapApp(row) {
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

export function mapAppListItem(row) {
  return {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status,
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at)
  }
}

export function mapAppSummary(row) {
  return {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status
  }
}
