import { toIsoUtc, toUint64String } from '../models/tenant.js'

export function createTenantGroupMembershipAuditRepository(pool) {
  return {
    async insert(connection, {
      tenantId,
      groupId,
      actorAdminId,
      action,
      beforeGroupId,
      afterGroupId,
      beforeGroupIds,
      afterGroupIds,
      createdAt
    }) {
      const [result] = await connection.execute(
        `INSERT INTO tenant_group_membership_audit_logs
          (tenant_id, group_id, actor_admin_id, action, before_group_id, after_group_id,
           before_group_ids, after_group_ids, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          groupId,
          actorAdminId,
          action,
          beforeGroupId,
          afterGroupId,
          JSON.stringify(beforeGroupIds),
          JSON.stringify(afterGroupIds),
          createdAt
        ]
      )
      return String(result.insertId)
    },

    async listForTenant(tenantId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT id, tenant_id, group_id, actor_admin_id, action, before_group_id, after_group_id,
                before_group_ids, after_group_ids, created_at
         FROM tenant_group_membership_audit_logs WHERE tenant_id = ? ORDER BY id ASC`,
        [tenantId]
      )
      return rows.map((row) => ({
        id: toUint64String(row.id),
        tenantId: toUint64String(row.tenant_id),
        groupId: toUint64String(row.group_id),
        actorAdminId: toUint64String(row.actor_admin_id),
        action: row.action,
        beforeGroupId: row.before_group_id === null ? null : toUint64String(row.before_group_id),
        afterGroupId: row.after_group_id === null ? null : toUint64String(row.after_group_id),
        beforeGroupIds: row.before_group_ids,
        afterGroupIds: row.after_group_ids,
        createdAt: toIsoUtc(row.created_at)
      }))
    }
  }
}
