import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { loadIntegrationEnv } from '../../src/config/env.js'
import { createDatabase } from '../../src/config/database.js'
import { createAdminRepository } from '../../src/repositories/admin.repository.js'
import { createSessionRepository } from '../../src/repositories/session.repository.js'
import { createLoginThrottleRepository } from '../../src/repositories/login-throttle.repository.js'
import { createTenantRepository } from '../../src/repositories/tenant.repository.js'
import { createTenantAuditRepository } from '../../src/repositories/tenant-audit.repository.js'
import { createGroupRepository } from '../../src/repositories/group.repository.js'
import { createTenantGroupMembershipRepository } from '../../src/repositories/tenant-group-membership.repository.js'
import { createTenantCreationGroupSnapshotRepository } from '../../src/repositories/tenant-creation-group-snapshot.repository.js'
import { createAdminBootstrapService } from '../../src/services/admin-bootstrap.service.js'
import { createAuthService } from '../../src/services/auth.service.js'
import { createTenantService } from '../../src/services/tenant.service.js'
import { createAuthCleanupService } from '../../src/services/auth-cleanup.service.js'
import { hashPassword, hashSessionToken, verifyPassword } from '../../src/utils/crypto.js'
import { execFile } from 'node:child_process'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { promisify } from 'node:util'
import { createApp } from '../../src/app.js'

const execFileAsync = promisify(execFile)

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  return server.address().port
}

async function closeServer(server) {
  if (!server?.listening) return
  const closed = new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  })
  server.closeAllConnections?.()
  await closed
}

async function send({ port, path: requestPath, method = 'GET', headers = {}, body, certificate }) {
  const payload = body === undefined ? null : JSON.stringify(body)
  const transport = certificate ? https : http
  return new Promise((resolve, reject) => {
    const request = transport.request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method,
      headers: {
        ...headers,
        ...(payload === null ? {} : {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        })
      },
      agent: false,
      ...(certificate ? { ca: certificate, rejectUnauthorized: true } : {})
    }, (response) => {
      const tlsAuthorized = certificate ? response.socket.authorized : null
      const tlsProtocol = certificate ? response.socket.getProtocol() : null
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: text ? JSON.parse(text) : null,
          tlsAuthorized,
          tlsProtocol
        })
      })
    })
    request.setTimeout(10_000, () => request.destroy(new Error('HTTPS smoke request timed out')))
    request.once('error', reject)
    if (payload !== null) request.write(payload)
    request.end()
  })
}

