import { mapAdmin, toIsoUtc, toUint64String } from '../models/tenant.js'

function dateFromDatabase(value) {
  return value == null ? null : new Date(toIsoUtc(value))
}

function mapSession(row) {
  if (!row) return null
  return {
    sessionId: toUint64String(row.session_id ?? row.id),
    admin: mapAdmin(row),
    lastSeenAt: dateFromDatabase(row.last_seen_at),
    absoluteExpiresAt: dateFromDatabase(row.absolute_expires_at),
    revokedAt: dateFromDatabase(row.revoked_at),
    databaseNow: dateFromDatabase(row.db_now)
  }
}

export function createSessionRepository(pool) {
  async function findWithAdmin(executor, tokenHash) {
    const [rows] = await executor.execute(
      `SELECT s.id AS session_id, s.admin_id, s.last_seen_at, s.absolute_expires_at, s.revoked_at,
              a.account, UTC_TIMESTAMP(6) AS db_now
       FROM auth_sessions s
       INNER JOIN platform_admins a ON a.id = s.admin_id
       WHERE s.token_hash = ? LIMIT 1`,
      [tokenHash]
    )
    return mapSession(rows[0])
  }

  return {
    findWithAdminByTokenHash(tokenHash, executor = pool) {
      return findWithAdmin(executor, tokenHash)
    },

    async create(connection, adminId, tokenHash) {
      await connection.execute(
        `INSERT INTO auth_sessions
          (admin_id, token_hash, last_seen_at, absolute_expires_at, created_at, updated_at)
         VALUES (?, ?, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6) + INTERVAL 8 HOUR, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))`,
        [adminId, tokenHash]
      )
      return findWithAdmin(connection, tokenHash)
    },

    async touch(sessionId) {
      const [result] = await pool.execute(
        `UPDATE auth_sessions SET last_seen_at = UTC_TIMESTAMP(6)
         WHERE id = ? AND revoked_at IS NULL
           AND absolute_expires_at > UTC_TIMESTAMP(6)
           AND last_seen_at > UTC_TIMESTAMP(6) - INTERVAL 30 MINUTE`,
        [sessionId]
      )
      return result.affectedRows === 1
    },

    async markRevoked(sessionId) {
      await pool.execute(
        'UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE id = ? AND revoked_at IS NULL',
        [sessionId]
      )
    },

    async revokeValidByTokenHash(tokenHash) {
      const [result] = await pool.execute(
        `UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(6)
         WHERE token_hash = ? AND revoked_at IS NULL
           AND absolute_expires_at > UTC_TIMESTAMP(6)
           AND last_seen_at > UTC_TIMESTAMP(6) - INTERVAL 30 MINUTE`,
        [tokenHash]
      )
      return result.affectedRows === 1
    },

    async deleteExpiredBatch(connection) {
      const [result] = await connection.execute(
        `DELETE FROM auth_sessions
         WHERE absolute_expires_at < UTC_TIMESTAMP(6) - INTERVAL 24 HOUR
         ORDER BY id ASC LIMIT 500`
      )
      return result.affectedRows
    },

    async acquireCleanupLock(connection) {
      const [rows] = await connection.execute("SELECT GET_LOCK('l1_auth_cleanup', 10) AS lock_acquired")
      return Number(rows[0].lock_acquired) === 1
    },

    async releaseCleanupLock(connection) {
      const [rows] = await connection.execute("SELECT RELEASE_LOCK('l1_auth_cleanup') AS lock_released")
      return Number(rows[0].lock_released) === 1
    }
  }
}
