import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'
import { createAppAuditRepository } from '../src/repositories/app-audit.repository.js'
import { createTenantAppGrantAuditRepository } from '../src/repositories/tenant-app-grant-audit.repository.js'

function seed() {
  return createAppHarness({
    initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
    initialApps: [{ id: '5', code: 'bpc', name: 'BPC' }],
    initialGrants: [{ id: '31', tenantId: '20', appId: '5' }]
  })
}

describe('app audit trail', () => {
  it('records the full transition sequence with actor, both identifiers and UTC ISO timestamps', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    harness.setNow('2026-12-21T03:00:00.000Z')

    await context.post('/api/system/apps', { code: 'erp', name: 'ERP', remark: '不应进入审计' }).expect(201)
    await context.post('/api/system/apps/5/status', { status: 'disabled' }).expect(200)
    await context.post('/api/system/apps/5/status', { status: 'enabled' }).expect(200)
    await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)
    await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(200)

    assert.deepEqual(harness.state.appAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus, audit.actorAdminId
    ]), [
      ['app_create', null, 'enabled', '1'],
      ['app_disable', 'enabled', 'disabled', '1'],
      ['app_enable', 'disabled', 'enabled', '1']
    ])
    assert.deepEqual(harness.state.grantAudits.map((audit) => [
      audit.action, audit.beforeStatus, audit.afterStatus, audit.tenantId, audit.appId, audit.actorAdminId
    ]), [
      ['grant_disable', 'enabled', 'disabled', '20', '5', '1'],
      ['grant_restore', 'disabled', 'enabled', '20', '5', '1']
    ])
    for (const audit of [...harness.state.appAudits, ...harness.state.grantAudits]) {
      assert.match(audit.createdAt.toISOString(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
      assert.equal(JSON.stringify(audit).includes('不应进入审计'), false)
    }
  })

  it('writes no audit row for idempotent or rejected requests', async () => {
    const harness = seed()
    const context = await createAppContext(harness)
    await context.post('/api/system/apps/5/status', { status: 'enabled' }).expect(200)
    await context.post('/api/system/tenants/20/app-grants', { appId: '5' }).expect(200)
    await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)
    await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(200)
    await context.post('/api/system/tenants/20/app-grants', { appId: '99' }).expect(404)
    await context.post('/api/system/apps', { code: 'BAD', name: 'bad' }).expect(400)

    assert.equal(harness.state.appAudits.length, 0)
    assert.equal(harness.state.grantAudits.length, 1)
    assert.equal(harness.state.grantAudits[0].action, 'grant_disable')
  })

  it('writes no audit row when the business write is rolled back', async () => {
    const harness = seed()
    harness.faults.failGrantAudit = true
    const context = await createAppContext(harness)
    await context.post('/api/system/tenants/20/app-grants/5/disable', {}).expect(500)
    assert.equal(harness.state.grantAudits.length, 0)

    harness.faults.failGrantAudit = false
    harness.faults.failAppAudit = true
    await context.post('/api/system/apps', { code: 'erp', name: 'ERP' }).expect(500)
    assert.equal(harness.state.appAudits.length, 0)
    assert.equal(harness.state.apps.length, 1)
  })

  it('exposes append-only audit repositories without update or delete methods', () => {
    const pool = { execute: async () => [[], []] }
    for (const repository of [createAppAuditRepository(pool), createTenantAppGrantAuditRepository(pool)]) {
      assert.equal(typeof repository.insert, 'function')
      for (const method of Object.keys(repository)) {
        assert.ok(['insert', 'listForApp', 'listForGrant'].includes(method), method)
      }
      for (const forbidden of ['update', 'delete', 'updateStatus', 'remove']) {
        assert.equal(typeof repository[forbidden], 'undefined', forbidden)
      }
    }
  })
})
