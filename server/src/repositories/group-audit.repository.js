import { toIsoUtc, toUint64String } from '../models/tenant.js'

export function createGroupAuditRepository(pool) {
  return {
    async insert(connection, { groupId, actorAdminId, action, beforeValue, afterValue }) {
      const [result] = await connection.execute(
        `INSERT INTO tenant_group_audit_logs
          (group_id, actor_admin_id, action, before_value, after_value)
         VALUES (?, ?, ?, ?, ?)`,
        [
          groupId,
          actorAdminId,
          action,
          beforeValue === null ? null : JSON.stringify(beforeValue),
          JSON.stringify(afterValue)
        ]
      )
      return String(result.insertId)
    },

    async listForGroup(groupId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT id, group_id, actor_admin_id, action, before_value, after_value, created_at
         FROM tenant_group_audit_logs WHERE group_id = ? ORDER BY id ASC`,
        [groupId]
      )
      return rows.map((row) => ({
        id: toUint64String(row.id),
        groupId: toUint64String(row.group_id),
        actorAdminId: toUint64String(row.actor_admin_id),
        action: row.action,
        beforeValue: row.before_value,
        afterValue: row.after_value,
        createdAt: toIsoUtc(row.created_at)
      }))
    }
  }
}
