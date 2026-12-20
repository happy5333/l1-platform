import mysql from 'mysql2/promise'

export function createDatabase(config, { allowPublicKeyRetrieval = false } = {}) {
  const pool = mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    connectionLimit: 10,
    waitForConnections: true,
    connectTimeout: 5000,
    multipleStatements: false,
    allowPublicKeyRetrieval,
    timezone: '+00:00',
    supportBigNumbers: true,
    bigNumberStrings: true
  })

  async function withConnection(callback) {
    const connection = await pool.getConnection()
    try {
      return await callback(connection)
    } finally {
      connection.release()
    }
  }

  async function withTransaction(callback, options = {}) {
    const ownedConnection = !options.connection
    const connection = options.connection ?? await pool.getConnection()
    let commitStarted = false
    try {
      if (options.queryTimeoutMs !== undefined) {
        await connection.query('SET SESSION MAX_EXECUTION_TIME = ?', [options.queryTimeoutMs])
      }
      if (options.lockWaitTimeoutSeconds !== undefined) {
        await connection.query('SET SESSION innodb_lock_wait_timeout = ?', [options.lockWaitTimeoutSeconds])
      }
      await connection.beginTransaction()
      const result = await callback(connection)
      commitStarted = true
      await connection.commit()
      return result
    } catch (error) {
      if (commitStarted) {
        error.commitResultUnknown = true
      } else {
        try {
          await connection.rollback()
        } catch (rollbackError) {
          error.rollbackError = rollbackError
        }
      }
      throw error
    } finally {
      if (ownedConnection) {
        let destroyed = false
        if (options.queryTimeoutMs !== undefined || options.lockWaitTimeoutSeconds !== undefined) {
          try {
            await connection.query('RESET SESSION')
          } catch {
            connection.destroy()
            destroyed = true
          }
        }
        if (!destroyed) connection.release()
      }
    }
  }

  return {
    pool,
    withConnection,
    withTransaction,
    ping: () => withConnection((connection) => connection.ping()),
    end: () => pool.end()
  }
}
