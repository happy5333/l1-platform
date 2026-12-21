import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import request from 'supertest'
import { createApp } from '../../src/app.js'
import { createDatabase } from '../../src/config/database.js'
import { loadIntegrationEnv } from '../../src/config/env.js'
import { createGroupAuditRepository } from '../../src/repositories/group-audit.repository.js'
import { createGroupRepository } from '../../src/repositories/group.repository.js'
import { createTenantAuditRepository } from '../../src/repositories/tenant-audit.repository.js'
import { createTenantGroupMembershipAuditRepository } from '../../src/repositories/tenant-group-membership-audit.repository.js'
import { createTenantGroupMembershipRepository } from '../../src/repositories/tenant-group-membership.repository.js'
import { createTenantCreationGroupSnapshotRepository } from '../../src/repositories/tenant-creation-group-snapshot.repository.js'
import { createTenantRepository } from '../../src/repositories/tenant.repository.js'
import { createGroupService } from '../../src/services/group.service.js'
import { createTenantMembershipService } from '../../src/services/tenant-membership.service.js'
import { createTenantService } from '../../src/services/tenant.service.js'

const MIGRATIONS = [
  '001_auth_and_tenants',
  '002_auth_and_tenants_constraints',
  '003_tenant_groups'
]
const TEST_ORIGIN = 'http://integration.test'
const TEST_TOKEN = 'a'.repeat(43)

export function createDeferred(timeoutMs = 15000) {
  let resolvePromise
  let rejectPromise
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  const timeout = setTimeout(() => rejectPromise(new Error('controlled operation timed out')), timeoutMs)
  timeout.unref()
  const resolve = (value) => {
    clearTimeout(timeout)
    resolvePromise(value)
  }
  const reject = (error) => {
    clearTimeout(timeout)
    rejectPromise(error)
  }
  return { promise, resolve, reject }
}

export function createBarrier(parties) {
  const released = createDeferred()
  let arrived = 0
  const timeout = setTimeout(() => released.reject(new Error(`barrier timed out after ${arrived}/${parties} arrivals`)), 15000)
  return {
    async wait() {
      arrived += 1
      if (arrived === parties) {
        clearTimeout(timeout)
        released.resolve()
      }
      await released.promise
    }
  }
}

