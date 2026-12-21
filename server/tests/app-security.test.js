import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import request from 'supertest'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'
import { createTestApp, testConfig } from './helpers/fakes.js'

const endpoints = [
  { method: 'get', path: '/api/system/apps' },
  { method: 'get', path: '/api/system/apps/5' },
  { method: 'get', path: '/api/system/apps/5/app-grants' },
  { method: 'get', path: '/api/system/tenants/20/app-grants' },
  { method: 'post', path: '/api/system/apps', body: { code: 'new-app', name: 'New App' } },
  { method: 'post', path: '/api/system/apps/5/status', body: { status: 'disabled' } },
  { method: 'post', path: '/api/system/tenants/20/app-grants', body: { appId: '5' } },
  { method: 'post', path: '/api/system/tenants/20/app-grants/5/disable', body: {} }
]

function seedHarness() {
  return createAppHarness({
    initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
    initialApps: [{ id: '5', code: 'bpc', name: 'BPC' }],
    initialGrants: [{ id: '31', tenantId: '20', appId: '5' }]
  })
}

function sendEndpoint(app, endpoint, cookie, origin = testConfig.APP_ORIGIN) {
  let operation = request(app)[endpoint.method](endpoint.path)
  if (endpoint.method !== 'get') operation = operation.set('Origin', origin).send(endpoint.body)
  if (cookie) operation = operation.set('Cookie', `l1_session=${cookie}`)
  return operation
}

describe('app security boundaries', () => {
  it('rejects missing and forged credentials on every app and grant endpoint', async () => {
    const context = await createAppContext(seedHarness())
    const forged = Buffer.alloc(32, 7).toString('base64url')
    for (const cookie of [null, forged]) {
      for (const endpoint of endpoints) {
        const response = await sendEndpoint(context.app, endpoint, cookie).expect(401)
        assert.equal(response.body.code, 4010, endpoint.path)
        assert.equal(response.body.data, null)
      }
    }
    assert.equal(context.harness.state.apps[0].status, 'enabled')
    assert.equal(context.harness.state.grants[0].status, 'enabled')
    assert.equal(context.harness.state.appAudits.length, 0)
    assert.equal(context.harness.state.grantAudits.length, 0)
  })

  it('rejects a non-platform-admin principal without any business or audit side effect', async () => {
    const harness = seedHarness()
    const authService = { authenticate: async () => ({ type: 'tenant_user', adminId: '1', account: 'user' }) }
    const app = createTestApp({
      authService,
      tenantService: harness.tenantService,
      appService: harness.appService,
      appGrantService: harness.appGrantService
    })
    const token = Buffer.alloc(32, 9).toString('base64url')
    for (const endpoint of endpoints) {
      const response = await sendEndpoint(app, endpoint, token).expect(403)
      assert.equal(response.body.code, 4030)
      assert.equal(response.body.data, null)
    }
    assert.equal(harness.calls.appInsertAttempts, 0)
    assert.equal(harness.calls.grantInsertAttempts + harness.calls.grantUpdates, 0)
    assert.equal(harness.state.appAudits.length, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('rejects the four write endpoints without the configured Origin header', async () => {
    const context = await createAppContext(seedHarness())
    for (const endpoint of endpoints.filter((item) => item.method !== 'get')) {
      const response = await sendEndpoint(context.app, endpoint, context.token, 'http://evil.example')
        .expect(403)
      assert.equal(response.body.code, 4031, endpoint.path)
    }
    assert.equal(context.harness.state.appAudits.length, 0)
    assert.equal(context.harness.state.grantAudits.length, 0)
  })

  it('does not expose audit trails, grant deletion or unsupported verbs', async () => {
    const context = await createAppContext(seedHarness())
    for (const path of [
      '/api/system/app-audit-logs',
      '/api/system/apps/5/audits',
      '/api/system/tenant-app-grant-audit-logs',
      '/api/system/tenants/20/app-audits'
    ]) {
      const response = await context.get(path).expect(404)
      assert.equal(response.body.code, 4040)
    }
    const deleted = await request(context.app)
      .delete('/api/system/apps/5')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${context.token}`)
      .expect(404)
    assert.equal(deleted.body.code, 4040)
    const grantDeleted = await request(context.app)
      .delete('/api/system/tenants/20/app-grants/5')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${context.token}`)
      .expect(404)
    assert.equal(grantDeleted.body.code, 4040)
    assert.equal(context.harness.state.apps.length, 1)
    assert.equal(context.harness.state.grants.length, 1)
  })

  it('authenticates before validating parameters on both grant list endpoints', async () => {
    const context = await createAppContext(seedHarness())
    for (const path of [
      '/api/system/tenants/abc/app-grants?status=ENABLED&page=0',
      '/api/system/apps/abc/app-grants?status=ENABLED&page=0'
    ]) {
      const anonymous = await request(context.app).get(path).expect(401)
      assert.equal(anonymous.body.code, 4010, path)
    }
    const invalid = await context.get('/api/system/tenants/20/app-grants?status=ENABLED&page=0').expect(400)
    assert.equal(invalid.body.code, 4000)
    const invalidApp = await context.get('/api/system/apps/5/app-grants?status=ENABLED&page=0').expect(400)
    assert.equal(invalidApp.body.code, 4000)
    const valid = await context.get('/api/system/tenants/20/app-grants').expect(200)
    assert.equal(valid.body.data.items.length, 1)
  })

  it('never leaks stack traces, SQL or internal paths on unexpected failures', async () => {
    const harness = seedHarness()
    harness.faults.failAppAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps', { code: 'leaky', name: 'Leaky' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(response.body.message, '服务器内部错误')
    const serialized = JSON.stringify(response.body)
    for (const leak of ['stack', 'INSERT INTO', 'app_audit_logs', 'node_modules', '/src/']) {
      assert.equal(serialized.includes(leak), false, leak)
    }
  })
})
