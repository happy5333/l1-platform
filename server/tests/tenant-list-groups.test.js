import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness() {
  return createGroupHarness({
    initialGroups: [
      { id: '1', code: 'g1', name: 'G1' },
      { id: '2', code: 'g2', name: 'G2' },
      { id: '3', code: 'g3', name: 'G3' },
      { id: '4', code: 'g4', name: 'G4' }
    ],
    initialTenants: [
      { id: '1', code: 'acme', name: 'ACME', createdAt: '2026-12-20T07:00:00.000Z' },
      { id: '2', code: 'beta', name: 'BETA', status: 'disabled', createdAt: '2026-12-20T09:00:00.000Z' },
      { id: '3', code: 'gamma', name: 'GAMMA', createdAt: '2026-12-20T08:00:00.000Z' }
    ],
    memberships: [
      { tenantId: '1', groupId: '1' },
      { tenantId: '1', groupId: '2' },
      { tenantId: '2', groupId: '2' },
      { tenantId: '3', groupId: '1' },
      { tenantId: '3', groupId: '2' },
      { tenantId: '3', groupId: '3' },
      { tenantId: '3', groupId: '4' }
    ]
  })
}

describe('tenant list group aggregation and filters', () => {
  it('reports groupCount per tenant without exposing remarks', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.get('/api/system/tenants').expect(200)
    const counts = Object.fromEntries(
      response.body.data.items.map((item) => [item.code, item.groupCount])
    )
    assert.deepEqual(counts, { beta: 1, gamma: 4, acme: 2 })
    assert.equal('remark' in response.body.data.items[0], false)
    assert.deepEqual(Object.keys(response.body.data.items[0]), [
      'id', 'code', 'name', 'status', 'createdAt', 'updatedAt', 'groupCount'
    ])
  })

  it('does not truncate a dirty tenant that exceeds the membership limit', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.get('/api/system/tenants?keyword=gamma').expect(200)
    assert.equal(response.body.data.items[0].groupCount, 4)
    assert.deepEqual(response.body.data.items[0].groups, undefined)
  })

  it('filters by group, by unassigned and by all', async () => {
    const harness = seedHarness()
    harness.state.tenants.push({
      id: '4',
      code: 'delta',
      name: 'DELTA',
      status: 'enabled',
      remark: '',
      createdAt: new Date('2026-12-20T06:00:00.000Z'),
      updatedAt: new Date('2026-12-20T06:00:00.000Z')
    })
    const context = await createGroupApp(harness)

    const byGroup = await context.get('/api/system/tenants?group=1').expect(200)
    assert.deepEqual(byGroup.body.data.items.map((item) => item.code), ['gamma', 'acme'])

    const unassigned = await context.get('/api/system/tenants?group=unassigned').expect(200)
    assert.deepEqual(unassigned.body.data.items.map((item) => item.code), ['delta'])

    const all = await context.get('/api/system/tenants?group=all').expect(200)
    assert.equal(all.body.data.total, 4)
  })

  it('combines the group filter with keyword and status filters', async () => {
    const context = await createGroupApp(seedHarness())
    const combined = await context.get('/api/system/tenants?group=2&status=enabled&keyword=a').expect(200)
    assert.deepEqual(combined.body.data.items.map((item) => item.code), ['gamma', 'acme'])
    const none = await context.get('/api/system/tenants?group=4&status=disabled').expect(200)
    assert.deepEqual(none.body.data.items, [])
  })

  it('rejects malformed group filters with 4000', async () => {
    const context = await createGroupApp(seedHarness())
    for (const value of ['0', '01', 'abc', '18446744073709551616', '-1']) {
      const response = await context.get(`/api/system/tenants?group=${value}`).expect(400)
      assert.equal(response.body.code, 4000)
    }
  })

  it('returns the full group collection on tenant detail in ascending identifier order', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.get('/api/system/tenants/3').expect(200)
    assert.deepEqual(response.body.data.groups.map((group) => group.id), ['1', '2', '3', '4'])
    assert.deepEqual(response.body.data.groups[3], { id: '4', code: 'g4', name: 'G4', status: 'enabled' })
  })

  it('keeps disabled memberships visible in tenant list and detail with request-scoped warnings', async () => {
    const harness = seedHarness()
    harness.state.groups.find((group) => group.id === '2').status = 'disabled'
    const context = await createGroupApp(harness)

    const list = await context.get('/api/system/tenants').expect(200)
    assert.equal(list.body.data.total, 3)
    assert.deepEqual(Object.fromEntries(list.body.data.items.map((item) => [item.code, item.groupCount])),
      { beta: 1, gamma: 4, acme: 2 })
    const listWarnings = harness.calls.warns.filter((entry) => entry.payload.operation === 'tenant.list')
    assert.equal(listWarnings.length, 1)
    assert.equal(listWarnings[0].payload.anomaly, 'membership_with_disabled_group')
    assert.deepEqual([...listWarnings[0].payload.tenantIds].sort(), ['1', '2', '3'])
    assert.equal('disabledGroupTenantIds' in list.body.data, false)

    const detail = await context.get('/api/system/tenants/1').expect(200)
    assert.deepEqual(detail.body.data.groups.map((group) => group.id), ['1', '2'])
    assert.equal(detail.body.data.groups[1].status, 'disabled')
    const detailWarnings = harness.calls.warns.filter((entry) => entry.payload.operation === 'tenant.detail')
    assert.equal(detailWarnings.length, 1)
    assert.deepEqual(detailWarnings[0].payload.groupIds, ['2'])
  })
})
