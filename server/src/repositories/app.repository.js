import { mapApp, mapAppListItem } from '../models/app.js'
import { toSafeCount } from '../models/tenant.js'

const APP_COLUMNS = 'id, code, name, status, remark, created_at, updated_at'
const APP_LIST_COLUMNS = 'id, code, name, status, created_at, updated_at'

function escapeLike(keyword) {
  return keyword.replace(/[\\%_]/g, (character) => `\\${character}`)
}

function filters({ keyword, status }) {
  const clauses = []
  const params = []
  if (keyword) {
    const pattern = `%${escapeLike(keyword)}%`
    clauses.push('(code LIKE ? OR name LIKE ?)')
    params.push(pattern, pattern)
  }
  if (status !== 'all') {
    clauses.push('status = ?')
    params.push(status)
  }
  return { where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params }
}

export function createAppRepository(pool) {
  async function findById(id, executor = pool, forUpdate = false) {
    const [rows] = await executor.execute(
      `SELECT ${APP_COLUMNS} FROM apps WHERE id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
      [id]
    )
    return rows[0] ? mapApp(rows[0]) : null
  }

  return {
    async list({ keyword, status, pageSize, offset }) {
      const { where, params } = filters({ keyword, status })
      const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM apps${where}`, params)
      const total = toSafeCount(countRows[0].total)
      if (BigInt(offset) >= BigInt(total)) {
        return { items: [], total }
      }
      const [rows] = await pool.execute(
        `SELECT ${APP_LIST_COLUMNS} FROM apps${where}
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      )
      return { items: rows.map(mapAppListItem), total }
    },

    findById(id, executor = pool) {
      return findById(id, executor)
    },

    findByIdForUpdate(connection, id) {
      return findById(id, connection, true)
    },

    async insert(connection, { code, name, remark }) {
      const [result] = await connection.execute(
        "INSERT INTO apps (code, name, status, remark) VALUES (?, ?, 'enabled', ?)",
        [code, name, remark]
      )
      return String(result.insertId)
    },

    async updateStatus(connection, id, status) {
      await connection.execute(
        'UPDATE apps SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
        [status, id]
      )
      return findById(id, connection)
    }
  }
}
