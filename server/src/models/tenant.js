export function toIsoUtc(value) {
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (typeof value === 'string') {
    const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z'
    return new Date(normalized).toISOString()
  }
  throw new TypeError('Invalid database timestamp')
}

export function toUint64String(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError('Unsafe BIGINT identifier')
  }
  const text = String(value)
  const id = BigInt(text)
  if (id < 0n || id > 18_446_744_073_709_551_615n) {
    throw new RangeError('BIGINT UNSIGNED identifier out of range')
  }
  return text
}

export function toSafeCount(value) {
  const count = Number(value ?? 0)
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('Unexpected row count magnitude')
  }
  return count
}

export function mapAdmin(row) {
  return { id: toUint64String(row.admin_id ?? row.id), account: row.account }
}

export function mapTenant(row, { includeRemark = true } = {}) {
  const tenant = {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status
  }
  if (includeRemark) {
    tenant.remark = row.remark
  }
  tenant.createdAt = toIsoUtc(row.created_at)
  tenant.updatedAt = toIsoUtc(row.updated_at)
  return tenant
}

export function mapTenantListItem(row) {
  return {
    ...mapTenant(row, { includeRemark: false }),
    groupCount: toSafeCount(row.group_count)
  }
}

export function mapTenantSummary(row) {
  return {
    id: toUint64String(row.id),
    code: row.code,
    name: row.name,
    status: row.status
  }
}

export function withGroups(tenant, groupRows) {
  return { ...tenant, groups: groupRows.map(mapTenantSummary) }
}
