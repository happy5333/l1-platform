import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

describe('app status transitions', () => {
  it('disables and re-enables an app, writing one audit per real transition', async () => {
    const harness = createAppHarness({ initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }] })
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T08:30:00.000Z')

    const disabled = await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(200)
    assert.equal(disabled.body.data.status, 'disabled')
    assert.notEqual(disabled.body.data.updatedAt, disabled.body.data.createdAt)

    harness.setNow('2026-12-21T09:30:00.000Z')
    const enabled = await context.post('/api/system/apps/1/status', { status: 'enabled' }).expect(200)
    assert.equal(enabled.body.data.status, 'enabled')

    assert.deepEqual(harness.state.appAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus, audit.actorAdminId
    ]), [
      ['app_disable', 'enabled', 'disabled', '1'],
      ['app_enable', 'disabled', 'enabled', '1']
    ])
  })

  it('treats the same target status as an idempotent success without writes or audits', async () => {
    const harness = createAppHarness({
      initialApps: [{ id: '1', code: 'bpc', name: 'BPC', createdAt: '2026-12-21T08:00:00.000Z' }]
    })
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T10:00:00.000Z')

    const response = await context.post('/api/system/apps/1/status', { status: 'enabled' }).expect(200)
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(response.body.data.updatedAt, '2026-12-21T08:00:00.000Z')
    assert.equal(harness.calls.appUpdates, 0)
    assert.equal(harness.state.appAudits.length, 0)

    await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(200)
    const repeated = await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(200)
    assert.equal(repeated.body.data.status, 'disabled')
    assert.equal(harness.calls.appUpdates, 1)
    assert.equal(harness.state.appAudits.length, 1)
  })

  it('runs the precheck, the correlation hook and the app row lock in order', async () => {
    const harness = createAppHarness({ initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }] })
    const context = await createAppContext(harness)
    await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(200)

    assert.deepEqual(harness.calls.events, [
      'afterAppStatusPrecheckBeforeAppLock',
      'app_lock:1'
    ])
    assert.deepEqual(harness.calls.appPrecheckReads, ['1'])
    assert.deepEqual(harness.calls.appLockReads, ['1'])
  })

  it('returns 4043 for a missing app and never creates audit rows', async () => {
    const harness = createAppHarness()
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps/9/status', { status: 'disabled' }).expect(404)
    assert.equal(response.body.code, 4043)
    assert.equal(harness.state.appAudits.length, 0)
  })

  it('rejects invalid status values, unknown fields and malformed ids with 4000', async () => {
    const harness = createAppHarness({ initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }] })
    const context = await createAppContext(harness)
    for (const body of [
      { status: 'ENABLED' },
      { status: 'enabled ' },
      { status: '' },
      {},
      { status: 'enabled', remark: 'x' },
      { status: 'enabled', actorAdminId: '1' }
    ]) {
      const response = await context.post('/api/system/apps/1/status', body).expect(400)
      assert.equal(response.body.code, 4000, JSON.stringify(body))
    }
    assert.equal((await context.post('/api/system/apps/01/status', { status: 'disabled' }).expect(400)).body.code, 4000)
    assert.equal(harness.calls.appLockReads.length, 0)
  })

  it('rolls back the status change when the audit insert fails', async () => {
    const harness = createAppHarness({ initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }] })
    harness.faults.failAppAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(harness.state.apps[0].status, 'enabled')
    assert.equal(harness.state.apps[0].updatedAt.toISOString(), '2026-12-21T08:00:00.000Z')
    assert.equal(harness.state.appAudits.length, 0)
  })

  it('does not cascade app status changes into existing grants', async () => {
    const harness = createAppHarness({
      initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }],
      initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
      initialGrants: [{ tenantId: '20', appId: '1' }]
    })
    const context = await createAppContext(harness)
    await context.post('/api/system/apps/1/status', { status: 'disabled' }).expect(200)

    assert.equal(harness.state.grants[0].status, 'enabled')
    assert.equal(harness.state.grants[0].updatedAt.toISOString(), '2026-12-21T08:00:00.000Z')
    assert.equal(harness.state.grantAudits.length, 0)
    const list = await context.get('/api/system/tenants/20/app-grants').expect(200)
    assert.equal(list.body.data.items[0].currentEffective, false)
    assert.equal(list.body.data.items[0].status, 'enabled')
  })
})
