import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'
import { createGroupRepository } from '../src/repositories/group.repository.js'

describe('group detail', () => {
  it('returns the full group with an aggregated tenant count', async () => {
    const harness = createGroupHarness({
      initialGroups: [{ id: '7', code: 'north', name: '北方', remark: '备注' }],
      initialTenants: [
        { id: '1', code: 'acme', name: 'ACME' },
        { id: '2', code: 'beta', name: 'BETA' }
      ],
      memberships: [
        { tenantId: '1', groupId: '7' },
        { tenantId: '2', groupId: '7' }
      ]
    })
    const context = await createGroupApp(harness)
    const response = await context.get('/api/system/groups/7').expect(200)
    assert.deepEqual(response.body.data, {
      id: '7',
      code: 'north',
      name: '北方',
      status: 'enabled',
      remark: '备注',
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-20T08:00:00.000Z',
      tenantCount: 2
    })
  })

  it('returns 4042 for a missing group and validates the identifier before repository access', async () => {
    const harness = createGroupHarness()
    const context = await createGroupApp(harness)
    const missing = await context.get('/api/system/groups/42').expect(404)
    assert.deepEqual(missing.body, { code: 4042, message: '集团不存在', data: null })

    for (const id of ['18446744073709551616', '0', '01', 'abc', '-1']) {
      const response = await context.get(`/api/system/groups/${id}`).expect(400)
      assert.equal(response.body.code, 4000)
    }
  })

  it('maps a maximum uint64 identifier without Number conversion', async () => {
    const maximum = '18446744073709551615'
    const harness = createGroupHarness({ initialGroups: [{ id: maximum, code: 'maximum', name: 'Maximum' }] })
    const context = await createGroupApp(harness)
    const response = await context.get(`/api/system/groups/${maximum}`).expect(200)
    assert.equal(response.body.data.id, maximum)
  })

  it('keeps disabled residual data readable and records a targeted warning', async () => {
    const harness = createGroupHarness({
      initialGroups: [{ id: '7', code: 'north', name: '北方', status: 'disabled', remark: '保留' }],
      initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
      memberships: [{ tenantId: '1', groupId: '7' }]
    })
    const context = await createGroupApp(harness)
    const response = await context.get('/api/system/groups/7').expect(200)
    assert.equal(response.body.data.status, 'disabled')
    assert.equal(response.body.data.remark, '保留')
    assert.equal(response.body.data.tenantCount, 1)
    const warnings = harness.calls.warns.filter((entry) => entry.payload.operation === 'group.detail')
    assert.equal(warnings.length, 1)
    assert.deepEqual(warnings[0].payload.groupIds, ['7'])
  })

  it('uses one aggregate query with an explicit column list for the detail count', async () => {
    const calls = []
    const pool = {
      async execute(sql, params) {
        calls.push({ sql, params })
        return [[{
          id: '3',
          code: 'north',
          name: '北方',
          status: 'enabled',
          remark: '',
          created_at: new Date('2026-12-20T08:00:00.000Z'),
          updated_at: new Date('2026-12-20T08:00:00.000Z'),
          tenant_count: '4'
        }]]
      }
    }
    const repository = createGroupRepository(pool)
    const group = await repository.findDetail('3')
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].params, ['3'])
    assert.match(calls[0].sql, /LEFT JOIN tenant_group_memberships/)
    assert.match(calls[0].sql, /COUNT\(m\.id\) AS tenant_count/)
    assert.doesNotMatch(calls[0].sql, /SELECT \*/)
    assert.equal(group.tenantCount, 4)
  })

  it('returns null when the aggregate query finds no row', async () => {
    const pool = { async execute() { return [[]] } }
    const repository = createGroupRepository(pool)
    assert.equal(await repository.findDetail('5'), null)
  })
})