async function runHttpsSmoke({ authService, tenantService, account, password }) {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'l1-https-smoke-'))
  const keyPath = path.join(temporaryDirectory, 'private-key.pem')
  const certificatePath = path.join(temporaryDirectory, 'certificate.pem')
  let proxyServer
  let appServer
  let redirectServer
  try {
    await execFileAsync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes',
      '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout', keyPath,
      '-out', certificatePath
    ])
    const [key, certificate] = await Promise.all([
      readFile(keyPath),
      readFile(certificatePath)
    ])
    let appPort
    proxyServer = https.createServer({ key, cert: certificate, minVersion: 'TLSv1.2' }, (request, response) => {
      const upstream = http.request({
        host: '127.0.0.1',
        port: appPort,
        path: request.url,
        method: request.method,
        headers: {
          ...request.headers,
          'x-forwarded-for': '10.70.0.1',
          'x-forwarded-proto': 'https'
        },
        agent: false
      }, (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
        upstreamResponse.pipe(response)
      })
      upstream.once('error', () => {
        if (!response.headersSent) response.writeHead(502)
        response.end()
      })
      request.pipe(upstream)
    })
    const proxyPort = await listen(proxyServer)
    const appOrigin = `https://127.0.0.1:${proxyPort}`
    const app = createApp({
      config: {
        NODE_ENV: 'production',
        LOG_LEVEL: 'fatal',
        TRUST_PROXY_HOPS: 1,
        APP_ORIGIN: appOrigin
      },
      authService,
      tenantService
    })
    appServer = http.createServer(app)
    appPort = await listen(appServer)
    redirectServer = http.createServer((request, response) => {
      response.writeHead(308, { Location: `${appOrigin}${request.url}` })
      response.end()
    })
    const redirectPort = await listen(redirectServer)

    const login = await send({
      port: proxyPort,
      path: '/api/auth/sessions',
      method: 'POST',
      headers: { Origin: appOrigin },
      body: { account, password },
      certificate
    })
    assert.equal(login.status, 200)
    assert.equal(login.body.code, 0)
    assert.equal(login.tlsAuthorized, true)
    assert.match(login.tlsProtocol, /^TLSv1\.[23]$/)
    const setCookie = login.headers['set-cookie']?.[0]
    assert.ok(setCookie)
    assert.match(setCookie, /; Path=\//)
    assert.match(setCookie, /; HttpOnly/)
    assert.match(setCookie, /; SameSite=Strict/)
    assert.match(setCookie, /; Secure/)
    assert.equal('rawToken' in login.body.data, false)
    const cookie = setCookie.split(';')[0]

    const protectedWrite = await send({
      port: proxyPort,
      path: '/api/system/tenants',
      method: 'POST',
      headers: { Origin: appOrigin, Cookie: cookie },
      body: { code: 'https-smoke', name: 'HTTPS smoke tenant', remark: '' },
      certificate
    })
    assert.equal(protectedWrite.status, 201)
    assert.equal(protectedWrite.body.code, 0)
    assert.equal(protectedWrite.body.data.status, 'enabled')

    const crossSiteWrite = await send({
      port: proxyPort,
      path: '/api/system/tenants',
      method: 'POST',
      headers: { Origin: 'https://attacker.invalid', Cookie: cookie },
      body: { code: 'https-attack', name: 'Must not be created', remark: '' },
      certificate
    })
    assert.equal(crossSiteWrite.status, 403)
    assert.equal(crossSiteWrite.body.code, 4031)
    const rejectedTenant = await tenantService.list({
      keyword: 'https-attack', status: 'all', page: 1, pageSize: 20
    })
    assert.equal(rejectedTenant.total, 0)

    const redirect = await send({
      port: redirectPort,
      path: '/api/auth/sessions',
      method: 'GET'
    })
    assert.equal(redirect.status, 308)
    assert.equal(redirect.headers.location, `${appOrigin}/api/auth/sessions`)

    return {
      configSource: 'explicit smoke configuration; dotenv and real .env are not used',
      nodeEnv: 'production',
      trustProxyHops: 1,
      appOrigin,
      tlsAuthorized: login.tlsAuthorized,
      tlsProtocol: login.tlsProtocol,
      httpsLoginStatus: login.status,
      secureCookie: true,
      protectedWriteStatus: protectedWrite.status,
      crossSiteWriteStatus: crossSiteWrite.status,
      httpRedirectStatus: redirect.status,
      httpRedirectLocation: redirect.headers.location,
      deploymentScope: 'temporary local TLS reverse proxy only; production deployment is not claimed'
    }
  } finally {
    await Promise.all([
      closeServer(redirectServer),
      closeServer(appServer),
      closeServer(proxyServer)
    ])
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

const migrationsDirectory = fileURLToPath(new URL('../../migrations/', import.meta.url))
const sessionSecret = 'integration-only-session-secret-not-for-production'
const expectedTables = [
  'auth_login_throttles',
  'auth_sessions',
  'platform_admins',
  'tenant_audit_logs',
  'tenants'
]

async function expectBusinessCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code)
    return true
  })
}

function countBusinessCode(results, code) {
  return results.filter((result) => result.status === 'rejected' && result.reason?.code === code).length
}

function createConcurrentFailureVerifier(expectedCalls) {
  let calls = 0
  let release
  let timeout
  const ready = new Promise((resolve) => { release = resolve })
  return async () => {
    calls += 1
    if (calls === expectedCalls) {
      clearTimeout(timeout)
      release()
    } else if (calls === 1) {
      timeout = setTimeout(release, 10_000)
    }
    await ready
    return false
  }
}