export async function createGroupMysqlContext() {
  const integrationEnv = loadIntegrationEnv()
  const config = {
    DB_HOST: integrationEnv.TEST_DB_HOST,
    DB_PORT: integrationEnv.TEST_DB_PORT,
    DB_USER: integrationEnv.TEST_DB_USER,
    DB_PASSWORD: integrationEnv.TEST_DB_PASSWORD,
    DB_NAME: integrationEnv.TEST_DB_NAME
  }
  const database = createDatabase(config, { allowPublicKeyRetrieval: true })
  const logger = {
    warnings: [],
    errors: [],
    warn(payload, message) { this.warnings.push({ payload, message }) },
    error(payload, message) { this.errors.push({ payload, message }) },
    info() {},
    debug() {},
    clear() {
      this.warnings.length = 0
      this.errors.length = 0
    }
  }
  let actorAdminId
  let closed = false

  async function executeMigration(name, direction) {
    const sql = await readFile(new URL(`../../migrations/${name}.${direction}.sql`, import.meta.url), 'utf8')
    for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) {
      await database.pool.query(statement)
    }
  }

  async function close() {
    if (closed) return
    closed = true
    try {
      for (const name of [...MIGRATIONS].reverse()) {
        await executeMigration(name, 'down')
      }
    } finally {
      await database.end()
    }
  }

  try {
    await database.ping()
    const [existing] = await database.pool.execute(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = ? AND table_name IN
         ('platform_admins', 'tenants', 'tenant_groups', 'tenant_group_memberships')`,
      [config.DB_NAME]
    )
    assert.deepEqual(existing, [], 'integration database must be empty before migrations')
    for (const name of MIGRATIONS) await executeMigration(name, 'up')
    const [adminResult] = await database.pool.execute(
      "INSERT INTO platform_admins (account, password_hash) VALUES ('integration-admin', 'test-only-hash')"
    )
    actorAdminId = String(adminResult.insertId)
  } catch (error) {
    await database.end()
    throw error
  }

  const repositories = {
    tenantRepository: createTenantRepository(database.pool),
    tenantAuditRepository: createTenantAuditRepository(database.pool),
    groupRepository: createGroupRepository(database.pool),
    membershipRepository: createTenantGroupMembershipRepository(database.pool),
    groupAuditRepository: createGroupAuditRepository(database.pool),
    membershipAuditRepository: createTenantGroupMembershipAuditRepository(database.pool),
    snapshotRepository: createTenantCreationGroupSnapshotRepository(database.pool)
  }

  function createServices(overrides = {}) {
    const resolved = { ...repositories, ...overrides }
    const withTransaction = overrides.withTransaction ?? database.withTransaction
    const serviceLogger = overrides.logger ?? logger
    return {
      tenantService: createTenantService({
        tenantRepository: resolved.tenantRepository,
        tenantAuditRepository: resolved.tenantAuditRepository,
        groupRepository: resolved.groupRepository,
        membershipRepository: resolved.membershipRepository,
        snapshotRepository: resolved.snapshotRepository,
        withTransaction,
        logger: serviceLogger
      }),
      groupService: createGroupService({
        groupRepository: resolved.groupRepository,
        groupAuditRepository: resolved.groupAuditRepository,
        membershipRepository: resolved.membershipRepository,
        withTransaction,
        logger: serviceLogger,
        operationHooks: overrides.operationHooks
      }),
      membershipService: createTenantMembershipService({
        tenantRepository: resolved.tenantRepository,
        groupRepository: resolved.groupRepository,
        membershipRepository: resolved.membershipRepository,
        membershipAuditRepository: resolved.membershipAuditRepository,
        withTransaction,
        logger: serviceLogger
      })
    }
  }

  function createApi(services = createServices()) {
    const app = createApp({
      config: {
        NODE_ENV: 'test', LOG_LEVEL: 'fatal', TRUST_PROXY_HOPS: 0, APP_ORIGIN: TEST_ORIGIN
      },
      authService: {
        async authenticate(token) {
          assert.equal(token, TEST_TOKEN)
          return { adminId: actorAdminId, type: 'platform_admin' }
        }
      },
      ...services,
      logger,
      apiRateLimiter: (_req, _res, next) => next()
    })
    const prepare = (builder) => builder
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', [`l1_session=${TEST_TOKEN}`])
    return {
      get: (path) => prepare(request(app).get(path)),
      post: (path, body) => prepare(request(app).post(path)).send(body),
      put: (path, body) => prepare(request(app).put(path)).send(body)
    }
  }

  async function resetData() {
    logger.clear()
    for (const table of [
      'tenant_creation_group_snapshots',
      'tenant_group_membership_audit_logs',
      'tenant_group_audit_logs',
      'tenant_audit_logs',
      'tenant_group_memberships',
      'tenant_groups',
      'tenants'
    ]) {
      await database.pool.execute(`DELETE FROM ${table}`)
    }
  }

  async function insertTenant(code, { name = code.toUpperCase(), status = 'enabled' } = {}) {
    const [result] = await database.pool.execute(
      'INSERT INTO tenants (code, name, status, remark) VALUES (?, ?, ?, ?)',
      [code, name, status, '']
    )
    return String(result.insertId)
  }

  async function insertGroup(code, { name = code.toUpperCase(), status = 'enabled', remark = '' } = {}) {
    const [result] = await database.pool.execute(
      'INSERT INTO tenant_groups (code, name, status, remark) VALUES (?, ?, ?, ?)',
      [code, name, status, remark]
    )
    return String(result.insertId)
  }

  async function attach(tenantId, groupId) {
    await database.pool.execute(
      'INSERT INTO tenant_group_memberships (tenant_id, group_id) VALUES (?, ?)',
      [tenantId, groupId]
    )
  }

  async function tenantRow(id) {
    const [rows] = await database.pool.execute(
      'SELECT id, code, name, status, remark, created_at, updated_at FROM tenants WHERE id = ?', [id]
    )
    return rows[0] ?? null
  }

  async function groupRow(id) {
    const [rows] = await database.pool.execute(
      'SELECT id, code, name, status, remark, created_at, updated_at FROM tenant_groups WHERE id = ?', [id]
    )
    return rows[0] ?? null
  }

  async function membershipIds(tenantId) {
    const [rows] = await database.pool.execute(
      'SELECT group_id FROM tenant_group_memberships WHERE tenant_id = ? ORDER BY group_id ASC', [tenantId]
    )
    return rows.map((row) => String(row.group_id))
  }

  async function scalar(sql, params = []) {
    const [rows] = await database.pool.execute(sql, params)
    return Number(Object.values(rows[0])[0])
  }

  return {
    config,
    database,
    pool: database.pool,
    logger,
    actorAdminId,
    repositories,
    createServices,
    createApi,
    resetData,
    insertTenant,
    insertGroup,
    attach,
    tenantRow,
    groupRow,
    membershipIds,
    scalar,
    close
  }
}
