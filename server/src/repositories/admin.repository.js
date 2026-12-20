import { mapAdmin } from '../models/tenant.js'

export function createAdminRepository(pool) {
  return {
    async findCredentialsByAccount(account) {
      const [rows] = await pool.execute(
        'SELECT id, account, password_hash FROM platform_admins WHERE account = ? LIMIT 1',
        [account]
      )
      if (!rows[0]) return null
      return { ...mapAdmin(rows[0]), passwordHash: rows[0].password_hash }
    },

    async countForBootstrap(connection) {
      const [rows] = await connection.execute('SELECT COUNT(*) AS total FROM platform_admins')
      return Number(rows[0].total)
    },

    async insert(connection, { account, passwordHash }) {
      const [result] = await connection.execute(
        'INSERT INTO platform_admins (account, password_hash) VALUES (?, ?)',
        [account, passwordHash]
      )
      return String(result.insertId)
    },

    async acquireBootstrapLock(connection) {
      const [rows] = await connection.execute(
        "SELECT GET_LOCK('l1_platform_admin_bootstrap', 10) AS lock_acquired"
      )
      return Number(rows[0].lock_acquired) === 1
    },

    async releaseBootstrapLock(connection) {
      const [rows] = await connection.execute(
        "SELECT RELEASE_LOCK('l1_platform_admin_bootstrap') AS lock_released"
      )
      return Number(rows[0].lock_released) === 1
    }
  }
}
