import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

describe('group creation', () => {
  it('creates an enabled group with trimmed fields, zero tenant count and a create audit', async () => {
    const context = await createGroupApp()
    const response = await context.post('/api/system/groups', {
      code: 'north-region',
      name: ' 北方大区 ',
      remark: ' 备注 '
    }).expect(201)

    assert.deepEqual(response.body.data, {
      id: '1',
      code: 'north-region',
      name: '北方大区',
      status: 'enabled',
      remark: '备注',
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-20T08:00:00.000Z',
      tenantCount: 0
    })
    assert.equal(context.harness.state.groupAudits.length, 1)
    assert.deepEqual(context.harness.state.groupAudits[0], {
      id: '1',
      groupId: '1',
      actorAdminId: '1',
      action: 'group_create',
      beforeValue: null,
      afterValue: { code: 'north-region', name: '北方大区', status: 'enabled', remark: '备注' },
      createdAt: new Date('2026-12-20T08:00:00.000Z')
    })
  })

  it('accepts boundary lengths and defaults an omitted remark to an empty string', async () => {
    const context = await createGroupApp()
    const response = await context.post('/api/system/groups', {
      code: `a${'b'.repeat(31)}`,
      name: '名'.repeat(100),
      remark: '备'.repeat(500)
    }).expect(201)
    assert.equal(response.body.data.code.length, 32)
    assert.equal(response.body.data.name.length, 100)
    assert.equal(response.body.data.remark.length, 500)

    const minimal = await context.post('/api/system/groups', { code: 'ab', name: 'AB' }).expect(201)
    assert.equal(minimal.body.data.remark, '')
  })

  it('rejects invalid codes, blank names, oversized fields and unknown fields without writes', async () => {
    const context = await createGroupApp()
    const invalidBodies = [
      { code: 'A', name: 'n' },
      { code: 'a', name: 'n' },
      { code: 'a-', name: 'n' },
      { code: 'a--b', name: 'n' },
      { code: '-ab', name: 'n' },
      { code: 'ab c', name: 'n' },
      { code: `a${'b'.repeat(32)}`, name: 'n' },
      { code: 'acme', name: '   ' },
      { code: 'acme', name: 'x'.repeat(101) },
      { code: 'acme', name: 'n', remark: 'x'.repeat(501) },
      { code: 'acme', name: 'n', status: 'disabled' },
      { code: 'acme', name: 'n', tenantCount: 0 },
      { code: 'acme', name: 'n', id: '9' },
      { code: 'acme', name: 'n', extra: true },
      { code: 'acme' }
    ]
    for (const body of invalidBodies) {
      const response = await context.post('/api/system/groups', body).expect(400)
      assert.equal(response.body.code, 4000)
      assert.ok(response.body.data.fieldErrors)
    }
    assert.equal(context.harness.state.groups.length, 0)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('returns fieldErrors for client-supplied status and tenantCount', async () => {
    const context = await createGroupApp()
    const statusResponse = await context.post('/api/system/groups', {
      code: 'acme', name: 'ACME', status: 'enabled'
    }).expect(400)
    assert.ok(Array.isArray(statusResponse.body.data.fieldErrors.status))
    const countResponse = await context.post('/api/system/groups', {
      code: 'acme', name: 'ACME', tenantCount: 3
    }).expect(400)
    assert.ok(Array.isArray(countResponse.body.data.fieldErrors.tenantCount))
    assert.equal(context.harness.state.groups.length, 0)
  })

  it('maps only duplicate group-code errors to 4091', async () => {
    const context = await createGroupApp()
    await context.post('/api/system/groups', { code: 'acme', name: 'First' }).expect(201)
    const conflict = await context.post('/api/system/groups', { code: 'acme', name: 'Second' }).expect(409)
    assert.deepEqual(conflict.body, { code: 4091, message: '集团编码已存在', data: null })
    assert.equal(context.harness.state.groups.length, 1)
    assert.equal(context.harness.state.groupAudits.length, 1)

    context.harness.faults.groupInsertError = new Error('database offline')
    const failure = await context.post('/api/system/groups', { code: 'other', name: 'Other' }).expect(500)
    assert.equal(failure.body.code, 5000)
    assert.equal(context.harness.state.groups.length, 1)
  })

  it('allows exactly one of two concurrent identical creates', async () => {
    const context = await createGroupApp()
    const responses = await Promise.all([
      context.post('/api/system/groups', { code: 'acme', name: 'First' }),
      context.post('/api/system/groups', { code: 'acme', name: 'Second' })
    ])
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409])
    assert.equal(context.harness.state.groups.length, 1)
    assert.equal(context.harness.state.groupAudits.length, 1)
  })

  it('does not disguise a group-audit duplicate-key error as a group-code conflict', async () => {
    const context = await createGroupApp()
    const auditError = new Error('audit primary-key conflict')
    auditError.errno = 1062
    context.harness.faults.groupAuditError = auditError
    const response = await context.post('/api/system/groups', { code: 'acme', name: 'ACME' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.harness.state.groups.length, 0)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('rolls back the group when audit insertion fails', async () => {
    const context = await createGroupApp()
    context.harness.faults.groupAuditFailureOnCall = 1
    const response = await context.post('/api/system/groups', { code: 'acme', name: 'ACME' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.harness.state.groups.length, 0)
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('keeps the failure of a second create isolated from the committed first create', async () => {
    const harness = createGroupHarness()
    const context = await createGroupApp(harness)
    await context.post('/api/system/groups', { code: 'acme', name: 'ACME' }).expect(201)
    context.harness.faults.failGroupInsert = true
    await context.post('/api/system/groups', { code: 'other', name: 'Other' }).expect(500)
    assert.equal(context.harness.state.groups.length, 1)
    assert.equal(context.harness.state.groups[0].code, 'acme')
  })
})
