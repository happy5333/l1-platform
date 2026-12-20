import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import {
  createAuthHarness,
  createTenantHarness,
  createTestApp,
  testConfig
} from './helpers/fakes.js'

const validBody = { code: 'new-tenant', name: 'New Tenant', remark: '' }
const endpoints = [
  { method: 'get', path: '/api/system/tenants' },
  { method: 'get', path: '/api/system/tenants/1' },
  { method: 'post', path: '/api/system/tenants', body: validBody },
  { method: 'post', path: '/api/system/tenants/1/status', body: { status: 'disabled' } }
]

function sendEndpoint(app, endpoint, cookie) {
  let operation = request(app)[endpoint.method](endpoint.path)
  if (endpoint.method !== 'get') operation = operation.set('Origin', testConfig.APP_ORIGIN).send(endpoint.body)
  if (cookie) operation = operation.set('Cookie', `l1_session=${cookie}`)
  return operation
}

async function createSecurityHarness() {
  const auth = await createAuthHarness()
  const tenants = createTenantHarness({
    initialTenants: [{ id: '1', code: 'acme', name: 'ACME', status: 'enabled' }]
  })
  const app = createTestApp({ authService: auth.service, tenantService: tenants.service })
  return { auth, tenants, app }
}

describe('session, Cookie and CSRF security', () => {
  it('rejects missing and forged credentials on every tenant operation', async () => {
    const { app, tenants } = await createSecurityHarness()
    const forged = Buffer.alloc(32, 7).toString('base64url')
    for (const cookie of [null, forged]) {
      for (const endpoint of endpoints) {
        const response = await sendEndpoint(app, endpoint, cookie).expect(401)
        assert.equal(response.body.code, 4010)
      }
    }
    assert.equal(tenants.state.tenants.length, 1)
    assert.equal(tenants.state.tenants[0].status, 'enabled')
    assert.equal(tenants.state.audits.length, 0)
  })

  it('rejects idle-expired, absolute-expired, revoked and logged-out credentials on every operation', async () => {
    const { auth, app, tenants } = await createSecurityHarness()
    const now = new Date('2026-12-20T08:00:00.000Z')
    const tokens = [
      auth.seedSession({ lastSeenAt: new Date(now.getTime() - 30 * 60 * 1000) }),
      auth.seedSession({ absoluteExpiresAt: now }),
      auth.seedSession({ revokedAt: now }),
      auth.seedSession()
    ]
    await auth.service.logout(tokens[3])

    for (const token of tokens) {
      for (const endpoint of endpoints) {
        const response = await sendEndpoint(app, endpoint, token).expect(401)
        assert.equal(response.body.code, 4010)
      }
    }
    assert.equal(tenants.state.tenants.length, 1)
    assert.equal(tenants.state.tenants[0].status, 'enabled')
    assert.equal(tenants.state.audits.length, 0)
  })

  it('rejects non-platform-admin principals without invoking writes', async () => {
    const tenants = createTenantHarness({ initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }] })
    const authService = { authenticate: async () => ({ type: 'other', adminId: '1', account: 'other' }) }
    const app = createTestApp({ authService, tenantService: tenants.service })
    const token = Buffer.alloc(32, 9).toString('base64url')
    for (const endpoint of [...endpoints, { method: 'get', path: '/api/auth/sessions/current' }]) {
      const response = await sendEndpoint(app, endpoint, token).expect(403)
      assert.equal(response.body.code, 4030)
    }
    assert.equal(tenants.state.tenants.length, 1)
    assert.equal(tenants.state.audits.length, 0)
  })

  it('refreshes idle activity without extending absolute expiry', async () => {
    const { auth, app } = await createSecurityHarness()
    const token = auth.seedSession()
    const absoluteExpiresAt = auth.state.sessions[0].absoluteExpiresAt
    auth.setNow('2026-12-20T08:01:00.000Z')
    const response = await request(app)
      .get('/api/auth/sessions/current')
      .set('Cookie', `l1_session=${token}`)
      .expect(200)
    assert.equal(response.body.data.absoluteExpiresAt, absoluteExpiresAt.toISOString())
    assert.equal(auth.state.sessions[0].lastSeenAt.toISOString(), '2026-12-20T08:01:00.000Z')
  })

  it('keeps a valid Cookie and session when persistent revocation fails', async () => {
    const { auth, app } = await createSecurityHarness()
    const token = auth.seedSession()
    auth.faults.failRevoke = true
    const failed = await request(app)
      .delete('/api/auth/sessions/current')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${token}`)
      .expect(500)
    assert.equal(failed.body.code, 5000)
    assert.equal(failed.headers['set-cookie'], undefined)
    await request(app).get('/api/auth/sessions/current').set('Cookie', `l1_session=${token}`).expect(200)

    auth.faults.failRevoke = false
    await request(app)
      .delete('/api/auth/sessions/current')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${token}`)
      .expect(200)
    await request(app).get('/api/auth/sessions/current').set('Cookie', `l1_session=${token}`).expect(401)
  })

  it('blocks missing or mismatched Origins before login hashing, tenant writes or logout', async () => {
    const { auth, app, tenants } = await createSecurityHarness()
    const token = auth.seedSession()
    for (const origin of [null, 'https://attacker.example']) {
      let loginRequest = request(app).post('/api/auth/sessions').send({ account: 'admin', password: 'correct-password' })
      if (origin) loginRequest = loginRequest.set('Origin', origin)
      await loginRequest.expect(403, { code: 4031, message: '请求来源不合法', data: null })

      let createRequest = request(app).post('/api/system/tenants').set('Cookie', `l1_session=${token}`).send(validBody)
      if (origin) createRequest = createRequest.set('Origin', origin)
      await createRequest.expect(403)

      let logoutRequest = request(app).delete('/api/auth/sessions/current').set('Cookie', `l1_session=${token}`)
      if (origin) logoutRequest = logoutRequest.set('Origin', origin)
      await logoutRequest.expect(403)
    }
    assert.equal(auth.calls.verify, 0)
    assert.equal(auth.state.sessions[0].revokedAt, null)
    assert.equal(tenants.state.tenants.length, 1)
    assert.equal(tenants.state.audits.length, 0)
  })

  it('sets and clears Secure cookies in production', async () => {
    const auth = await createAuthHarness()
    const config = { ...testConfig, NODE_ENV: 'production', APP_ORIGIN: 'https://platform.example' }
    const app = createTestApp({ authService: auth.service, config })
    const loginResponse = await request(app)
      .post('/api/auth/sessions')
      .set('Origin', config.APP_ORIGIN)
      .send({ account: 'admin', password: 'correct-password' })
      .expect(200)
    const cookie = loginResponse.headers['set-cookie'][0]
    assert.match(cookie, /; Secure$/)
    const logoutResponse = await request(app)
      .delete('/api/auth/sessions/current')
      .set('Origin', config.APP_ORIGIN)
      .set('Cookie', cookie.split(';')[0])
      .expect(200)
    assert.match(logoutResponse.headers['set-cookie'][0], /Max-Age=0; Secure$/)
  })

  it('returns stable JSON and body-size errors without exposing input', async () => {
    const { app, auth } = await createSecurityHarness()
    const malformed = await request(app)
      .post('/api/auth/sessions')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"account":')
      .expect(400)
    assert.deepEqual(malformed.body, { code: 4000, message: '请求参数错误', data: null })

    const credentials = JSON.stringify({ account: 'admin', password: 'correct-password' })
    const exactBody = `${credentials}${' '.repeat(16 * 1024 - Buffer.byteLength(credentials))}`
    assert.equal(Buffer.byteLength(exactBody), 16 * 1024)
    await request(app)
      .post('/api/auth/sessions')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Content-Type', 'application/json')
      .send(exactBody)
      .expect(200)
    assert.equal(auth.state.sessions.length, 1)
    assert.equal(auth.calls.verify, 1)

    const large = await request(app)
      .post('/api/auth/sessions')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Content-Type', 'application/json')
      .send(`${exactBody} `)
      .expect(413)
    assert.deepEqual(large.body, { code: 4000, message: '请求体过大', data: null })
    assert.equal(auth.state.sessions.length, 1)
    assert.equal(auth.calls.verify, 1)
    assert.doesNotMatch(JSON.stringify(large.body), /correct-password/)
  })

  it('derives and normalizes the client IP through the configured trusted proxy hop', async () => {
    const auth = await createAuthHarness()
    const app = createTestApp({
      authService: auth.service,
      config: { ...testConfig, TRUST_PROXY_HOPS: 1 }
    })
    await request(app)
      .post('/api/auth/sessions')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('X-Forwarded-For', '::ffff:192.0.2.1')
      .send({ account: 'admin', password: 'wrong-password' })
      .expect(401)
    assert.equal(auth.scope('ip', 'ip:192.0.2.1').failureCount, 1)
    assert.equal(auth.scope('account_ip', 'account-ip:admin|192.0.2.1').failureCount, 1)
  })

  it('normalizes mapped IPv6 addresses and rejects invalid source IPs before password verification', async () => {
    const auth = await createAuthHarness()
    const result = await auth.service.login({
      account: 'admin',
      password: 'correct-password',
      sourceIp: '::ffff:192.0.2.1'
    })
    assert.equal(result.authenticated, true)
    assert.equal(auth.scope('ip', 'ip:192.0.2.1').failureCount, 0)
    await assert.rejects(auth.service.login({ account: 'admin', password: 'correct-password', sourceIp: 'fe80::1%eth0' }))
    assert.equal(auth.calls.verify, 1)
  })
})
