import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness({ withTenant = false, status = 'enabled' } = {}) {
  const harness = createGroupHarness({
    initialGroups: [{ id: '1', code: 'north', name: '北方', status }],
    initialTenants: withTenant ? [{ id: '1', code: 'acme', name: 'ACME' }] : [],
    memberships: withTenant ? [{ tenantId: '1', groupId: '1' }] : []
  })
  return harness
}

describe('group status transitions', () => {
  it('disables a group without tenants, auditing the transition and refreshing updated_at', async () => {
    const context = await createGroupApp(seedHarness())
    context.harness.setNow('2026-12-20T10:00:00.000Z')
    const response = await context.post('/api/system/groups/1/status', { status: 'disabled' }).expect(200)

    assert.equal(response.body.data.status, 'disabled')
    assert.equal(response.body.data.tenantCount, 0)
    assert.equal(response.body.data.updatedAt, '2026-12-20T10:00:00.000Z')
    assert.deepEqual(context.harness.state.groupAudits[0].action, 'group_disable')
    assert.deepEqual(context.harness.state.groupAudits[0].beforeValue, { status: 'enabled' })
    assert.deepEqual(context.harness.state.groupAudits[0].afterValue, { status: 'disabled' })
  })

  it('rejects disabling a group that still has tenants with 4093 and no writes', async () => {
    const context = await createGroupApp(seedHarness({ withTenant: true }))
    const response = await context.post('/api/system/groups/1/status', { status: 'disabled' }).expect(409)
    assert.deepEqual(response.body, { code: 4093, message: '集团下仍有租户，请先解除归属', data: null })
    assert.equal(context.harness.state.groups[0].status, 'enabled')
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('is idempotent for a repeated disable: no audit, no updated_at change, real tenant count', async () => {
    const context = await createGroupApp(seedHarness({ status: 'disabled' }))
    const originalUpdatedAt = context.harness.state.groups[0].updatedAt.toISOString()
    context.harness.setNow('2026-12-20T11:00:00.000Z')

    const response = await context.post('/api/system/groups/1/status', { status: 'disabled' }).expect(200)
    assert.equal(response.body.data.status, 'disabled')
    assert.equal(response.body.data.updatedAt, originalUpdatedAt)
    assert.equal(context.harness.state.groupAudits.length, 0)
    assert.equal(context.harness.calls.groupUpdates, 0)
  })

  it('returns 4094 when a disabled group still holds memberships', async () => {
    const context = await createGroupApp(seedHarness({ withTenant: true, status: 'disabled' }))
    const response = await context.post('/api/system/groups/1/status', { status: 'disabled' }).expect(409)
    assert.equal(response.body.code, 4094)
    assert.equal(context.harness.state.groupAudits.length, 0)
    assert.equal(context.harness.calls.warns.at(-1).payload.anomaly, 'disabled_group_with_tenants')
  })

  it('enables a disabled group without tenants and audits the transition', async () => {
    const context = await createGroupApp(seedHarness({ status: 'disabled' }))
    const response = await context.post('/api/system/groups/1/status', { status: 'enabled' }).expect(200)
    assert.equal(response.body.data.status, 'enabled')
    assert.equal(response.body.data.tenantCount, 0)
    assert.equal(context.harness.state.groupAudits[0].action, 'group_enable')
    assert.deepEqual(context.harness.state.groupAudits[0].beforeValue, { status: 'disabled' })
    assert.deepEqual(context.harness.state.groupAudits[0].afterValue, { status: 'enabled' })
  })

  it('is idempotent for a repeated enable and still reports the real tenant count', async () => {
    const context = await createGroupApp(seedHarness({ withTenant: true }))
    const originalUpdatedAt = context.harness.state.groups[0].updatedAt.toISOString()
    context.harness.setNow('2026-12-20T11:00:00.000Z')

    const response = await context.post('/api/system/groups/1/status', { status: 'enabled' }).expect(200)
    assert.equal(response.body.data.tenantCount, 1)
    assert.equal(response.body.data.updatedAt, originalUpdatedAt)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('returns 4094 when enabling a disabled group that still holds memberships', async () => {
    const context = await createGroupApp(seedHarness({ withTenant: true, status: 'disabled' }))
    const response = await context.post('/api/system/groups/1/status', { status: 'enabled' }).expect(409)
    assert.equal(response.body.code, 4094)
    assert.equal(context.harness.state.groups[0].status, 'disabled')
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('locks the group and re-counts under the lock only after the existence precheck', async () => {
    const context = await createGroupApp(seedHarness({ withTenant: false }))
    await context.post('/api/system/groups/1/status', { status: 'disabled' }).expect(200)
    assert.deepEqual(context.harness.calls.events.filter((event) => !event.startsWith('group_read:')),
      ['afterDisablePrecheckBeforeGroupLock', 'group_lock:1', 'membership_count_lock:1'])
    const precheckExecutor = context.harness.calls.groupReadExecutors[0]
    assert.ok(precheckExecutor)
    assert.strictEqual(context.harness.calls.groupLockExecutors[0], precheckExecutor)
    assert.strictEqual(context.harness.calls.membershipCountLockExecutors[0], precheckExecutor)
  })

  it('skips the group lock when the precheck already finds no group', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.post('/api/system/groups/9/status', { status: 'disabled' }).expect(404)
    assert.equal(response.body.code, 4042)
    assert.deepEqual(context.harness.calls.groupLocks, [])
  })

  it('validates the status value before any read', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.post('/api/system/groups/1/status', { status: 'archived' }).expect(400)
    assert.equal(response.body.code, 4000)
    const unknownField = await context.post('/api/system/groups/1/status', {
      status: 'enabled', force: true
    }).expect(400)
    assert.ok(Array.isArray(unknownField.body.data.fieldErrors.force))
    assert.deepEqual(context.harness.calls.groupLocks, [])
  })

  it('rolls back both transition directions and timestamps when the audit insert fails', async () => {
    for (const target of ['disabled', 'enabled']) {
      const context = await createGroupApp(seedHarness({ status: target === 'disabled' ? 'enabled' : 'disabled' }))
      const beforeStatus = context.harness.state.groups[0].status
      const beforeUpdatedAt = context.harness.state.groups[0].updatedAt.toISOString()
      context.harness.setNow('2026-12-20T12:00:00.000Z')
      context.harness.faults.groupAuditFailureOnCall = 1
      const response = await context.post('/api/system/groups/1/status', { status: target }).expect(500)
      assert.equal(response.body.code, 5000)
      assert.equal(context.harness.state.groups[0].status, beforeStatus)
      assert.equal(context.harness.state.groups[0].updatedAt.toISOString(), beforeUpdatedAt)
      assert.equal(context.harness.state.groupAudits.length, 0)
    }
  })
})
