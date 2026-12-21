import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness({ groups } = {}) {
  return createGroupHarness({
    initialGroups: groups ?? [
      { id: '1', code: 'g1', name: 'G1' },
      { id: '2', code: 'g2', name: 'G2' },
      { id: '3', code: 'g3', name: 'G3' }
    ]
  })
}

describe('tenant creation with initial groups', () => {
  it('creates a tenant without groups and stores an empty snapshot next to the single create audit', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.post('/api/system/tenants', { code: 'acme', name: 'ACME' }).expect(201)

    assert.deepEqual(response.body.data.groups, [])
    assert.equal(context.harness.state.audits.length, 1)
    assert.equal(context.harness.state.audits[0].action, 'create')
    assert.equal(context.harness.state.membershipAudits.length, 0)
    assert.deepEqual(context.harness.state.snapshots.map((snapshot) => snapshot.initialGroupIds), [[]])
    assert.equal(context.harness.state.snapshots[0].tenantAuditLogId, context.harness.state.audits[0].id)
  })

  it('writes the initial memberships in ascending order with one create audit and a matching snapshot', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.post('/api/system/tenants', {
      code: 'acme',
      name: 'ACME',
      groupIds: ['3', '1']
    }).expect(201)

    assert.deepEqual(response.body.data.groups.map((group) => group.id), ['1', '3'])
    assert.deepEqual(context.harness.state.memberships.map((membership) => membership.groupId).sort(), ['1', '3'])
    assert.equal(context.harness.calls.membershipWrites, 2)
    assert.deepEqual(context.harness.calls.groupLocks, ['1', '3'])
    assert.equal(context.harness.state.audits.length, 1)
    assert.equal(context.harness.state.membershipAudits.length, 0)
    assert.deepEqual(context.harness.state.snapshots[0].initialGroupIds, ['1', '3'])
  })

  it('accepts exactly the maximum of three initial groups', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.post('/api/system/tenants', {
      code: 'acme',
      name: 'ACME',
      groupIds: ['1', '2', '3']
    }).expect(201)
    assert.equal(response.body.data.groups.length, 3)
    assert.deepEqual(context.harness.state.snapshots[0].initialGroupIds, ['1', '2', '3'])
  })

  it('rejects four initial groups, duplicates and malformed identifiers before any write', async () => {
    const context = await createGroupApp(seedHarness())
    for (const groupIds of [['1', '2', '3', '4'], ['1', '1'], ['0'], ['x']]) {
      const response = await context.post('/api/system/tenants', {
        code: 'acme', name: 'ACME', groupIds
      }).expect(400)
      assert.equal(response.body.code, 4000)
    }
    assert.equal(context.harness.state.tenants.length, 0)
    assert.equal(context.harness.state.audits.length, 0)
    assert.equal(context.harness.state.snapshots.length, 0)
  })

  it('rolls the tenant back when an initial group is missing or disabled', async () => {
    const missing = await createGroupApp(seedHarness())
    const missingResponse = await missing.post('/api/system/tenants', {
      code: 'acme', name: 'ACME', groupIds: ['9']
    }).expect(404)
    assert.equal(missingResponse.body.code, 4042)
    assert.equal(missing.harness.state.tenants.length, 0)
    assert.equal(missing.harness.state.audits.length, 0)
    assert.equal(missing.harness.state.snapshots.length, 0)

    const disabled = await createGroupApp(seedHarness({
      groups: [{ id: '1', code: 'g1', name: 'G1' }, { id: '2', code: 'g2', name: 'G2', status: 'disabled' }]
    }))
    const disabledResponse = await disabled.post('/api/system/tenants', {
      code: 'acme', name: 'ACME', groupIds: ['1', '2']
    }).expect(409)
    assert.equal(disabledResponse.body.code, 4092)
    assert.equal(disabled.harness.state.tenants.length, 0)
    assert.equal(disabled.harness.state.memberships.length, 0)
  })

  it('rolls back the tenant, memberships and create audit when the snapshot fails', async () => {
    const context = await createGroupApp(seedHarness())
    context.harness.faults.snapshotFailureOnCall = 1
    const response = await context.post('/api/system/tenants', {
      code: 'acme', name: 'ACME', groupIds: ['1']
    }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.harness.state.tenants.length, 0)
    assert.equal(context.harness.state.memberships.length, 0)
    assert.equal(context.harness.state.audits.length, 0)
    assert.equal(context.harness.state.snapshots.length, 0)
  })

  it('keeps the tenant detail consistent right after creation with groups', async () => {
    const context = await createGroupApp(seedHarness())
    await context.post('/api/system/tenants', { code: 'acme', name: 'ACME', groupIds: ['2'] }).expect(201)
    const detail = await context.get('/api/system/tenants/1').expect(200)
    assert.deepEqual(detail.body.data.groups, [{ id: '2', code: 'g2', name: 'G2', status: 'enabled' }])
  })
})
