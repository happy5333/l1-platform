import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

function seed({ tenantStatus = 'enabled', appStatus = 'enabled', grants = [] } = {}) {
  return createAppHarness({
    initialTenants: [{ id: '20', code: 'acme', name: 'ACME', status: tenantStatus }],
    initialApps: [{ id: '5', code: 'bpc', name: 'BPC', status: appStatus }],
    initialGrants: grants
  })
}

describe('app grant disable', () => {
  it('disables an enabled grant, writes one grant_disable audit and keeps created_at', async () => {
    const harness = seed({ grants: [{ id: '31', tenantId: '20', appId: '5', createdAt: '2026-12-20T01:00:00.000Z' }] })
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T06:00:00.000Z')
    const response = await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)

    assert.equal(response.body.data.status, 'disabled')
    assert.equal(response.body.data.currentEffective, false)
    assert.equal(response.body.data.outcome, undefined)
    assert.equal(response.body.data.createdAt, '2026-12-20T01:00:00.000Z')
    assert.equal(response.body.data.updatedAt, '2026-12-21T06:00:00.000Z')
    assert.deepEqual(harness.state.grantAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus, audit.tenantId, audit.appId
    ]), [['grant_disable', 'enabled', 'disabled', '20', '5']])
  })

  it('treats a repeated disable as an idempotent success without UPDATE, audit or time advance', async () => {
    const harness = seed({ grants: [{ id: '31', tenantId: '20', appId: '5', status: 'disabled' }] })
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)

    assert.equal(response.body.data.status, 'disabled')
    assert.equal(response.body.data.updatedAt, '2026-12-21T08:00:00.000Z')
    assert.equal(harness.calls.grantUpdates, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('returns 4044 for a missing grant and never creates a disabled record', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(404)
    assert.equal(response.body.code, 4044)
    assert.equal(response.body.data, null)
    assert.equal(harness.state.grants.length, 0)
    assert.equal(harness.calls.grantInsertAttempts, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('checks tenant (4041) and app (4043) existence before the grant (4044)', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    assert.equal((await context.post('/api/system/tenants/99/app-grants/5/disable', {}).expect(404)).body.code, 4041)
    assert.equal((await context.post('/api/system/tenants/20/app-grants/99/disable', {}).expect(404)).body.code, 4043)
    assert.equal((await context.post('/api/system/tenants/99/app-grants/99/disable', {}).expect(404)).body.code, 4041)
  })

  it('still disables a grant while the tenant or the app is disabled', async () => {
    for (const statuses of [{ tenantStatus: 'disabled' }, { appStatus: 'disabled' }]) {
      const harness = seed({ ...statuses, grants: [{ id: '31', tenantId: '20', appId: '5' }] })
      const context = await createAppContext(harness)
      const response = await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)
      assert.equal(response.body.data.status, 'disabled')
      assert.equal(harness.state.grantAudits.length, 1)
    }
  })

  it('rejects any request body field and malformed ids with 4000', async () => {
    const harness = seed({ grants: [{ id: '31', tenantId: '20', appId: '5' }] })
    const context = await createAppContext(harness)
    for (const body of [{ status: 'disabled' }, { tenantId: '20' }, { appId: '5' }, { reason: 'x' }]) {
      const response = await context.post('/api/system/tenants/20/app-grants/5/disable', body).expect(400)
      assert.equal(response.body.code, 4000, JSON.stringify(body))
    }
    const badAppId = await context.post('/api/system/tenants/20/app-grants/05/disable', {}).expect(400)
    assert.equal(badAppId.body.code, 4000)
    assert.equal(harness.calls.grantUpdates, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('rolls back the status change when the audit insert fails', async () => {
    const harness = seed({ grants: [{ id: '31', tenantId: '20', appId: '5' }] })
    harness.faults.failGrantAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(harness.state.grants[0].status, 'enabled')
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('shares the tenant → app → grant lock order with the effective entry', async () => {
    const harness = seed({ grants: [{ id: '31', tenantId: '20', appId: '5' }] })
    const context = await createAppContext(harness)
    await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)
    assert.deepEqual(harness.calls.events, [
      'afterGrantPrecheckBeforeLock',
      'tenant_lock:20',
      'app_lock:5',
      'grant_lock:20:5'
    ])
  })
})
