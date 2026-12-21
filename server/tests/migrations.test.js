import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseEnv, parseIntegrationRunnerEnv } from '../src/config/env.js'
import { ARGON2_OPTIONS, hashPassword, normalizeIp, verifyPassword } from '../src/utils/crypto.js'
import { mapTenant, toUint64String } from '../src/models/tenant.js'

const migrationUrl = (name) => new URL(`../migrations/${name}`, import.meta.url)
const validEnv = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:5181',
  DB_HOST: 'localhost',
  DB_USER: 'l1_app',
  DB_PASSWORD: 'secret',
  DB_NAME: 'l1_test_config',
  SESSION_SECRET: '12345678901234567890123456789012'
}

describe('migrations and configuration', () => {
  it('pins every byte of the executed 001/002 up and down migrations', async () => {
    const baselines = {
      '001_auth_and_tenants.up.sql': 'cef684a6dd0ae4368b03c53f7e77358186065c4fc33ad028e1f7f75d0c314304',
      '001_auth_and_tenants.down.sql': 'c4bb945ff3ca5c58e1af0b066dcf357bb0adf4ab1460d799c2ec0574d8e3f97f',
      '002_auth_and_tenants_constraints.up.sql': '40d48a7639e9159f8a900b45a7a0c6262fd8f27a022d1e8e30210e03693abb6d',
      '002_auth_and_tenants_constraints.down.sql': 'e670d0db322911431cba33a3871ead1b1463163e06ae82e5f74599005aca0fda'
    }
    for (const [file, expected] of Object.entries(baselines)) {
      const actual = createHash('sha256').update(await readFile(migrationUrl(file))).digest('hex')
      assert.equal(actual, expected, `${file} differs from the approved executed baseline`)
    }
  })

  it('defines all five tables, constraints, indexes and reverse rollback', async () => {
    const up = await readFile(migrationUrl('001_auth_and_tenants.up.sql'), 'utf8')
    const constraints = await readFile(migrationUrl('002_auth_and_tenants_constraints.up.sql'), 'utf8')
    const down = await readFile(migrationUrl('001_auth_and_tenants.down.sql'), 'utf8')
    const constraintsDown = await readFile(migrationUrl('002_auth_and_tenants_constraints.down.sql'), 'utf8')

    for (const table of ['platform_admins', 'auth_sessions', 'auth_login_throttles', 'tenants', 'tenant_audit_logs']) {
      assert.match(up, new RegExp(`CREATE TABLE ${table} \\(`))
    }
    assert.equal((up.match(/BIGINT UNSIGNED NOT NULL AUTO_INCREMENT/g) ?? []).length, 5)
    assert.match(up, /uk_auth_login_throttles_scope \(scope_type, scope_key\)/)
    assert.match(up, /idx_tenants_status_created_id \(status, created_at, id\)/)
    assert.match(constraints, /BINARY scope_type = 'account_ip' AND BINARY scope_key REGEXP/)
    assert.match(constraints, /BINARY scope_type = 'ip' AND BINARY scope_key REGEXP/)
    assert.match(constraints, /chk_tenants_status CHECK \(BINARY status IN \('enabled', 'disabled'\)\)/)
    assert.match(constraints, /ON DELETE RESTRICT/)
    assert.match(constraints, /BINARY action = 'create' AND before_status IS NULL/)
    assert.match(constraints, /BINARY action IN \('enable', 'disable'\)[\s\S]*?before_status IS NOT NULL/)
    assert.match(constraints, /BINARY before_status IN \('enabled', 'disabled'\)/)
    assert.match(constraints, /BINARY after_status IN \('enabled', 'disabled'\)/)
    assert.ok(down.indexOf('DROP TABLE IF EXISTS tenant_audit_logs') < down.indexOf('DROP TABLE IF EXISTS platform_admins'))
    assert.ok(constraintsDown.indexOf('DROP FOREIGN KEY fk_tenant_audit_logs_tenant') >= 0)
  })

  it('adds tenant group tables, constraints, indexes and reverse rollback in migration 003', async () => {
    const up = await readFile(migrationUrl('003_tenant_groups.up.sql'), 'utf8')
    const down = await readFile(migrationUrl('003_tenant_groups.down.sql'), 'utf8')

    const tables = [
      'tenant_groups',
      'tenant_group_memberships',
      'tenant_group_audit_logs',
      'tenant_group_membership_audit_logs',
      'tenant_creation_group_snapshots'
    ]
    for (const table of tables) {
      assert.match(up, new RegExp(`CREATE TABLE ${table} \\(`))
      assert.match(down, new RegExp(`DROP TABLE IF EXISTS ${table};`))
    }
    assert.match(up, /COMMENT='L1 集团主数据'/)
    assert.match(up, /ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci/)
    assert.match(up, /UNIQUE KEY uk_tenant_groups_code \(code\)/)
    assert.match(up, /UNIQUE KEY uk_tenant_group_memberships_tenant_group \(tenant_id, group_id\)/)
    assert.match(up, /UNIQUE KEY uk_tenant_creation_group_snapshots_audit \(tenant_audit_log_id\)/)
    assert.match(up, /idx_tenant_group_memberships_group_tenant \(group_id, tenant_id\)/)
    assert.match(up, /CREATE TABLE tenant_group_audit_logs \([\s\S]*?KEY idx_tenant_group_audit_logs_group \(group_id, id\)/)
    assert.match(up, /chk_tenant_groups_status CHECK \(BINARY status IN \('enabled', 'disabled'\)\)/)
    assert.match(up, /chk_tenant_group_audit_logs_transition CHECK/)
    assert.match(up, /chk_tenant_group_membership_audit_shape CHECK/)
    assert.match(up, /chk_tenant_creation_group_snapshots_array CHECK \(JSON_TYPE\(initial_group_ids\) = 'ARRAY'\)/)
    assert.match(up, /REFERENCES tenants \(id\) ON DELETE RESTRICT/)
    assert.match(up, /REFERENCES tenant_groups \(id\) ON DELETE RESTRICT/)
    assert.match(up, /REFERENCES platform_admins \(id\) ON DELETE RESTRICT/)
    assert.match(up, /REFERENCES tenant_audit_logs \(id\) ON DELETE RESTRICT/)
    assert.equal((up.match(/DATETIME\(6\)/g) ?? []).length, 10)
    assert.equal((up.match(/AUTO_INCREMENT/g) ?? []).length, 5)

    const createdInOrder = tables.filter((table) => up.includes(`CREATE TABLE ${table} (`))
    const droppedInOrder = [...down.matchAll(/DROP TABLE IF EXISTS (\w+);/g)].map((match) => match[1])
    assert.deepEqual(droppedInOrder, [...createdInOrder].reverse())

    for (const table of tables) {
      const body = up.slice(up.indexOf(`CREATE TABLE ${table} (`))
      const definition = body.slice(0, body.indexOf(') ENGINE=InnoDB'))
      const indexCount = (definition.match(/^\s+(?:UNIQUE |FULLTEXT )?KEY /gm) ?? []).length
      assert.ok(indexCount <= 5, `${table} declares ${indexCount} secondary indexes`)
    }
  })

  it('adds app and grant tables, constraints, indexes and reverse rollback in migration 004', async () => {
    const up = await readFile(migrationUrl('004_apps_and_grants.up.sql'), 'utf8')
    const down = await readFile(migrationUrl('004_apps_and_grants.down.sql'), 'utf8')

    const tables = ['apps', 'tenant_app_grants', 'app_audit_logs', 'tenant_app_grant_audit_logs']
    for (const table of tables) {
      assert.match(up, new RegExp(`CREATE TABLE ${table} \\(`))
      assert.match(down, new RegExp(`DROP TABLE IF EXISTS ${table};`))
    }
    const droppedInOrder = [...down.matchAll(/DROP TABLE IF EXISTS (\w+);/g)].map((match) => match[1])
    assert.deepEqual(droppedInOrder, [...tables].reverse())

    assert.doesNotMatch(up, /\bALTER TABLE\b|\bRENAME\b|\bDROP TABLE\b/)
    assert.match(up, /COMMENT='L1 可交付应用目录主数据'/)
    assert.match(up, /COMMENT='租户与应用之间唯一的产品授权关系'/)
    assert.match(up, /COMMENT='只追加的应用创建与启停审计'/)
    assert.match(up, /COMMENT='只追加的租户应用授权开通、恢复与停用审计'/)
    assert.equal((up.match(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci/g) ?? []).length, 4)
    assert.equal((up.match(/DATETIME\(6\)/g) ?? []).length, 8)
    assert.equal((up.match(/BIGINT UNSIGNED NOT NULL AUTO_INCREMENT/g) ?? []).length, 4)

    assert.match(up, /UNIQUE KEY uk_apps_code \(code\)/)
    assert.match(up, /KEY idx_apps_created_id \(created_at, id\)/)
    assert.match(up, /KEY idx_apps_status_created_id \(status, created_at, id\)/)
    assert.match(up, /UNIQUE KEY uk_tenant_app_grants_tenant_app \(tenant_id, app_id\)/)
    assert.match(up, /KEY idx_tenant_app_grants_tenant_status_created_id \(tenant_id, status, created_at, id\)/)
    assert.match(up, /KEY idx_tenant_app_grants_app_status_created_id \(app_id, status, created_at, id\)/)
    assert.match(up, /KEY idx_app_audit_logs_app \(app_id, id\)/)
    assert.match(up, /KEY idx_app_audit_logs_actor \(actor_admin_id, id\)/)
    assert.match(up, /KEY idx_tenant_app_grant_audit_tenant \(tenant_id, id\)/)
    assert.match(up, /KEY idx_tenant_app_grant_audit_app \(app_id, id\)/)
    assert.match(up, /KEY idx_tenant_app_grant_audit_actor \(actor_admin_id, id\)/)

    assert.match(up, /chk_apps_status CHECK \(BINARY status IN \('enabled', 'disabled'\)\)/)
    assert.match(up, /chk_tenant_app_grants_status CHECK \(BINARY status IN \('enabled', 'disabled'\)\)/)
    assert.match(up, /chk_app_audit_logs_transition CHECK/)
    assert.match(up, /chk_tenant_app_grant_audit_transition CHECK/)
    assert.match(up, /BINARY action = 'app_create' AND before_status IS NULL AND BINARY after_status = 'enabled'/)
    assert.match(up, /BINARY action = 'grant_restore' AND BINARY before_status = 'disabled' AND BINARY after_status = 'enabled'/)
    assert.match(up, /BINARY action = 'grant_disable' AND BINARY before_status = 'enabled' AND BINARY after_status = 'disabled'/)
    assert.match(up, /before_status <> after_status/)

    assert.match(up, /REFERENCES tenants \(id\) ON DELETE RESTRICT/)
    assert.match(up, /REFERENCES apps \(id\) ON DELETE RESTRICT/)
    assert.match(up, /REFERENCES platform_admins \(id\) ON DELETE RESTRICT/)
    assert.doesNotMatch(up, /ON DELETE CASCADE|ON DELETE SET NULL/)

    for (const table of tables) {
      const body = up.slice(up.indexOf(`CREATE TABLE ${table} (`))
      const definition = body.slice(0, body.indexOf(') ENGINE=InnoDB'))
      const indexCount = (definition.match(/^\s+(?:UNIQUE |FULLTEXT )?KEY /gm) ?? []).length
      assert.ok(indexCount <= 5, `${table} declares ${indexCount} secondary indexes`)
      for (const line of definition.split('\n')) {
        const trimmed = line.trim()
        if (!/^(?:id|code|name|status|remark|app_id|tenant_id|actor_admin_id|action|before_status|after_status|created_at|updated_at)\s/.test(trimmed)) {
          continue
        }
        assert.match(trimmed, /COMMENT '/, `${table}: ${trimmed}`)
      }
    }
  })

  it('keeps SQL in repositories and migrations only', async () => {
    for (const directory of ['controllers', 'services', 'routes', 'middlewares']) {
      const root = new URL(`../src/${directory}/`, import.meta.url)
      for (const entry of await readdir(root)) {
        if (!entry.endsWith('.js')) continue
        const source = await readFile(new URL(entry, root), 'utf8')
        assert.doesNotMatch(source, /\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\s+[\w`]/i, `${directory}/${entry}`)
      }
    }
  })

  it('validates environment fail-fast without reading a real env file', () => {
    assert.equal(parseEnv(validEnv).DB_PORT, 3306)
    assert.throws(() => parseEnv({ ...validEnv, DB_USER: 'root' }), /root/)
    assert.throws(() => parseEnv({ ...validEnv, SESSION_SECRET: 'short' }))
    assert.throws(() => parseEnv({ ...validEnv, APP_ORIGIN: 'http://localhost:5181/path' }))
    assert.throws(() => parseEnv({ ...validEnv, NODE_ENV: 'production', APP_ORIGIN: 'http://example.com' }))
    assert.equal(parseEnv({ ...validEnv, NODE_ENV: 'production', APP_ORIGIN: 'https://example.com' }).APP_ORIGIN, 'https://example.com')
  })

  it('parses integration runner settings from injected input and inherits only allowlisted values', () => {
    const config = parseIntegrationRunnerEnv({
      DOCKER_BIN: '/usr/bin/docker',
      PATH: '/usr/bin:/bin',
      HOME: '/home/integration',
      WSL_DISTRO_NAME: 'Ubuntu',
      WSLENV: 'EXISTING',
      DOCKER_CONTEXT: 'default',
      DB_PASSWORD: 'must-not-be-inherited',
      TEST_DB_PASSWORD: 'must-not-be-inherited'
    })
    assert.equal(config.dockerBinary, '/usr/bin/docker')
    assert.deepEqual(config.baseEnvironment, {
      PATH: '/usr/bin:/bin',
      HOME: '/home/integration',
      WSL_DISTRO_NAME: 'Ubuntu',
      WSLENV: 'EXISTING',
      DOCKER_CONTEXT: 'default'
    })
  })

  it('normalizes equivalent IPs and rejects zone identifiers', () => {
    assert.equal(normalizeIp('::ffff:192.0.2.1'), '192.0.2.1')
    assert.equal(normalizeIp('2001:0DB8:0:0:0:0:0:1'), '2001:db8::1')
    assert.equal(normalizeIp('2001:db8::1:0:0:1'), normalizeIp('2001:db8:0:0:1:0:0:1'))
    assert.throws(() => normalizeIp('fe80::1%eth0'))
    assert.throws(() => normalizeIp('not-an-ip'))
  })

  it('uses Argon2id with independent 16-byte salt and 32-byte hash', async () => {
    const password = 'eight-character-password'
    const first = await hashPassword(password)
    const second = await hashPassword(password)
    assert.match(first, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/)
    assert.notEqual(first, second)
    const [, , , , salt, hash] = first.split('$')
    assert.equal(Buffer.from(salt, 'base64').length, 16)
    assert.equal(Buffer.from(hash, 'base64').length, 32)
    assert.equal(ARGON2_OPTIONS.memoryCost, 65_536)
    assert.equal(ARGON2_OPTIONS.timeCost, 3)
    assert.equal(await verifyPassword(first, password), true)
    assert.equal(await verifyPassword(first, `${password}-wrong`), false)
  })

  it('preserves uint64 identifiers and emits UTC ISO timestamps', () => {
    const max = '18446744073709551615'
    const tenant = mapTenant({
      id: max,
      code: 'acme',
      name: 'ACME',
      status: 'enabled',
      remark: '',
      created_at: '2026-12-20 08:00:00.000000',
      updated_at: new Date('2026-12-20T08:00:00.000Z')
    })
    assert.equal(tenant.id, max)
    assert.equal(tenant.createdAt, '2026-12-20T08:00:00.000Z')
    assert.equal(toUint64String(max), max)
    assert.throws(() => toUint64String('18446744073709551616'))
    assert.throws(() => toUint64String(Number.MAX_SAFE_INTEGER + 2))
  })

  it('exposes controlled CLI scripts', async () => {
    const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    assert.equal(packageJson.scripts['admin:init'], 'node src/cli/init-admin.js')
    assert.equal(packageJson.scripts['auth:cleanup'], 'node src/cli/cleanup-auth.js')
    assert.equal(packageJson.scripts['test:integration'], 'node tests/integration/run-docker.js')
  })
})
