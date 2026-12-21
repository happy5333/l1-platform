import { mapTenant, mapTenantListItem, toSafeCount, toUint64String } from '../models/tenant.js'

const TENANT_COLUMNS = 'id, code, name, status, remark, created_at, updated_at'
const TENANT_LIST_COLUMNS = [
  'tenants.id', 'tenants.code', 'tenants.name', 'tenants.status', 'tenants.created_at', 'tenants.updated_at'
].join(', ')

function escapeLike(keyword) {
  return keyword.replace(/[\\%_]/g, (character) => `\\${character}`)
}

function filters({ keyword, status, group }) {
  const clauses = []
  const params = []
  if (keyword) {
    const pattern = `%${escapeLike(keyword)}%`
    clauses.push('(tenants.code LIKE ? OR tenants.name LIKE ?)')
    params.push(pattern, pattern)
  }
  if (status !== 'all') {
    clauses.push('tenants.status = ?')
    params.push(status)
  }
  if (group && group !== 'all') {
    if (group === 'unassigned') {
      clauses.push(
        'NOT EXISTS (SELECT 1 FROM tenant_group_memberships gm WHERE gm.tenant_id = tenants.id)'
      )
    } else {
      clauses.push(
        `EXISTS (SELECT 1 FROM tenant_group_memberships gm
          WHERE gm.tenant_id = tenants.id AND gm.group_id = ?)`
      )
      params.push(group)
    }
  }
  return { where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params }
}

export function createTenantRepository(pool) {
  async function findById(id, executor = pool, forUpdate = false) {
    const [rows] = await executor.execute(
      `SELECT ${TENANT_COLUMNS} FROM tenants WHERE id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
      [id]
    )
    return rows[0] ? mapTenant(rows[0]) : null
  }

  return {
    async list({ keyword, status, group, pageSize, offset }) {
      const { where, params } = filters({ keyword, status, group })
      const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM tenants${where}`, params)
      const total = toSafeCount(countRows[0].total)
      if (BigInt(offset) >= BigInt(total)) {
        return { items: [], total, disabledGroupTenantIds: [] }
      }
      const [rows] = await pool.execute(
        `SELECT ${TENANT_LIST_COLUMNS}, COUNT(m.id) AS group_count,
                SUM(CASE WHEN g.status = 'disabled' THEN 1 ELSE 0 END) AS disabled_group_count
         FROM tenants
         LEFT JOIN tenant_group_memberships m ON m.tenant_id = tenants.id
         LEFT JOIN tenant_groups g ON g.id = m.group_id${where}
         GROUP BY ${TENANT_LIST_COLUMNS}
         ORDER BY tenants.created_at DESC, tenants.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      )
      return {
        items: rows.map(mapTenantListItem),
        total,
        disabledGroupTenantIds: rows
          .filter((row) => toSafeCount(row.disabled_group_count) > 0)
          .map((row) => toUint64String(row.id))
      }
    },

    findById(id, executor = pool) {
      return findById(id, executor)
    },

    findByIdForUpdate(connection, id) {
      return findById(id, connection, true)
    },

    async insert(connection, { code, name, remark }) {
      const [result] = await connection.execute(
        "INSERT INTO tenants (code, name, status, remark) VALUES (?, ?, 'enabled', ?)",
        [code, name, remark]
      )
      return String(result.insertId)
    },

    async updateStatus(connection, id, status) {
      await connection.execute(
        'UPDATE tenants SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
        [status, id]
      )
      return findById(id, connection)
    },

    async touchUpdatedAt(connection, id) {
      await connection.execute(
        'UPDATE tenants SET updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
        [id]
      )
      return findById(id, connection)
    }
  }
}
