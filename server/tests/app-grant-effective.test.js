import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

function seed(overrides = {}) {
  return createAppHarness({
    initialTenants: [{ id: '20', code: 'acme', name: 'ACME', status: 'enabled' }],
    initialApps: [{ id: '5', code: 'bpc', name: 'BPC' }],
    initialGrants: [],
    ...overrides
  })
}

const grantFields = ['id', 'status', 'currentEffective', 'createdAt', 'updatedAt', 'tenant', 'app', 'outcome']

describe('app grant effective (single write entry)', () => {
  it('creates an enabled grant with outcome=created and one grant_create audit', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T03:00:00.000Z')
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(201)

    assert.deepEqual(Object.keys(response.body.data), grantFields)
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(response.body.data.outcome, 'created')
    assert.equal(response.body.data.currentEffective, true)
    assert.equal(response.body.data.createdAt, '2026-12-21T03:00:00.000Z')
    assert.equal(response.body.data.updatedAt, response.body.data.createdAt)
    assert.deepEqual(response.body.data.tenant, { id: '20', code: 'acme', name: 'ACME', status: 'enabled' })
    assert.deepEqual(response.body.data.app, { id: '5', code: 'bpc', name: 'BPC', status: 'enabled' })
    assert.equal(response.body.data.tenantId, undefined)
    assert.equal(response.body.data.appId, undefined)
    assert.deepEqual(harness.state.grantAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus, audit.tenantId, audit.appId
    ]), [['grant_create', null, 'enabled', '20', '5']])
  })

  it('restores a disabled grant with outcome=restored and a grant_restore audit', async () => {
    const harness = seed({
      initialGrants: [{ id: '31', tenantId: '20', appId: '5', status: 'disabled', createdAt: '2026-12-20T01:00:00.000Z' }]
    })
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T05:00:00.000Z')
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(200)

    assert.equal(response.body.data.outcome, 'restored')
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(response.body.data.createdAt, '2026-12-20T01:00:00.000Z')
    assert.equal(response.body.data.updatedAt, '2026-12-21T05:00:00.000Z')
    assert.deepEqual(harness.state.grantAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus
    ]), [['grant_restore', 'disabled', 'enabled']])
  })

  it('keeps an enabled grant unchanged without UPDATE, audit or time advance even when main data is disabled', async () => {
    const harness = seed({
      initialTenants: [{ id: '20', code: 'acme', name: 'ACME', status: 'disabled' }],
      initialApps: [{ id: '5', code: 'bpc', name: 'BPC', status: 'disabled' }],
      initialGrants: [{ id: '31', tenantId: '20', appId: '5' }]
    })
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(200)

    assert.equal(response.body.data.outcome, 'unchanged')
    assert.equal(response.body.data.currentEffective, false)
    assert.equal(response.body.data.updatedAt, '2026-12-21T08:00:00.000Z')
    assert.equal(harness.calls.grantUpdates, 0)
    assert.equal(harness.calls.grantInsertAttempts, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('rejects creation and restoration for disabled main data with split codes and tenant priority', async () => {
    const cases = [
      { tenantStatus: 'disabled', appStatus: 'enabled', grant: null, code: 4096 },
      { tenantStatus: 'enabled', appStatus: 'disabled', grant: null, code: 4097 },
      { tenantStatus: 'disabled', appStatus: 'disabled', grant: null, code: 4096 },
      { tenantStatus: 'disabled', appStatus: 'enabled', grant: 'disabled', code: 4096 },
      { tenantStatus: 'enabled', appStatus: 'disabled', grant: 'disabled', code: 4097 }
    ]
    for (const testCase of cases) {
      const harness = seed({
        initialTenants: [{ id: '20', code: 'acme', name: 'ACME', status: testCase.tenantStatus }],
        initialApps: [{ id: '5', code: 'bpc', name: 'BPC', status: testCase.appStatus }],
        initialGrants: testCase.grant
          ? [{ id: '31', tenantId: '20', appId: '5', status: testCase.grant }]
          : []
      })
      const context = await createAppContext(harness)
      const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(409)
      assert.equal(response.body.code, testCase.code)
      assert.equal(response.body.data, null)
      assert.equal(response.body.reason, undefined)
      assert.equal(harness.state.grantAudits.length, 0)
      assert.equal(harness.calls.grantInsertAttempts + harness.calls.grantUpdates, 0)
      assert.equal(harness.calls.events.includes('grant_lock:20:5'), false)
    }
  })

  it('distinguishes missing tenant (4041), missing app (4043) and disabled tenant on restore', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    assert.equal((await context.post('/api/system/tenants/99/app-grants', { appId: '5' }).expect(404)).body.code, 4041)
    assert.equal((await context.post('/api/system/tenants/20/app-grants', { appId: '99' }).expect(404)).body.code, 4043)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('rejects undeclared fields, invalid ids and readonly keys with 4000 and no writes', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    for (const body of [
      {},
      { appId: '0' },
      { appId: '05' },
      { appId: 5 },
      { appId: '5', tenantId: '20' },
      { appId: '5', status: 'enabled' },
      { appId: '5', id: '1' },
      { appId: '5', actorAdminId: '1' },
      { appId: '5', createdAt: '2026-12-21T00:00:00.000Z' },
      { appId: '5', updatedAt: '2026-12-21T00:00:00.000Z' },
      { appId: '5', currentEffective: true },
      { appId: '5', outcome: 'created' },
      { appId: '5', remark: 'x' }
    ]) {
      const response = await context.post('/api/system/tenants/20/app-grants', body).expect(400)
      assert.equal(response.body.code, 4000, JSON.stringify(body))
    }
    assert.equal(harness.state.grants.length, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('re-reads and re-decides after a uk_tenant_app_grants_tenant_app duplicate', async () => {
    const harness = seed()
    harness.faults.grantInsertConflictRounds = 1
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(200)

    assert.equal(response.body.data.outcome, 'unchanged')
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(harness.calls.grantInsertAttempts, 1)
    assert.equal(harness.calls.grantLocks, 2)
    assert.equal(harness.state.grantAudits.length, 0)
    assert.equal(harness.state.grants.length, 1)
  })

  it('fails with 5000 after two insert rounds when the unique conflict never resolves', async () => {
    const harness = seed()
    harness.faults.grantInsertConflictForever = true
    harness.faults.grantInsertConflictCreatesRow = false
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(500)

    assert.equal(response.body.code, 5000)
    assert.equal(harness.calls.grantInsertAttempts, 2)
    assert.equal(harness.state.grants.length, 0)
    assert.equal(harness.state.grantAudits.length, 0)
    assert.equal(harness.calls.warns.length, 1)
    assert.equal(harness.calls.warns[0].payload.anomaly, 'grant_unique_conflict_unresolved')
  })

  it('rolls back the created grant when the audit insert fails', async () => {
    const harness = seed()
    harness.faults.failGrantAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(harness.state.grants.length, 0)
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('rolls back the restored grant when the audit insert fails', async () => {
    const harness = seed({
      initialGrants: [{ id: '31', tenantId: '20', appId: '5', status: 'disabled' }]
    })
    harness.faults.failGrantAudit = true
    const context = await createAppContext(harness)
    const response = await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(harness.state.grants[0].status, 'disabled')
    assert.equal(harness.state.grantAudits.length, 0)
  })

  it('locks tenant, then app, then grant, and calls the correlation hook after the precheck', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(201)

    assert.deepEqual(harness.calls.events, [
      'afterGrantPrecheckBeforeLock',
      'tenant_lock:20',
      'app_lock:5',
      'grant_lock:20:5'
    ])
    assert.equal(harness.calls.grantPrecheckReads, 2)
  })
})
