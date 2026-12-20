import assert from 'node:assert/strict'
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
