import { toIsoUtc, toUint64String } from '../models/tenant.js'

export function createAppAuditRepository(pool) {
  return {
    async insert(connection, { appId, actorAdminId, action, beforeStatus, afterStatus }) {
      const [result] = await connection.execute(
        `INSERT INTO app_audit_logs
          (app_id, actor_admin_id, action, before_status, after_status)
         VALUES (?, ?, ?, ?, ?)`,
        [appId, actorAdminId, action, beforeStatus, afterStatus]
      )
      return String(result.insertId)
    },

    async listForApp(appId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT id, app_id, actor_admin_id, action, before_status, after_status, created_at
         FROM app_audit_logs WHERE app_id = ? ORDER BY id ASC`,
        [appId]
      )
      return rows.map((row) => ({
        id: toUint64String(row.id),
        appId: toUint64String(row.app_id),
        actorAdminId: toUint64String(row.actor_admin_id),
        action: row.action,
        beforeStatus: row.before_status,
        afterStatus: row.after_status,
        createdAt: toIsoUtc(row.created_at)
      }))
    }
  }
}
