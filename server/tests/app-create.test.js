import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

describe('app create', () => {
  it('creates an enabled app with trimmed fields and one app_create audit', async () => {
    const harness = createAppHarness()
    const context = await createAppContext(harness)
    const response = await context
      .post('/api/system/apps', { code: 'l2-console', name: ' L2 控制台 ', remark: ' 可选备注 ' })
      .expect(201)

    assert.equal(response.body.code, 0)
    assert.deepEqual(Object.keys(response.body.data), [
      'id', 'code', 'name', 'status', 'remark', 'createdAt', 'updatedAt'
    ])
    assert.equal(response.body.data.code, 'l2-console')
    assert.equal(response.body.data.name, 'L2 控制台')
    assert.equal(response.body.data.remark, '可选备注')
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(response.body.data.createdAt, response.body.data.updatedAt)
    assert.deepEqual(harness.state.appAudits, [{
      id: '1',
      appId: response.body.data.id,
      actorAdminId: '1',
      action: 'app_create',
      beforeStatus: null,
      afterStatus: 'enabled',
      createdAt: harness.state.appAudits[0].createdAt
    }])
    assert.equal(harness.state.apps.length, 1)
  })

  it('defaults remark to an empty string and accepts same name with another code', async () => {
    const context = await createAppContext(createAppHarness())
    const first = await context.post('/api/system/apps', { code: 'bpc', name: '同名' }).expect(201)
    const second = await context.post('/api/system/apps', { code: 'bpc-l2', name: '同名' }).expect(201)
    assert.equal(first.body.data.remark, '')
    assert.equal(second.body.data.name, '同名')
    assert.notEqual(first.body.data.id, second.body.data.id)
  })

  it('accepts the 2 and 32 character code boundaries without silent normalisation', async () => {
    const context = await createAppContext(createAppHarness())
    const min = 'ab'
    const max = `a${'b'.repeat(30)}z`
    assert.equal(max.length, 32)
    assert.equal((await context.post('/api/system/apps', { code: min, name: 'min' }).expect(201)).body.data.code, min)
    assert.equal((await context.post('/api/system/apps', { code: max, name: 'max' }).expect(201)).body.data.code, max)
  })

  it('rejects invalid codes, names, remarks, readonly and unknown fields with 4000 and no writes', async () => {
    const harness = createAppHarness()
    const context = await createAppContext(harness)
    const bodies = [
      { code: 'BPC', name: 'x' },
      { code: '1app', name: 'x' },
      { code: '-app', name: 'x' },
      { code: 'app-', name: 'x' },
      { code: 'app_test', name: 'x' },
      { code: 'a', name: 'x' },
      { code: `a${'b'.repeat(32)}`, name: 'x' },
      { code: 'ok-code' },
      { code: 'ok-code', name: '   ' },
      { code: 'ok-code', name: 'n'.repeat(101) },
      { code: 'ok-code', name: 'x', remark: 'r'.repeat(501) },
      { code: 'ok-code', name: 'x', status: 'enabled' },
      { code: 'ok-code', name: 'x', id: '1' },
      { code: 'ok-code', name: 'x', createdAt: '2026-12-21T00:00:00.000Z' },
      { code: 'ok-code', name: 'x', updatedAt: '2026-12-21T00:00:00.000Z' },
      { code: 'ok-code', name: 'x', actorAdminId: '1' },
      { code: 'ok-code', name: 'x', unknown: true }
    ]
    for (const body of bodies) {
      const response = await context.post('/api/system/apps', body).expect(400)
      assert.equal(response.body.code, 4000, JSON.stringify(body))
      assert.ok(Object.keys(response.body.data).length > 0, JSON.stringify(body))
    }
    assert.equal(harness.calls.appInsertAttempts, 0)
    assert.equal(harness.state.apps.length, 0)
    assert.equal(harness.state.appAudits.length, 0)
  })

  it('maps only the uk_apps_code unique conflict to 4095', async () => {
    const harness = createAppHarness({ initialApps: [{ id: '7', code: 'bpc', name: 'BPC' }] })
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps', { code: 'bpc', name: '另一个' }).expect(409)
    assert.equal(response.body.code, 4095)
    assert.equal(response.body.data, null)
    assert.equal(harness.state.apps.length, 1)
    assert.equal(harness.state.appAudits.length, 0)
  })

  it('returns 5000 and rolls back the app when the audit insert fails', async () => {
    const harness = createAppHarness()
    harness.faults.failAppAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps', { code: 'bpc', name: 'BPC' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(harness.state.apps.length, 0)
    assert.equal(harness.state.appAudits.length, 0)
  })

  it('does not treat unrelated database failures as a business conflict', async () => {
    const harness = createAppHarness()
    const error = new Error('connection lost')
    error.errno = 2013
    harness.faults.failAppInsert = true
    harness.faults.appInsertError = error
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps', { code: 'bpc', name: 'BPC' }).expect(500)
    assert.equal(response.body.code, 5000)
  })
})
