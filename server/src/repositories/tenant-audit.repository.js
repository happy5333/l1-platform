import { toIsoUtc, toUint64String } from '../models/tenant.js'

export function createTenantAuditRepository(pool) {
  return {
    async insert(connection, { tenantId, actorAdminId, action, beforeStatus, afterStatus }) {
      const [result] = await connection.execute(
        `INSERT INTO tenant_audit_logs
          (tenant_id, actor_admin_id, action, before_status, after_status)
         VALUES (?, ?, ?, ?, ?)`,
        [tenantId, actorAdminId, action, beforeStatus, afterStatus]
      )
      return String(result.insertId)
    },

    async listForTenant(tenantId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT id, tenant_id, actor_admin_id, action, before_status, after_status, created_at
         FROM tenant_audit_logs WHERE tenant_id = ? ORDER BY id ASC`,
        [tenantId]
      )
      return rows.map((row) => ({
        id: toUint64String(row.id),
        tenantId: toUint64String(row.tenant_id),
        actorAdminId: toUint64String(row.actor_admin_id),
        action: row.action,
        beforeStatus: row.before_status,
        afterStatus: row.after_status,
        createdAt: toIsoUtc(row.created_at)
      }))
    }
  }
}
