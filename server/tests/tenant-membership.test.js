import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness({ memberships = [], groups } = {}) {
  return createGroupHarness({
    initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
    initialGroups: groups ?? [
      { id: '1', code: 'g1', name: 'G1' },
      { id: '2', code: 'g2', name: 'G2' },
      { id: '3', code: 'g3', name: 'G3' },
      { id: '4', code: 'g4', name: 'G4' }
    ],
    memberships
  })
}

describe('tenant group replacement', () => {
  it('adds the requested groups in ascending identifier order and touches the tenant once', async () => {
    const context = await createGroupApp(seedHarness())
    context.harness.setNow('2026-12-20T10:00:00.000Z')

    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['3', '1'] }).expect(200)
    assert.equal(response.body.data.id, '1')
    assert.equal(response.body.data.updatedAt, '2026-12-20T10:00:00.000Z')
    assert.deepEqual(response.body.data.groups.map((group) => group.id), ['1', '3'])
    assert.deepEqual(response.body.data.groups[0], { id: '1', code: 'g1', name: 'G1', status: 'enabled' })
    assert.deepEqual(
      context.harness.state.memberships.map((membership) => membership.groupId).sort(),
      ['1', '3']
    )
    assert.equal(context.harness.calls.touches, 1)
    assert.equal(context.harness.calls.membershipWrites, 2)
    assert.deepEqual(
      context.harness.state.membershipAudits.map((audit) => [audit.action, audit.groupId]),
      [['group_membership_add', '1'], ['group_membership_add', '3']]
    )
  })

  it('diffs a replacement into removals and additions ordered by group identifier', async () => {
    const context = await createGroupApp(seedHarness({
      memberships: [{ tenantId: '1', groupId: '1' }, { tenantId: '1', groupId: '2' }]
    }))

    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['3', '2'] }).expect(200)
    assert.deepEqual(response.body.data.groups.map((group) => group.id), ['2', '3'])
    assert.deepEqual(
      context.harness.state.membershipAudits.map((audit) => [audit.groupId, audit.action]),
      [['1', 'group_membership_remove'], ['3', 'group_membership_add']]
    )
    assert.deepEqual(context.harness.state.membershipAudits[0].beforeGroupIds, ['1', '2'])
    assert.deepEqual(context.harness.state.membershipAudits[0].afterGroupIds, ['2', '3'])
    assert.equal(context.harness.state.membershipAudits[0].beforeGroupId, '1')
    assert.equal(context.harness.state.membershipAudits[0].afterGroupId, null)
    assert.equal(context.harness.state.membershipAudits[1].beforeGroupId, null)
    assert.equal(context.harness.state.membershipAudits[1].afterGroupId, '3')
  })

  it('is idempotent for an identical collection', async () => {
    const context = await createGroupApp(seedHarness({
      memberships: [{ tenantId: '1', groupId: '2' }]
    }))
    const originalUpdatedAt = context.harness.state.tenants[0].updatedAt.toISOString()
    context.harness.setNow('2026-12-20T11:00:00.000Z')

    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['2'] }).expect(200)
    assert.deepEqual(response.body.data.groups.map((group) => group.id), ['2'])
    assert.equal(response.body.data.updatedAt, originalUpdatedAt)
    assert.equal(context.harness.calls.membershipWrites, 0)
    assert.equal(context.harness.calls.touches, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('removes every membership when the collection is empty', async () => {
    const context = await createGroupApp(seedHarness({
      memberships: [{ tenantId: '1', groupId: '1' }, { tenantId: '1', groupId: '2' }]
    }))
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: [] }).expect(200)
    assert.deepEqual(response.body.data.groups, [])
    assert.equal(context.harness.state.memberships.length, 0)
    assert.deepEqual(
      context.harness.state.membershipAudits.map((audit) => audit.action),
      ['group_membership_remove', 'group_membership_remove']
    )
    assert.deepEqual(context.harness.state.membershipAudits[0].afterGroupIds, [])
  })

  it('rejects more than three groups, duplicates and malformed identifiers at the boundary', async () => {
    const context = await createGroupApp(seedHarness())
    for (const body of [
      { groupIds: ['1', '2', '3', '4'] },
      { groupIds: ['1', '1'] },
      { groupIds: ['0'] },
      { groupIds: ['abc'] },
      { groupIds: ['18446744073709551616'] },
      { groupIds: 'not-an-array' },
      {}
    ]) {
      const response = await context.put('/api/system/tenants/1/groups', body).expect(400)
      assert.equal(response.body.code, 4000)
    }
    assert.equal(context.harness.state.memberships.length, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('enforces the limit again inside the service', async () => {
    const harness = seedHarness()
    const response = await harness.membershipService
      .replaceGroups('1', ['1', '2', '3', '4'], '1')
      .then(() => null, (error) => error)
    assert.equal(response.code, 4000)
    assert.equal(harness.state.memberships.length, 0)
  })

  it('returns 4041 for a missing tenant before locking any group', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.put('/api/system/tenants/9/groups', { groupIds: ['1'] }).expect(404)
    assert.equal(response.body.code, 4041)
    assert.deepEqual(context.harness.calls.groupLocks, [])
  })

  it('returns 4042 for a missing target group without writing', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['9'] }).expect(404)
    assert.equal(response.body.code, 4042)
    assert.equal(context.harness.state.memberships.length, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('returns 4092 for a disabled target group without writing', async () => {
    const context = await createGroupApp(seedHarness({
      groups: [{ id: '1', code: 'g1', name: 'G1' }, { id: '2', code: 'g2', name: 'G2', status: 'disabled' }]
    }))
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['2'] }).expect(409)
    assert.deepEqual(response.body, { code: 4092, message: '集团已停用', data: null })
    assert.equal(context.harness.state.memberships.length, 0)
  })

  it('returns 4094 when the current collection already references a disabled group', async () => {
    const context = await createGroupApp(seedHarness({
      groups: [{ id: '1', code: 'g1', name: 'G1', status: 'disabled' }],
      memberships: [{ tenantId: '1', groupId: '1' }]
    }))
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: [] }).expect(409)
    assert.equal(response.body.code, 4094)
    assert.equal(context.harness.state.memberships.length, 1)
    assert.equal(context.harness.state.membershipAudits.length, 0)
    assert.equal(context.harness.calls.warns.at(-1).payload.anomaly, 'membership_with_disabled_group')
  })

  it('maps an unexpected membership unique-key conflict to 4094 without changing data', async () => {
    const context = await createGroupApp(seedHarness())
    const duplicate = new Error("Duplicate entry '1-1' for key 'uk_tenant_group_memberships_tenant_group'")
    duplicate.errno = 1062
    context.harness.faults.membershipInsertError = duplicate

    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['1'] }).expect(409)
    assert.equal(response.body.code, 4094)
    assert.equal(context.harness.state.memberships.length, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('rolls the whole replacement back when an audit insert fails', async () => {
    const context = await createGroupApp(seedHarness({
      memberships: [{ tenantId: '1', groupId: '1' }]
    }))
    context.harness.faults.failMembershipAudit = true
    const response = await context.put('/api/system/tenants/1/groups', { groupIds: ['2'] }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.deepEqual(context.harness.state.memberships.map((membership) => membership.groupId), ['1'])
    assert.equal(context.harness.calls.touches, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('does not change group status timestamps when memberships change', async () => {
    const context = await createGroupApp(seedHarness())
    const originalGroupUpdatedAt = context.harness.state.groups[0].updatedAt.toISOString()
    await context.put('/api/system/tenants/1/groups', { groupIds: ['1'] }).expect(200)
    assert.equal(context.harness.state.groups[0].updatedAt.toISOString(), originalGroupUpdatedAt)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('serializes concurrent replacements into a consistent final collection', async () => {
    const context = await createGroupApp(seedHarness({
      memberships: [{ tenantId: '1', groupId: '1' }]
    }))
    const responses = await Promise.all([
      context.put('/api/system/tenants/1/groups', { groupIds: ['1', '2'] }),
      context.put('/api/system/tenants/1/groups', { groupIds: ['3'] })
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    const finalIds = context.harness.state.memberships.map((membership) => membership.groupId).sort()
    assert.deepEqual(finalIds, ['3'])
    assert.equal(context.harness.state.memberships.length, 1)
  })
})
