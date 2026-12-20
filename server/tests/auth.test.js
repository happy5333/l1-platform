import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { loginSchema } from '../src/schemas/auth.schema.js'
import { createAuthHarness, createTestApp, testConfig } from './helpers/fakes.js'

async function expectBusinessCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code)
    return true
  })
}

function login(input = {}) {
  return {
    account: 'admin',
    password: 'wrong-password',
    sourceIp: '127.0.0.1',
    ...input
  }
}

describe('authentication and shared login throttling', () => {
  it('normalizes account and preserves password boundaries', () => {
    assert.deepEqual(loginSchema.parse({ account: ' Admin ', password: ' 12345678 ' }), {
      account: 'admin',
      password: ' 12345678 '
    })
    assert.equal(loginSchema.safeParse({ account: '-a', password: '12345678' }).success, false)
    assert.equal(loginSchema.safeParse({ account: `a${'b'.repeat(63)}`, password: '1'.repeat(128) }).success, true)
    assert.equal(loginSchema.safeParse({ account: `a${'b'.repeat(64)}`, password: '12345678' }).success, false)
    assert.equal(loginSchema.safeParse({ account: 'admin', password: '1234567' }).success, false)
    assert.equal(loginSchema.safeParse({ account: 'admin', password: '1'.repeat(129) }).success, false)
    assert.equal(loginSchema.safeParse({ account: 'admin', password: '12345678', role: 'admin' }).success, false)
  })

  it('logs in, restores the current session and revokes it on logout', async () => {
    const harness = await createAuthHarness()
    const app = createTestApp({ authService: harness.service })
    const response = await request(app)
      .post('/api/auth/sessions')
      .set('Origin', testConfig.APP_ORIGIN)
      .send({ account: ' Admin ', password: 'correct-password' })
      .expect(200)

    assert.equal(response.body.data.admin.id, '1')
    assert.equal(response.body.data.admin.account, 'admin')
    assert.equal(response.body.data.absoluteExpiresAt, '2026-12-20T16:00:00.000Z')
    assert.equal('rawToken' in response.body.data, false)
    const setCookie = response.headers['set-cookie'][0]
    assert.match(setCookie, /^l1_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=28800$/)
    assert.doesNotMatch(setCookie, /Secure/)
    const cookie = setCookie.split(';')[0]

    const current = await request(app).get('/api/auth/sessions/current').set('Cookie', cookie).expect(200)
    assert.deepEqual(current.body.data, response.body.data)

    const logout = await request(app)
      .delete('/api/auth/sessions/current')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', cookie)
      .expect(200)
    assert.match(logout.headers['set-cookie'][0], /^l1_session=; Path=\/.*Max-Age=0$/)
    await request(app).get('/api/auth/sessions/current').set('Cookie', cookie).expect(401, {
      code: 4010,
      message: '请先登录',
      data: null
    })
  })

  it('uses the same failure for unknown accounts and wrong passwords without setting cookies', async () => {
    const harness = await createAuthHarness()
    const app = createTestApp({ authService: harness.service })
    for (const account of ['missing', 'admin']) {
      const response = await request(app)
        .post('/api/auth/sessions')
        .set('Origin', testConfig.APP_ORIGIN)
        .send({ account, password: 'wrong-password' })
        .expect(401)
      assert.deepEqual(response.body, { code: 4011, message: '账号或密码错误', data: null })
      assert.equal(response.headers['set-cookie'], undefined)
    }
    assert.ok(harness.calls.verifiedHashes.includes('virtual-admin-hash'))
    assert.ok(harness.calls.verifiedHashes.includes('test-admin-hash'))
    assert.equal(harness.state.sessions.length, 0)
  })

  it('returns five credential failures and throttles the sixth account+IP attempt', async () => {
    const harness = await createAuthHarness()
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expectBusinessCode(harness.service.login(login()), 4011)
    }
    await expectBusinessCode(harness.service.login(login()), 4291)
    const callsBeforeBlockedAttempt = harness.calls.verify
    await expectBusinessCode(harness.service.login(login()), 4291)
    assert.equal(harness.calls.verify, callsBeforeBlockedAttempt)
    assert.equal(harness.scope('account_ip', 'account-ip:admin|127.0.0.1').failureCount, 5)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 5)
    assert.equal(harness.state.sessions.length, 0)
  })

  it('enforces the independent IP threshold across twenty different accounts', async () => {
    const harness = await createAuthHarness({ includeAdmin: false })
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await expectBusinessCode(harness.service.login(login({ account: `user${attempt}` })), 4011)
    }
    await expectBusinessCode(harness.service.login(login({ account: 'user20' })), 4291)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 20)
  })

  it('serializes six concurrent account+IP attempts into five failures and one throttle', async () => {
    const harness = await createAuthHarness()
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => harness.service.login(login())))
    assert.equal(results.filter((result) => result.reason?.code === 4011).length, 5)
    assert.equal(results.filter((result) => result.reason?.code === 4291).length, 1)
    assert.equal(harness.scope('account_ip', 'account-ip:admin|127.0.0.1').failureCount, 5)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 5)
  })

  it('serializes twenty-one concurrent IP attempts into twenty failures and one throttle', async () => {
    const harness = await createAuthHarness({ includeAdmin: false })
    const results = await Promise.allSettled(Array.from({ length: 21 }, (_, index) => (
      harness.service.login(login({ account: `user${index}` }))
    )))
    assert.equal(results.filter((result) => result.reason?.code === 4011).length, 20)
    assert.equal(results.filter((result) => result.reason?.code === 4291).length, 1)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 20)
  })

  it('clears only account+IP on success and preserves the IP failure count', async () => {
    const harness = await createAuthHarness()
    await expectBusinessCode(harness.service.login(login()), 4011)
    await expectBusinessCode(harness.service.login(login()), 4011)
    const result = await harness.service.login(login({ password: 'correct-password' }))
    assert.equal(result.authenticated, true)
    assert.equal(harness.scope('account_ip', 'account-ip:admin|127.0.0.1'), undefined)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 2)
    assert.equal(harness.state.sessions.length, 1)
  })

  it('rolls back both scopes when the second increment fails', async () => {
    const harness = await createAuthHarness()
    harness.faults.failIncrementScope = 'account_ip'
    await assert.rejects(harness.service.login(login()), /injected increment failure/)
    assert.equal(harness.state.throttles.length, 0)
    assert.equal(harness.state.sessions.length, 0)
  })

  it('fails closed when throttle precheck storage fails', async () => {
    const harness = await createAuthHarness()
    harness.faults.failPrecheck = true
    await assert.rejects(harness.service.login(login({ password: 'correct-password' })), /storage failure/)
    assert.equal(harness.calls.verify, 0)
    assert.equal(harness.state.sessions.length, 0)
  })

  it('retries only the final transaction after deadlock without repeating password verification', async () => {
    const harness = await createAuthHarness()
    harness.faults.deadlocks = 1
    const result = await harness.service.login(login({ password: 'correct-password' }))
    assert.equal(result.authenticated, true)
    assert.equal(harness.calls.verify, 1)
    assert.equal(harness.state.sessions.length, 1)
  })

  it('does not retry or publish an unknown commit as a session', async () => {
    const harness = await createAuthHarness()
    harness.faults.commitErrors = 1
    await assert.rejects(harness.service.login(login({ password: 'correct-password' })), (error) => {
      assert.equal(error.commitResultUnknown, true)
      return true
    })
    assert.equal(harness.calls.verify, 1)
    assert.equal(harness.state.sessions.length, 0)
  })

  it('resets expired fixed windows before final adjudication', async () => {
    const harness = await createAuthHarness()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expectBusinessCode(harness.service.login(login()), 4011)
    }
    harness.setNow('2026-12-20T08:05:00.000Z')
    await expectBusinessCode(harness.service.login(login()), 4011)
    assert.equal(harness.scope('account_ip', 'account-ip:admin|127.0.0.1').failureCount, 1)
    assert.equal(harness.scope('ip', 'ip:127.0.0.1').failureCount, 1)
  })
})
