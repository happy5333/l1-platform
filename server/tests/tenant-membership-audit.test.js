import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness() {
  return createGroupHarness({
    initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
    initialGroups: [
      { id: '2', code: 'g2', name: 'G2' },
      { id: '1', code: 'g1', name: 'G1' },
      { id: '3', code: 'g3', name: 'G3' }
    ],
    memberships: [{ tenantId: '1', groupId: '1' }]
  })
}

describe('tenant group membership auditing', () => {
  it('writes one audit row per difference with the operation time, actor and both collections', async () => {
    const context = await createGroupApp(seedHarness())
    context.harness.setNow('2026-12-20T10:00:00.000Z')

    await context.put('/api/system/tenants/1/groups', { groupIds: ['3', '2'] }).expect(200)

    assert.equal(context.harness.state.membershipAudits.length, 3)
    for (const audit of context.harness.state.membershipAudits) {
      assert.equal(audit.tenantId, '1')
      assert.equal(audit.actorAdminId, '1')
      assert.deepEqual(audit.beforeGroupIds, ['1'])
      assert.deepEqual(audit.afterGroupIds, ['2', '3'])
      assert.deepEqual(audit.createdAt, new Date('2026-12-20T10:00:00.000Z'))
    }
    assert.deepEqual(
      context.harness.state.membershipAudits.map((audit) => [audit.groupId, audit.action]),
      [
        ['1', 'group_membership_remove'],
        ['2', 'group_membership_add'],
        ['3', 'group_membership_add']
      ]
    )
  })

  it('records the pre-replacement and post-replacement collections in sorted string form', async () => {
    const context = await createGroupApp(seedHarness())
    await context.put('/api/system/tenants/1/groups', { groupIds: ['3'] }).expect(200)
    const audit = context.harness.state.membershipAudits.at(-1)
    assert.deepEqual(audit.beforeGroupIds, ['1'])
    assert.deepEqual(audit.afterGroupIds, ['3'])
    assert.equal(audit.beforeGroupId, null)
    assert.equal(audit.afterGroupId, '3')
  })

  it('keeps the membership audit isolated from group audits and tenant creation audits', async () => {
    const context = await createGroupApp(seedHarness())
    await context.put('/api/system/tenants/1/groups', { groupIds: ['2'] }).expect(200)
    assert.equal(context.harness.state.groupAudits.length, 0)
    assert.equal(context.harness.state.audits.length, 0)
    assert.equal(context.harness.state.membershipAudits.length, 2)
  })

  it('writes no audit when the replacement is a no-op', async () => {
    const context = await createGroupApp(seedHarness())
    await context.put('/api/system/tenants/1/groups', { groupIds: ['1'] }).expect(200)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('rolls back every difference and the tenant timestamp when the second audit fails', async () => {
    const context = await createGroupApp(seedHarness())
    const beforeUpdatedAt = context.harness.state.tenants[0].updatedAt.toISOString()
    context.harness.setNow('2026-12-20T12:00:00.000Z')
    context.harness.faults.membershipAuditFailureOnCall = 2
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['2', '3'] }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.harness.calls.membershipAuditAttempts, 2)
    assert.equal(context.harness.calls.membershipAuditSuccesses, 1)
    assert.deepEqual(context.harness.state.memberships.map((membership) => membership.groupId), ['1'])
    assert.equal(context.harness.state.membershipAudits.length, 0)
    assert.equal(context.harness.state.tenants[0].updatedAt.toISOString(), beforeUpdatedAt)
    assert.equal(context.harness.calls.touches, 0)
  })
})