test('L1 SPEC-001 real MySQL integration', async (t) => {
  const env = loadIntegrationEnv()
  const database = createDatabase({
    DB_HOST: env.TEST_DB_HOST,
    DB_PORT: env.TEST_DB_PORT,
    DB_USER: env.TEST_DB_USER,
    DB_PASSWORD: env.TEST_DB_PASSWORD,
    DB_NAME: env.TEST_DB_NAME
  }, { allowPublicKeyRetrieval: true })
  t.after(() => database.end())

  const adminRepository = createAdminRepository(database.pool)
  const sessionRepository = createSessionRepository(database.pool)
  const loginThrottleRepository = createLoginThrottleRepository(database.pool)
  const tenantRepository = createTenantRepository(database.pool)
  const tenantAuditRepository = createTenantAuditRepository(database.pool)
  const integrationGroupRepository = createGroupRepository(database.pool)
  const integrationMembershipRepository = createTenantGroupMembershipRepository(database.pool)
  const integrationSnapshotRepository = createTenantCreationGroupSnapshotRepository(database.pool)
  const tenantService = createTenantService({
    tenantRepository,
    tenantAuditRepository,
    groupRepository: integrationGroupRepository,
    membershipRepository: integrationMembershipRepository,
    snapshotRepository: integrationSnapshotRepository,
    withTransaction: database.withTransaction
  })
  const cleanupService = createAuthCleanupService({
    sessionRepository,
    loginThrottleRepository,
    database
  })

  async function executeMigration(filename) {
    const sql = await readFile(path.join(migrationsDirectory, filename), 'utf8')
    const statements = sql.split(';').map((statement) => statement.trim()).filter(Boolean)
    await database.withConnection(async (connection) => {
      for (const statement of statements) await connection.execute(statement)
    })
  }

  async function makeAuthService(passwordVerifier, virtualPasswordHasher) {
    return createAuthService({
      adminRepository,
      sessionRepository,
      loginThrottleRepository,
      withTransaction: database.withTransaction,
      sessionSecret,
      passwordVerifier: passwordVerifier ?? (async (hash, password) => (
        hash === 'integration-password-hash' && password === 'correct-password'
      )),
      virtualPasswordHasher: virtualPasswordHasher ?? (async () => 'integration-virtual-password-hash')
    })
  }

  const authService = await makeAuthService()
  let primaryAdmin

  await executeMigration('001_auth_and_tenants.up.sql')
  await executeMigration('002_auth_and_tenants_constraints.up.sql')

  await t.test('001/002 create five tables with enforced CHECK, AUTO_INCREMENT and RESTRICT foreign keys', async () => {
    const [tables] = await database.pool.execute(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name`,
      [env.TEST_DB_NAME]
    )
    assert.deepEqual(tables.map((row) => row.table_name ?? row.TABLE_NAME), expectedTables)

    const [ids] = await database.pool.execute(
      `SELECT table_name, column_type, extra FROM information_schema.columns
       WHERE table_schema = ? AND column_name = 'id' ORDER BY table_name`,
      [env.TEST_DB_NAME]
    )
    assert.equal(ids.length, 5)
    for (const row of ids) {
      assert.equal(row.column_type ?? row.COLUMN_TYPE, 'bigint unsigned')
      assert.match(row.extra ?? row.EXTRA, /auto_increment/i)
    }

    const [checks] = await database.pool.execute(
      `SELECT constraint_name FROM information_schema.table_constraints
       WHERE table_schema = ? AND constraint_type = 'CHECK' ORDER BY constraint_name`,
      [env.TEST_DB_NAME]
    )
    assert.deepEqual(checks.map((row) => row.constraint_name ?? row.CONSTRAINT_NAME), [
      'chk_auth_login_throttles_scope',
      'chk_platform_admins_account',
      'chk_platform_admins_password_hash',
      'chk_tenant_audit_logs_transition',
      'chk_tenants_status'
    ])

    const [foreignKeys] = await database.pool.execute(
      `SELECT kcu.constraint_name, kcu.table_name, kcu.referenced_table_name, rc.delete_rule
       FROM information_schema.key_column_usage kcu
       INNER JOIN information_schema.referential_constraints rc
         ON rc.constraint_schema = kcu.constraint_schema AND rc.constraint_name = kcu.constraint_name
       WHERE kcu.table_schema = ? AND kcu.referenced_table_name IS NOT NULL
       ORDER BY kcu.constraint_name`,
      [env.TEST_DB_NAME]
    )
    assert.deepEqual(foreignKeys.map((row) => ({
      name: row.constraint_name ?? row.CONSTRAINT_NAME,
      table: row.table_name ?? row.TABLE_NAME,
      parent: row.referenced_table_name ?? row.REFERENCED_TABLE_NAME,
      delete: row.delete_rule ?? row.DELETE_RULE
    })), [
      { name: 'fk_auth_sessions_admin', table: 'auth_sessions', parent: 'platform_admins', delete: 'RESTRICT' },
      { name: 'fk_tenant_audit_logs_actor', table: 'tenant_audit_logs', parent: 'platform_admins', delete: 'RESTRICT' },
      { name: 'fk_tenant_audit_logs_tenant', table: 'tenant_audit_logs', parent: 'tenants', delete: 'RESTRICT' }
    ])

    for (const [index, status] of ['unknown', 'ENABLED', 'enabled ', 'Disabled'].entries()) {
      await assert.rejects(
        database.pool.execute(
          'INSERT INTO tenants (code, name, status, remark) VALUES (?, ?, ?, \'\')',
          [`invalid-check-${index}`, 'Invalid', status]
        ),
        (error) => {
          assert.equal(error.errno, 3819)
          return true
        }
      )
    }
    await assert.rejects(
      database.pool.execute(
        `INSERT INTO auth_sessions (admin_id, token_hash, last_seen_at, absolute_expires_at)
         VALUES (?, ?, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))`,
        [999999, 'f'.repeat(64)]
      ),
      (error) => {
        assert.equal(error.errno, 1452)
        return true
      }
    )
  })

  await executeMigration('003_tenant_groups.up.sql')

  await t.test('003 creates the five tenant group tables with RESTRICT foreign keys and CHECK guards', async () => {
    const [tables] = await database.pool.execute(
      `SELECT table_name, engine, table_collation FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name`,
      [env.TEST_DB_NAME]
    )
    assert.deepEqual(tables.map((row) => row.table_name ?? row.TABLE_NAME), [
      'auth_login_throttles',
      'auth_sessions',
      'platform_admins',
      'tenant_audit_logs',
      'tenant_creation_group_snapshots',
      'tenant_group_audit_logs',
      'tenant_group_membership_audit_logs',
      'tenant_group_memberships',
      'tenant_groups',
      'tenants'
    ])
    for (const row of tables) {
      assert.equal(row.engine ?? row.ENGINE, 'InnoDB')
      assert.equal(row.table_collation ?? row.TABLE_COLLATION, 'utf8mb4_general_ci')
    }

    const [groupForeignKeys] = await database.pool.execute(
      `SELECT kcu.constraint_name, rc.delete_rule
       FROM information_schema.key_column_usage kcu
       INNER JOIN information_schema.referential_constraints rc
         ON rc.constraint_schema = kcu.constraint_schema AND rc.constraint_name = kcu.constraint_name
       WHERE kcu.table_schema = ? AND kcu.referenced_table_name IS NOT NULL
         AND (kcu.table_name LIKE 'tenant_group%' OR kcu.table_name = 'tenant_creation_group_snapshots')
       ORDER BY kcu.constraint_name`,
      [env.TEST_DB_NAME]
    )
    assert.deepEqual(groupForeignKeys.map((row) => row.constraint_name ?? row.CONSTRAINT_NAME), [
      'fk_tenant_creation_group_snapshots_audit',
      'fk_tenant_group_audit_logs_actor',
      'fk_tenant_group_audit_logs_group',
      'fk_tenant_group_membership_audit_actor',
      'fk_tenant_group_membership_audit_group',
      'fk_tenant_group_membership_audit_tenant',
      'fk_tenant_group_memberships_group',
      'fk_tenant_group_memberships_tenant'
    ])
    for (const row of groupForeignKeys) {
      assert.equal(row.delete_rule ?? row.DELETE_RULE, 'RESTRICT')
    }

    const missingComments = `SELECT COUNT(*) AS missing FROM information_schema.columns
      WHERE table_schema = ? AND table_name LIKE 'tenant_%' AND (column_comment = '' OR column_comment IS NULL)`
    const [commentRows] = await database.pool.execute(missingComments, [env.TEST_DB_NAME])
    assert.equal(Number(commentRows[0].missing), 0)

    await assert.rejects(
      database.pool.execute(
        "INSERT INTO tenant_groups (code, name, status, remark) VALUES ('race-guard', 'Race', 'paused', '')"
      ),
      (error) => {
        assert.equal(error.errno, 3819)
        return true
      }
    )
    const [group] = await database.pool.execute(
      "INSERT INTO tenant_groups (code, name, status, remark) VALUES ('race-lock', 'Race lock', 'enabled', '')"
    )
    await assert.rejects(
      database.pool.execute(
        "INSERT INTO tenant_groups (code, name, status, remark) VALUES ('race-lock', 'Duplicate', 'enabled', '')"
      ),
      (error) => {
        assert.equal(error.errno, 1062)
        return true
      }
    )
    await database.pool.execute('DELETE FROM tenant_groups WHERE id = ?', [group.insertId])
  })

  await t.test('throttle CHECK accepts normalized keys and rejects case or trailing-space variants', async () => {
    const validScopes = [
      ['account_ip', 'account-ip:admin|10.60.0.1'],
      ['account_ip', 'account-ip:ops.user-1|2001:db8::1'],
      ['ip', 'ip:10.60.0.2'],
      ['ip', 'ip:2001:db8::2']
    ]
    for (const scope of validScopes) {
      await database.pool.execute(
        `INSERT INTO auth_login_throttles (scope_type, scope_key, failure_count, window_started_at)
         VALUES (?, ?, 0, UTC_TIMESTAMP(6))`,
        scope
      )
    }
    const [validRows] = await database.pool.execute('SELECT id FROM auth_login_throttles')
    assert.equal(validRows.length, validScopes.length)
    await database.pool.execute('DELETE FROM auth_login_throttles')

    const invalidScopes = [
      ['ACCOUNT_IP', 'account-ip:admin|10.60.0.3'],
      ['account_ip ', 'account-ip:admin|10.60.0.3'],
      ['account_ip', 'ACCOUNT-IP:admin|10.60.0.3'],
      ['account_ip', 'account-ip:Admin|10.60.0.3'],
      ['account_ip', 'account-ip:admin|2001:DB8::3'],
      ['account_ip', 'account-ip:admin|10.60.0.3 '],
      ['IP', 'ip:10.60.0.4'],
      ['ip ', 'ip:10.60.0.4'],
      ['ip', 'IP:10.60.0.4'],
      ['ip', 'ip:2001:DB8::4'],
      ['ip', 'ip:10.60.0.4 ']
    ]
    for (const scope of invalidScopes) {
      await assert.rejects(
        database.pool.execute(
          `INSERT INTO auth_login_throttles (scope_type, scope_key, failure_count, window_started_at)
           VALUES (?, ?, 1, UTC_TIMESTAMP(6))`,
          scope
        ),
        (error) => {
          assert.equal(error.errno, 3819)
          return true
        }
      )
    }
    const [invalidRows] = await database.pool.execute('SELECT id FROM auth_login_throttles')
    assert.equal(invalidRows.length, 0)
  })

  async function verifyBootstrapWinner(inputs, results, sourceIp) {
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
    assert.match(results.find((result) => result.status === 'rejected').reason.message, /ADMIN_ALREADY_EXISTS/)

    const successIndex = results.findIndex((result) => result.status === 'fulfilled')
    const winner = inputs[successIndex]
    const loser = inputs[1 - successIndex]
    const [rows] = await database.pool.execute(
      'SELECT id, account, password_hash, created_at, updated_at FROM platform_admins'
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].account, winner.account)
    assert.equal(rows[0].id, results[successIndex].value)
    assert.equal(typeof rows[0].id, 'string')
    assert.ok(rows[0].created_at instanceof Date)
    assert.ok(rows[0].updated_at instanceof Date)
    assert.ok(Math.abs(Date.now() - rows[0].created_at.getTime()) < 120_000)
    assert.equal(await verifyPassword(rows[0].password_hash, winner.password), true)
    assert.equal(await verifyPassword(rows[0].password_hash, loser.password), false)

    const credentialAuth = await makeAuthService(
      verifyPassword,
      () => hashPassword('integration-virtual-account-password')
    )
    await expectBusinessCode(credentialAuth.login({
      account: winner.account,
      password: loser.password,
      sourceIp
    }), 4011)
    if (loser.account !== winner.account) {
      await expectBusinessCode(credentialAuth.login({
        account: loser.account,
        password: winner.password,
        sourceIp
      }), 4011)
    }
    const [failedSessions] = await database.pool.execute('SELECT id FROM auth_sessions')
    assert.equal(failedSessions.length, 0)

    const login = await credentialAuth.login({ account: winner.account, password: winner.password, sourceIp })
    assert.equal(login.authenticated, true)
    assert.equal(login.admin.id, rows[0].id)
    const [createdSessions] = await database.pool.execute('SELECT id FROM auth_sessions')
    assert.equal(createdSessions.length, 1)
    await credentialAuth.logout(login.rawToken)
    return { id: rows[0].id, account: rows[0].account }
  }

  await t.test('different-account races preserve only the winner initial credentials', async () => {
    const bootstrapService = createAdminBootstrapService({ adminRepository, database, passwordHasher: hashPassword })
    const inputs = [
      { account: 'admin-alpha', password: 'password-alpha' },
      { account: 'admin-beta', password: 'password-beta' }
    ]
    const results = await Promise.allSettled(inputs.map((input) => bootstrapService.initialize(input)))
    await verifyBootstrapWinner(inputs, results, '10.10.0.1')
    await database.pool.execute('DELETE FROM auth_sessions')
    await database.pool.execute('DELETE FROM auth_login_throttles')
    await database.pool.execute('DELETE FROM platform_admins')
    const [remaining] = await database.pool.execute('SELECT id FROM platform_admins')
    assert.equal(remaining.length, 0)
  })

  await t.test('same-account races allow only the winner initial password to log in', async () => {
    const bootstrapService = createAdminBootstrapService({ adminRepository, database, passwordHasher: hashPassword })
    const inputs = [
      { account: 'admin-shared', password: 'shared-password-alpha' },
      { account: 'admin-shared', password: 'shared-password-beta' }
    ]
    const results = await Promise.allSettled(inputs.map((input) => bootstrapService.initialize(input)))
    primaryAdmin = await verifyBootstrapWinner(inputs, results, '10.10.0.2')
    await database.pool.execute(
      'UPDATE platform_admins SET password_hash = ? WHERE id = ?',
      ['integration-password-hash', primaryAdmin.id]
    )
  })

  await t.test('audit CHECK rejects NULL transitions, case variants and trailing-space enum values', async () => {
    const [fixture] = await database.pool.execute(
      "INSERT INTO tenants (code, name, status, remark) VALUES ('check-fixture', 'CHECK fixture', 'enabled', '')"
    )
    const invalidAudits = [
      { action: 'CREATE', beforeStatus: null, afterStatus: 'enabled' },
      { action: 'enable', beforeStatus: null, afterStatus: 'enabled' },
      { action: 'disable', beforeStatus: null, afterStatus: 'disabled' },
      { action: 'disable', beforeStatus: 'ENABLED', afterStatus: 'disabled' },
      { action: 'enable', beforeStatus: 'disabled', afterStatus: 'enabled ' },
      { action: 'enable', beforeStatus: 'disabled ', afterStatus: 'enabled' },
      { action: 'Enable', beforeStatus: 'disabled', afterStatus: 'enabled' }
    ]
    for (const audit of invalidAudits) {
      await assert.rejects(
        database.pool.execute(
          `INSERT INTO tenant_audit_logs
             (tenant_id, actor_admin_id, action, before_status, after_status)
           VALUES (?, ?, ?, ?, ?)`,
          [fixture.insertId, primaryAdmin.id, audit.action, audit.beforeStatus, audit.afterStatus]
        ),
        (error) => {
          assert.equal(error.errno, 3819)
          return true
        }
      )
    }
    const [audits] = await database.pool.execute(
      'SELECT id FROM tenant_audit_logs WHERE tenant_id = ?',
      [fixture.insertId]
    )
    assert.equal(audits.length, 0)
  })

  await t.test('concurrent creation of one tenant code succeeds once and writes one create audit', async () => {
    const input = { code: 'CONCURRENT-001', name: 'Concurrent tenant', remark: 'real database race' }
    const results = await Promise.allSettled([
      tenantService.create(input, primaryAdmin.id),
      tenantService.create(input, primaryAdmin.id)
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
    assert.equal(results.find((result) => result.status === 'rejected').reason.code, 4090)

    const tenant = results.find((result) => result.status === 'fulfilled').value
    const [tenantRows] = await database.pool.execute('SELECT id FROM tenants WHERE code = ?', [input.code])
    const audits = await tenantAuditRepository.listForTenant(tenant.id)
    assert.equal(tenantRows.length, 1)
    assert.equal(audits.length, 1)
    assert.equal(audits[0].action, 'create')
    assert.equal(audits[0].tenantId, tenant.id)
    assert.equal(audits[0].actorAdminId, primaryAdmin.id)
    assert.equal(typeof audits[0].id, 'string')
    assert.equal(typeof audits[0].tenantId, 'string')
  })

  await t.test('two identical concurrent status transitions write only one transition audit', async () => {
    const tenant = await tenantService.create(
      { code: 'STATUS-001', name: 'Status tenant', remark: '' },
      primaryAdmin.id
    )
    const results = await Promise.allSettled([
      tenantService.setStatus(tenant.id, 'disabled', primaryAdmin.id),
      tenantService.setStatus(tenant.id, 'disabled', primaryAdmin.id)
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 2)
    const stored = await tenantRepository.findById(tenant.id)
    const audits = await tenantAuditRepository.listForTenant(tenant.id)
    assert.equal(stored.status, 'disabled')
    assert.equal(audits.filter((audit) => audit.action === 'create').length, 1)
    assert.equal(audits.filter((audit) => audit.action === 'disable').length, 1)
    assert.equal(audits.length, 2)
  })

  await t.test('tenant list executes literal wildcards, case/status filters and real pagination', async () => {
    const definitions = [
      { key: 'literal', code: 'list-literal', name: '100%_\\ Literal', status: 'enabled', createdAt: '2026-12-20 08:01:00.000000' },
      { key: 'acme', code: 'list-acme', name: 'ACME', status: 'enabled', createdAt: '2026-12-20 08:04:00.000000' },
      { key: 'beta', code: 'list-beta', name: 'Beta', status: 'disabled', createdAt: '2026-12-20 08:04:00.000000' },
      { key: 'acmeTwo', code: 'list-acme-two', name: 'Other', status: 'enabled', createdAt: '2026-12-20 08:02:00.000000' }
    ]
    const fixtures = {}
    for (const definition of definitions) {
      const tenant = await tenantService.create(
        { code: definition.code, name: definition.name, remark: 'list integration fixture' },
        primaryAdmin.id
      )
      fixtures[definition.key] = tenant
      if (definition.status === 'disabled') {
        await tenantService.setStatus(tenant.id, 'disabled', primaryAdmin.id)
      }
      await database.pool.execute(
        'UPDATE tenants SET created_at = ?, updated_at = ? WHERE id = ?',
        [definition.createdAt, definition.createdAt, tenant.id]
      )
    }
    const list = (overrides = {}) => tenantService.list({
      keyword: 'list-',
      status: 'all',
      page: 1,
      pageSize: 20,
      ...overrides
    })

    const all = await list()
    assert.equal(all.total, 4)
    assert.deepEqual(all.items.map((tenant) => tenant.id), [
      fixtures.beta.id,
      fixtures.acme.id,
      fixtures.acmeTwo.id,
      fixtures.literal.id
    ])
    assert.ok(BigInt(fixtures.beta.id) > BigInt(fixtures.acme.id))
    assert.equal('remark' in all.items[0], false)

    for (const keyword of ['%', '_', '\\']) {
      const literal = await list({ keyword })
      assert.equal(literal.total, 1)
      assert.deepEqual(literal.items.map((tenant) => tenant.id), [fixtures.literal.id])
    }

    const caseInsensitive = await list({ keyword: 'AcMe' })
    assert.deepEqual(caseInsensitive.items.map((tenant) => tenant.id), [fixtures.acme.id, fixtures.acmeTwo.id])
    assert.equal((await list({ keyword: 'beta', status: 'enabled' })).total, 0)
    const disabled = await list({ keyword: 'beta', status: 'disabled' })
    assert.deepEqual(disabled.items.map((tenant) => tenant.id), [fixtures.beta.id])
    assert.equal((await list({ status: 'enabled' })).total, 3)
    assert.equal((await list({ status: 'disabled' })).total, 1)

    const firstPage = await list({ page: 1, pageSize: 2 })
    const secondPage = await list({ page: 2, pageSize: 2 })
    const outside = await list({ page: 999, pageSize: 2 })
    assert.deepEqual(firstPage.items.map((tenant) => tenant.id), [fixtures.beta.id, fixtures.acme.id])
    assert.deepEqual(secondPage.items.map((tenant) => tenant.id), [fixtures.acmeTwo.id, fixtures.literal.id])
    assert.equal(secondPage.total, 4)
    assert.equal(outside.total, 4)
    assert.deepEqual(outside.items, [])
    const maximumPage = await list({ page: Number.MAX_SAFE_INTEGER, pageSize: 100 })
    assert.equal(maximumPage.total, 4)
    assert.deepEqual(maximumPage.items, [])
  })

  await t.test('login links string BIGINT identifiers and UTC timestamps, then logout revokes the session', async () => {
    const login = await authService.login({
      account: primaryAdmin.account,
      password: 'correct-password',
      sourceIp: '10.20.0.1'
    })
    assert.equal(login.authenticated, true)
    assert.equal(login.admin.id, primaryAdmin.id)
    assert.ok(login.absoluteExpiresAt instanceof Date)
    assert.ok(Math.abs(login.absoluteExpiresAt.getTime() - Date.now() - 8 * 60 * 60 * 1000) < 10_000)

    const current = await authService.authenticate(login.rawToken)
    assert.equal(current.adminId, primaryAdmin.id)
    assert.equal(current.account, primaryAdmin.account)
    const tokenHash = hashSessionToken(sessionSecret, login.rawToken)
    const [sessions] = await database.pool.execute(
      'SELECT id, admin_id, revoked_at FROM auth_sessions WHERE token_hash = ?',
      [tokenHash]
    )
    assert.equal(sessions.length, 1)
    assert.equal(typeof sessions[0].id, 'string')
    assert.equal(sessions[0].admin_id, primaryAdmin.id)
    assert.equal(sessions[0].revoked_at, null)

    await authService.logout(login.rawToken)
    await authService.logout(login.rawToken)
    const [revoked] = await database.pool.execute(
      'SELECT revoked_at FROM auth_sessions WHERE token_hash = ?',
      [tokenHash]
    )
    assert.ok(revoked[0].revoked_at instanceof Date)
    await expectBusinessCode(authService.authenticate(login.rawToken), 4010)
  })

  await t.test('six concurrent same-account and IP failures produce five 4011 and one 4291', async () => {
    const concurrentAuth = await makeAuthService(createConcurrentFailureVerifier(6))
    const sourceIp = '10.30.0.1'
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => concurrentAuth.login({
      account: primaryAdmin.account,
      password: 'wrong-password',
      sourceIp
    })))
    assert.equal(countBusinessCode(results, 4011), 5)
    assert.equal(countBusinessCode(results, 4291), 1)
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 0)
    const [rows] = await database.pool.execute(
      "SELECT failure_count FROM auth_login_throttles WHERE scope_type = 'ip' AND scope_key = ?",
      [`ip:${sourceIp}`]
    )
    assert.equal(rows[0].failure_count, 5)
  })

  await t.test('twenty-one concurrent same-IP different-account failures produce twenty 4011 and one 4291', async () => {
    const concurrentAuth = await makeAuthService(createConcurrentFailureVerifier(21))
    const sourceIp = '10.40.0.1'
    const results = await Promise.allSettled(Array.from({ length: 21 }, (_, index) => concurrentAuth.login({
      account: `missing-${index}`,
      password: 'wrong-password',
      sourceIp
    })))
    assert.equal(countBusinessCode(results, 4011), 20)
    assert.equal(countBusinessCode(results, 4291), 1)
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 0)
    const [rows] = await database.pool.execute(
      "SELECT failure_count FROM auth_login_throttles WHERE scope_type = 'ip' AND scope_key = ?",
      [`ip:${sourceIp}`]
    )
    assert.equal(rows[0].failure_count, 20)
  })

  await t.test('both thirty-minute idle and eight-hour absolute timeouts revoke authentication', async () => {
    const idleLogin = await authService.login({
      account: primaryAdmin.account,
      password: 'correct-password',
      sourceIp: '10.50.0.1'
    })
    const idleHash = hashSessionToken(sessionSecret, idleLogin.rawToken)
    await database.pool.execute(
      'UPDATE auth_sessions SET last_seen_at = UTC_TIMESTAMP(6) - INTERVAL 31 MINUTE WHERE token_hash = ?',
      [idleHash]
    )
    await expectBusinessCode(authService.authenticate(idleLogin.rawToken), 4010)
    const [idleRows] = await database.pool.execute(
      'SELECT revoked_at FROM auth_sessions WHERE token_hash = ?',
      [idleHash]
    )
    assert.ok(idleRows[0].revoked_at instanceof Date)

    const absoluteLogin = await authService.login({
      account: primaryAdmin.account,
      password: 'correct-password',
      sourceIp: '10.50.0.2'
    })
    const absoluteHash = hashSessionToken(sessionSecret, absoluteLogin.rawToken)
    await database.pool.execute(
      'UPDATE auth_sessions SET absolute_expires_at = UTC_TIMESTAMP(6) - INTERVAL 1 SECOND WHERE token_hash = ?',
      [absoluteHash]
    )
    await expectBusinessCode(authService.authenticate(absoluteLogin.rawToken), 4010)
    const [absoluteRows] = await database.pool.execute(
      'SELECT revoked_at FROM auth_sessions WHERE token_hash = ?',
      [absoluteHash]
    )
    assert.ok(absoluteRows[0].revoked_at instanceof Date)
  })

  await t.test('cleanup deletes expired retained rows but never active sessions or active throttle windows', async () => {
    const activeLogin = await authService.login({
      account: primaryAdmin.account,
      password: 'correct-password',
      sourceIp: '10.60.0.1'
    })
    const activeHash = hashSessionToken(sessionSecret, activeLogin.rawToken)
    const oldHash = hashSessionToken(sessionSecret, 'cleanup-old-session')
    const recentHash = hashSessionToken(sessionSecret, 'cleanup-recently-expired-session')
    await database.pool.execute(
      `INSERT INTO auth_sessions (admin_id, token_hash, last_seen_at, absolute_expires_at)
       VALUES (?, ?, UTC_TIMESTAMP(6) - INTERVAL 25 HOUR, UTC_TIMESTAMP(6) - INTERVAL 25 HOUR)`,
      [primaryAdmin.id, oldHash]
    )
    await database.pool.execute(
      `INSERT INTO auth_sessions (admin_id, token_hash, last_seen_at, absolute_expires_at)
       VALUES (?, ?, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR)`,
      [primaryAdmin.id, recentHash]
    )
    await database.pool.execute(
      `INSERT INTO auth_login_throttles (scope_type, scope_key, failure_count, window_started_at)
       VALUES ('ip', 'ip:10.60.0.2', 1, UTC_TIMESTAMP(6) - INTERVAL 11 MINUTE)`
    )

    assert.deepEqual(await cleanupService.cleanup(), { skipped: false, sessions: 1, throttles: 1 })
    const [sessions] = await database.pool.execute(
      'SELECT token_hash FROM auth_sessions WHERE token_hash IN (?, ?, ?)',
      [activeHash, oldHash, recentHash]
    )
    assert.deepEqual(new Set(sessions.map((row) => row.token_hash)), new Set([activeHash, recentHash]))
    const [throttles] = await database.pool.execute(
      "SELECT scope_key FROM auth_login_throttles WHERE scope_key IN ('ip:10.60.0.1', 'ip:10.60.0.2')"
    )
    assert.deepEqual(throttles.map((row) => row.scope_key), ['ip:10.60.0.1'])
    assert.equal(await authService.authenticate(activeLogin.rawToken).then((current) => current.adminId), primaryAdmin.id)
  })

  await t.test('AC14 temporary HTTPS proxy proves TLS, Secure Cookie, protected write, CSRF rejection and HTTP redirect', async () => {
    const evidence = await runHttpsSmoke({
      authService,
      tenantService,
      account: primaryAdmin.account,
      password: 'correct-password'
    })
    t.diagnostic(`AC14 smoke evidence: ${JSON.stringify(evidence)}`)
  })

  await t.test('003/002/001 down scripts remove constraints and then all ten tables', async () => {
    await executeMigration('003_tenant_groups.down.sql')
    const [groupTables] = await database.pool.execute(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = ? AND table_name LIKE 'tenant_group%'`,
      [env.TEST_DB_NAME]
    )
    assert.equal(groupTables.length, 0)

    await executeMigration('002_auth_and_tenants_constraints.down.sql')
    const [constraints] = await database.pool.execute(
      `SELECT constraint_name FROM information_schema.table_constraints
       WHERE table_schema = ? AND constraint_type IN ('CHECK', 'FOREIGN KEY')`,
      [env.TEST_DB_NAME]
    )
    assert.equal(constraints.length, 0)

    await executeMigration('001_auth_and_tenants.down.sql')
    const [tables] = await database.pool.execute(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE'",
      [env.TEST_DB_NAME]
    )
    assert.equal(tables.length, 0)
  })
})
