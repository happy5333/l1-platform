import { APP_STATUS, mapAppSummary } from './app.js'
import { mapTenantSummary, toIsoUtc, toUint64String } from './tenant.js'

export const GRANT_STATUS = Object.freeze({ ENABLED: 'enabled', DISABLED: 'disabled' })

export const GRANT_AUDIT_ACTIONS = Object.freeze({
  CREATE: 'grant_create',
  RESTORE: 'grant_restore',
  DISABLE: 'grant_disable'
})

export const GRANT_OUTCOMES = Object.freeze({
  CREATED: 'created',
  RESTORED: 'restored',
  UNCHANGED: 'unchanged'
})

export const GRANT_COLUMNS = 'id, tenant_id, app_id, status, created_at, updated_at'

export const GRANT_JOIN_COLUMNS = [
  'g.id', 'g.status', 'g.created_at', 'g.updated_at',
  'a.id AS app_id', 'a.code AS app_code', 'a.name AS app_name', 'a.status AS app_status',
  't.id AS tenant_id', 't.code AS tenant_code', 't.name AS tenant_name', 't.status AS tenant_status'
].join(', ')

export const GRANT_CURRENT_EFFECTIVE_SQL =
  "CASE WHEN t.status = 'enabled' AND a.status = 'enabled' AND g.status = 'enabled' THEN 1 ELSE 0 END"

// 语义唯一说明处：SQL 派生列 GRANT_CURRENT_EFFECTIVE_SQL 与本函数必须完全等价。
export function isGrantCurrentlyEffective({ tenantStatus, appStatus, grantStatus }) {
  return tenantStatus === APP_STATUS.ENABLED
    && appStatus === APP_STATUS.ENABLED
    && grantStatus === GRANT_STATUS.ENABLED
}

export function mapGrant(row) {
  return {
    id: toUint64String(row.id),
    status: row.status,
    currentEffective: isGrantCurrentlyEffective({
      tenantStatus: row.tenant_status,
      appStatus: row.app_status,
      grantStatus: row.status
    }),
    createdAt: toIsoUtc(row.created_at),
    updatedAt: toIsoUtc(row.updated_at),
    tenant: mapTenantSummary({
      id: row.tenant_id,
      code: row.tenant_code,
      name: row.tenant_name,
      status: row.tenant_status
    }),
    app: mapAppSummary({
      id: row.app_id,
      code: row.app_code,
      name: row.app_name,
      status: row.app_status
    })
  }
}

export function mapGrantListItem(row) {
  return {
    ...mapGrant(row),
    currentEffective: Boolean(Number(row.current_effective))
  }
}
