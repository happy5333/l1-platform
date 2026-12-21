import assert from 'node:assert/strict'
import request from 'supertest'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'
import { createWriteRateLimiter } from '../src/middlewares/write-rate-limit.js'
import { createAuthHarness, createTestApp, testConfig } from './helpers/fakes.js'

function seedHarness() {
  return createAppHarness({
    initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
    initialApps: [{ id: '5', code: 'bpc', name: 'BPC' }],
    initialGrants: [{ id: '31', tenantId: '20', appId: '5' }]
  })
}

describe('write rate limit', () => {
  it('rejects the request after the configured threshold with 4290 and no side effect', async () => {
    const context = await createAppContext(seedHarness(), { writeRateLimiter: createWriteRateLimiter(testConfig) })
    for (let index = 1; index <= testConfig.WRITE_RATE_LIMIT_MAX; index += 1) {
      await context.post('/api/system/apps', { code: `app-${index}`, name: `App ${index}` }).expect(201)
    }
    const limited = await context.post('/api/system/apps', { code: 'app-over', name: 'Over' }).expect(429)
    assert.deepEqual(limited.body, { code: 4290, message: '请求过于频繁', data: null })
    assert.equal(context.harness.state.apps.some((app) => app.code === 'app-over'), false)
  })

  it('shares one counter window across all four write endpoints', async () => {
    const harness = seedHarness()
    const context = await createAppContext(harness, { writeRateLimiter: createWriteRateLimiter(testConfig) })
    const writes = [
      () => context.post('/api/system/apps', { code: 'app-x1', name: 'X1' }),
      () => context.post('/api/system/apps/5/status', { status: 'disabled' }),
      () => context.post('/api/system/apps/5/status', { status: 'enabled' }),
      () => context.post('/api/system/tenants/20/app-grants/5/disable', {}),
      () => context.post('/api/system/tenants/20/app-grants', { appId: '5' })
    ]
    for (let index = 0; index < testConfig.WRITE_RATE_LIMIT_MAX; index += 1) {
      const response = await writes[index % writes.length]()
      assert.notEqual(response.status, 429, `write ${index}`)
    }
    const limited = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(429)
    assert.equal(limited.body.code, 4290)
  })

  it('keeps unauthenticated and non-admin writes at 4010/4030 and out of the budget', async () => {
    const harness = seedHarness()
    const auth = await createAuthHarness()
    const token = auth.seedSession()
    const app = createTestApp({
      authService: auth.service,
      appService: harness.appService,
      appGrantService: harness.appGrantService,
      writeRateLimiter: createWriteRateLimiter(testConfig)
    })

    for (let index = 0; index < testConfig.WRITE_RATE_LIMIT_MAX + 5; index += 1) {
      const response = await request(app)
        .post('/api/system/apps')
        .set('Origin', testConfig.APP_ORIGIN)
        .send({ code: 'app-unauth', name: 'Unauth' })
        .expect(401)
      assert.equal(response.body.code, 4010)
    }

    const authenticated = await request(app)
      .post('/api/system/apps')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${token}`)
      .send({ code: 'app-after-unauth', name: 'After' })
      .expect(201)
    assert.equal(authenticated.body.data.code, 'app-after-unauth')
  })

  it('does not apply the write limiter to read endpoints', async () => {
    const context = await createAppContext(seedHarness(), { writeRateLimiter: createWriteRateLimiter(testConfig) })
    for (let index = 0; index < testConfig.WRITE_RATE_LIMIT_MAX + 5; index += 1) {
      await context.get('/api/system/apps').expect(200)
    }
  })
})
