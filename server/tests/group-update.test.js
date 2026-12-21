import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness() {
  return createGroupHarness({
    initialGroups: [{ id: '1', code: 'north', name: '北方', remark: '旧备注' }],
    initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
    memberships: [{ tenantId: '1', groupId: '1' }]
  })
}

describe('group editing', () => {
  it('audits only the changed fields when name and remark both change', async () => {
    const context = await createGroupApp(seedHarness())
    context.harness.setNow('2026-12-20T10:00:00.000Z')
    const response = await context.put('/api/system/groups/1', {
      name: ' 北方大区 ',
      remark: ' 新备注 '
    }).expect(200)

    assert.equal(response.body.data.name, '北方大区')
    assert.equal(response.body.data.remark, '新备注')
    assert.equal(response.body.data.updatedAt, '2026-12-20T10:00:00.000Z')
    assert.equal(response.body.data.tenantCount, 1)
    assert.deepEqual(context.harness.state.groupAudits, [{
      id: '1',
      groupId: '1',
      actorAdminId: '1',
      action: 'group_update',
      beforeValue: { name: '北方', remark: '旧备注' },
      afterValue: { name: '北方大区', remark: '新备注' },
      createdAt: new Date('2026-12-20T10:00:00.000Z')
    }])
  })

  it('audits a name-only change when the remark stays unchanged', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.put('/api/system/groups/1', { name: '北方二区', remark: '旧备注' }).expect(200)
    assert.equal(response.body.data.remark, '旧备注')
    assert.deepEqual(context.harness.state.groupAudits[0].beforeValue, { name: '北方' })
    assert.deepEqual(context.harness.state.groupAudits[0].afterValue, { name: '北方二区' })
  })

  it('treats an omitted remark as an empty string replacement', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.put('/api/system/groups/1', { name: '北方' }).expect(200)
    assert.equal(response.body.data.remark, '')
    assert.deepEqual(context.harness.state.groupAudits[0].beforeValue, { remark: '旧备注' })
    assert.deepEqual(context.harness.state.groupAudits[0].afterValue, { remark: '' })
  })

  it('audits a remark-only change', async () => {
    const context = await createGroupApp(seedHarness())
    await context.put('/api/system/groups/1', { name: '北方', remark: '新备注' }).expect(200)
    assert.deepEqual(context.harness.state.groupAudits[0].beforeValue, { remark: '旧备注' })
    assert.deepEqual(context.harness.state.groupAudits[0].afterValue, { remark: '新备注' })
  })

  it('is idempotent: no write, no audit and no updated_at change, but a real tenant count', async () => {
    const context = await createGroupApp(seedHarness())
    const originalUpdatedAt = context.harness.state.groups[0].updatedAt.toISOString()
    context.harness.setNow('2026-12-20T11:00:00.000Z')

    const response = await context.put('/api/system/groups/1', {
      name: ' 北方 ',
      remark: '旧备注'
    }).expect(200)

    assert.equal(context.harness.calls.groupUpdates, 0)
    assert.equal(context.harness.state.groupAudits.length, 0)
    assert.equal(context.harness.state.groups[0].updatedAt.toISOString(), originalUpdatedAt)
    assert.equal(response.body.data.updatedAt, originalUpdatedAt)
    assert.equal(response.body.data.tenantCount, 1)
  })

  it('keeps disabled groups editable and rejects code or status in the body', async () => {
    const harness = seedHarness()
    harness.state.groups[0].status = 'disabled'
    const context = await createGroupApp(harness)

    const updated = await context.put('/api/system/groups/1', { name: '北方三区' }).expect(200)
    assert.equal(updated.body.data.status, 'disabled')
    assert.equal(updated.body.data.name, '北方三区')

    const codeRejected = await context.put('/api/system/groups/1', { name: 'x', code: 'other' }).expect(400)
    assert.ok(Array.isArray(codeRejected.body.data.fieldErrors.code))
    const statusRejected = await context.put('/api/system/groups/1', { name: 'x', status: 'enabled' }).expect(400)
    assert.ok(Array.isArray(statusRejected.body.data.fieldErrors.status))
    assert.equal(context.harness.state.groupAudits.length, 1)
  })

  it('rejects an empty name and returns 4042 for a missing group', async () => {
    const context = await createGroupApp(seedHarness())
    const blank = await context.put('/api/system/groups/1', { name: '   ' }).expect(400)
    assert.equal(blank.body.code, 4000)
    const missing = await context.put('/api/system/groups/9', { name: '北方', remark: '' }).expect(404)
    assert.equal(missing.body.code, 4042)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('rolls back the field update when the audit insert fails', async () => {
    const context = await createGroupApp(seedHarness())
    const before = { ...context.harness.state.groups[0] }
    context.harness.setNow('2026-12-20T12:00:00.000Z')
    context.harness.faults.groupAuditFailureOnCall = 1
    const response = await context.put('/api/system/groups/1', { name: '北方大区', remark: 'changed' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.harness.state.groups[0].name, before.name)
    assert.equal(context.harness.state.groups[0].remark, before.remark)
    assert.equal(context.harness.state.groups[0].updatedAt.toISOString(), before.updatedAt.toISOString())
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('serializes concurrent identical edits into one audit and one update', async () => {
    const context = await createGroupApp(seedHarness())
    const responses = await Promise.all([
      context.put('/api/system/groups/1', { name: '北方大区' }),
      context.put('/api/system/groups/1', { name: '北方大区' })
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    assert.equal(context.harness.calls.groupUpdates, 1)
    assert.equal(context.harness.state.groupAudits.length, 1)
  })
})
