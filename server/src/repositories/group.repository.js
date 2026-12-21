import { mapGroup, mapGroupListItem } from '../models/group.js'
import { toSafeCount } from '../models/tenant.js'

const GROUP_COLUMNS = 'id, code, name, status, remark, created_at, updated_at'
const GROUP_AGGREGATE_COLUMNS = [
  'g.id', 'g.code', 'g.name', 'g.status', 'g.remark', 'g.created_at', 'g.updated_at'
].join(', ')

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

export function createGroupRepository(pool) {
  async function findById(id, executor = pool, forUpdate = false) {
    const [rows] = await executor.execute(
      `SELECT ${GROUP_COLUMNS} FROM tenant_groups WHERE id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
      [id]
    )
    return rows[0] ? mapGroup(rows[0]) : null
  }

  return {
    async list({ keyword, status, pageSize, offset }) {
      const { where, params } = filters({ keyword, status })
      const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM tenant_groups${where}`, params)
      const total = toSafeCount(countRows[0].total)
      if (BigInt(offset) >= BigInt(total)) {
        return { items: [], total }
      }
      const [rows] = await pool.execute(
        `SELECT ${GROUP_AGGREGATE_COLUMNS}, COUNT(m.id) AS tenant_count
         FROM tenant_groups g
         LEFT JOIN tenant_group_memberships m ON m.group_id = g.id${where}
         GROUP BY ${GROUP_AGGREGATE_COLUMNS}
         ORDER BY g.created_at DESC, g.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      )
      return { items: rows.map(mapGroupListItem), total }
    },

    async findDetail(id) {
      const [rows] = await pool.execute(
        `SELECT ${GROUP_AGGREGATE_COLUMNS}, COUNT(m.id) AS tenant_count
         FROM tenant_groups g
         LEFT JOIN tenant_group_memberships m ON m.group_id = g.id
         WHERE g.id = ?
         GROUP BY ${GROUP_AGGREGATE_COLUMNS}`,
        [id]
      )
      if (!rows[0]) return null
      return { ...mapGroup(rows[0]), tenantCount: toSafeCount(rows[0].tenant_count) }
    },

    findById(id, executor = pool) {
      return findById(id, executor)
    },

    findByIdForUpdate(connection, id) {
      return findById(id, connection, true)
    },

    async insert(connection, { code, name, remark }) {
      const [result] = await connection.execute(
        "INSERT INTO tenant_groups (code, name, status, remark) VALUES (?, ?, 'enabled', ?)",
        [code, name, remark]
      )
      return String(result.insertId)
    },

    async updateFields(connection, id, { name, remark }) {
      await connection.execute(
        'UPDATE tenant_groups SET name = ?, remark = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
        [name, remark, id]
      )
      return findById(id, connection)
    },

    async updateStatus(connection, id, status) {
      await connection.execute(
        'UPDATE tenant_groups SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
        [status, id]
      )
      return findById(id, connection)
    }
  }
}
