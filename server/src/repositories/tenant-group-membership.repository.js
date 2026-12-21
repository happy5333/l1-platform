import { mapTenantSummary, toSafeCount, toUint64String } from '../models/tenant.js'

export function createTenantGroupMembershipRepository(pool) {
  function tenantFilter({ groupId, status }) {
    const params = [groupId]
    const statusClause = status === 'all' ? '' : ' AND t.status = ?'
    if (status !== 'all') params.push(status)
    return { statusClause, params }
  }

  return {
    async listGroupIds(tenantId, executor = pool) {
      const [rows] = await executor.execute(
        'SELECT group_id FROM tenant_group_memberships WHERE tenant_id = ? ORDER BY group_id ASC',
        [tenantId]
      )
      return rows.map((row) => toUint64String(row.group_id))
    },

    async lockMemberships(connection, tenantId) {
      const [rows] = await connection.execute(
        `SELECT id, group_id FROM tenant_group_memberships
         WHERE tenant_id = ? ORDER BY group_id ASC FOR UPDATE`,
        [tenantId]
      )
      return rows.map((row) => ({ id: toUint64String(row.id), groupId: toUint64String(row.group_id) }))
    },

    async countByGroupId(executor, groupId) {
      const [rows] = await executor.execute(
        'SELECT COUNT(*) AS tenant_count FROM tenant_group_memberships WHERE group_id = ?',
        [groupId]
      )
      return toSafeCount(rows[0].tenant_count)
    },

    async countByGroupIdForUpdate(connection, groupId) {
      const [rows] = await connection.execute(
        'SELECT COUNT(*) AS tenant_count FROM tenant_group_memberships WHERE group_id = ? FOR UPDATE',
        [groupId]
      )
      return toSafeCount(rows[0].tenant_count)
    },

    async insert(connection, { tenantId, groupId }) {
      await connection.execute(
        'INSERT INTO tenant_group_memberships (tenant_id, group_id) VALUES (?, ?)',
        [tenantId, groupId]
      )
    },

    async remove(connection, { tenantId, groupId }) {
      await connection.execute(
        'DELETE FROM tenant_group_memberships WHERE tenant_id = ? AND group_id = ?',
        [tenantId, groupId]
      )
    },

    async listGroupsForTenant(tenantId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT g.id, g.code, g.name, g.status
         FROM tenant_group_memberships m
         INNER JOIN tenant_groups g ON g.id = m.group_id
         WHERE m.tenant_id = ? ORDER BY m.group_id ASC`,
        [tenantId]
      )
      return rows.map(mapTenantSummary)
    },

    async listTenantsByGroup({ groupId, status, pageSize, offset }) {
      const { statusClause, params } = tenantFilter({ groupId, status })
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM tenant_group_memberships m
         INNER JOIN tenants t ON t.id = m.tenant_id
         WHERE m.group_id = ?${statusClause}`,
        params
      )
      const total = toSafeCount(countRows[0].total)
      if (BigInt(offset) >= BigInt(total)) {
        return { items: [], total }
      }
      const [rows] = await pool.execute(
        `SELECT t.id, t.code, t.name, t.status
         FROM tenant_group_memberships m
         INNER JOIN tenants t ON t.id = m.tenant_id
         WHERE m.group_id = ?${statusClause}
         ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      )
      return { items: rows.map(mapTenantSummary), total }
    },

    async readUtcNow(connection) {
      const [rows] = await connection.execute('SELECT UTC_TIMESTAMP(6) AS now')
      return rows[0].now
    }
  }
}
