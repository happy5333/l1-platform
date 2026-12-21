import { toIsoUtc, toUint64String } from '../models/tenant.js'

export function createTenantCreationGroupSnapshotRepository(pool) {
  return {
    async insert(connection, { tenantAuditLogId, initialGroupIds }) {
      const [result] = await connection.execute(
        `INSERT INTO tenant_creation_group_snapshots (tenant_audit_log_id, initial_group_ids)
         VALUES (?, ?)`,
        [tenantAuditLogId, JSON.stringify(initialGroupIds)]
      )
      return String(result.insertId)
    },

    async findByAuditId(tenantAuditLogId, executor = pool) {
      const [rows] = await executor.execute(
        `SELECT id, tenant_audit_log_id, initial_group_ids, created_at
         FROM tenant_creation_group_snapshots WHERE tenant_audit_log_id = ?`,
        [tenantAuditLogId]
      )
      if (!rows[0]) return null
      return {
        id: toUint64String(rows[0].id),
        tenantAuditLogId: toUint64String(rows[0].tenant_audit_log_id),
        initialGroupIds: rows[0].initial_group_ids,
        createdAt: toIsoUtc(rows[0].created_at)
      }
    }
  }
}
