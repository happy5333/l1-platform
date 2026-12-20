import { toIsoUtc } from '../models/tenant.js'

function dateFromDatabase(value) {
  return value == null ? null : new Date(toIsoUtc(value))
}

function mapThrottle(row, scope) {
  return {
    ...scope,
    failureCount: Number(row.failure_count ?? 0),
    windowStartedAt: dateFromDatabase(row.window_started_at),
    databaseNow: dateFromDatabase(row.db_now)
  }
}

export function createLoginThrottleRepository(pool) {
  return {
    async precheck(scope) {
      const [rows] = await pool.execute(
        `SELECT UTC_TIMESTAMP(6) AS db_now, t.failure_count, t.window_started_at
         FROM (SELECT 1) AS anchor
         LEFT JOIN auth_login_throttles t ON t.scope_type = ? AND t.scope_key = ?`,
        [scope.scopeType, scope.scopeKey]
      )
      return mapThrottle(rows[0], scope)
    },

    async ensureAndLock(connection, scope) {
      await connection.execute(
        `INSERT INTO auth_login_throttles (scope_type, scope_key, failure_count, window_started_at)
         VALUES (?, ?, 0, UTC_TIMESTAMP(6))
         ON DUPLICATE KEY UPDATE scope_key = VALUES(scope_key)`,
        [scope.scopeType, scope.scopeKey]
      )
      const [rows] = await connection.execute(
        `SELECT failure_count, window_started_at, UTC_TIMESTAMP(6) AS db_now
         FROM auth_login_throttles WHERE scope_type = ? AND scope_key = ? FOR UPDATE`,
        [scope.scopeType, scope.scopeKey]
      )
      return mapThrottle(rows[0], scope)
    },

    async resetWindow(connection, scope, databaseNow) {
      await connection.execute(
        `UPDATE auth_login_throttles SET failure_count = 0, window_started_at = ?
         WHERE scope_type = ? AND scope_key = ?`,
        [databaseNow, scope.scopeType, scope.scopeKey]
      )
    },

    async incrementFailure(connection, scope) {
      await connection.execute(
        `UPDATE auth_login_throttles SET failure_count = failure_count + 1
         WHERE scope_type = ? AND scope_key = ?`,
        [scope.scopeType, scope.scopeKey]
      )
    },

    async clear(connection, scope) {
      await connection.execute(
        'DELETE FROM auth_login_throttles WHERE scope_type = ? AND scope_key = ?',
        [scope.scopeType, scope.scopeKey]
      )
    },

    async deleteExpiredBatch(connection) {
      const [result] = await connection.execute(
        `DELETE FROM auth_login_throttles
         WHERE window_started_at < UTC_TIMESTAMP(6) - INTERVAL 10 MINUTE
         ORDER BY id ASC LIMIT 500`
      )
      return result.affectedRows
    }
  }
}
