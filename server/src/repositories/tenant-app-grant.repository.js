import {
  GRANT_COLUMNS,
  GRANT_CURRENT_EFFECTIVE_SQL,
  GRANT_JOIN_COLUMNS,
  mapGrantListItem
} from '../models/app-grant.js'
import { toSafeCount, toUint64String } from '../models/tenant.js'

function listSql(parentColumn) {
  return `SELECT ${GRANT_JOIN_COLUMNS}, ${GRANT_CURRENT_EFFECTIVE_SQL} AS current_effective
          FROM tenant_app_grants g
          INNER JOIN apps a ON a.id = g.app_id
          INNER JOIN tenants t ON t.id = g.tenant_id
          WHERE g.${parentColumn} = ?`
}

export function createTenantAppGrantRepository(pool) {
  async function findOne(executor, tenantId, appId, forUpdate) {
    const [rows] = await executor.execute(
      `SELECT ${GRANT_COLUMNS} FROM tenant_app_grants
       WHERE tenant_id = ? AND app_id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
      [tenantId, appId]
    )
    if (!rows[0]) return null
    const row = rows[0]
    return {
      id: toUint64String(row.id),
      tenantId: toUint64String(row.tenant_id),
      appId: toUint64String(row.app_id),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  async function list({ parentColumn, parentId, status, pageSize, offset }) {
    const params = [parentId]
    const statusClause = status === 'all' ? '' : ' AND g.status = ?'
    if (status !== 'all') params.push(status)
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM tenant_app_grants g WHERE g.${parentColumn} = ?${statusClause}`,
      params
    )
    const total = toSafeCount(countRows[0].total)
    if (BigInt(offset) >= BigInt(total)) {
      return { items: [], total }
    }
    const [rows] = await pool.execute(
      `${listSql(parentColumn)}${statusClause}
       ORDER BY g.created_at DESC, g.id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    )
    return { items: rows.map(mapGrantListItem), total }
  }

  return {
    findByTenantAndApp(tenantId, appId, executor = pool) {
      return findOne(executor, tenantId, appId, false)
    },

    findByTenantAndAppForUpdate(connection, tenantId, appId) {
      return findOne(connection, tenantId, appId, true)
    },

    async insert(connection, { tenantId, appId }) {
      const [result] = await connection.execute(
        "INSERT INTO tenant_app_grants (tenant_id, app_id, status) VALUES (?, ?, 'enabled')",
        [tenantId, appId]
      )
      return String(result.insertId)
    },

    async updateStatus(connection, tenantId, appId, status) {
      await connection.execute(
        `UPDATE tenant_app_grants SET status = ?, updated_at = UTC_TIMESTAMP(6)
         WHERE tenant_id = ? AND app_id = ?`,
        [status, tenantId, appId]
      )
      return findOne(connection, tenantId, appId, false)
    },

    listByTenant({ tenantId, status, pageSize, offset }) {
      return list({ parentColumn: 'tenant_id', parentId: tenantId, status, pageSize, offset })
    },

    listByApp({ appId, status, pageSize, offset }) {
      return list({ parentColumn: 'app_id', parentId: appId, status, pageSize, offset })
    }
  }
}
