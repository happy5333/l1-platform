import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'

function seedHarness() {
  return createGroupHarness({
    initialGroups: [{ id: '5', code: 'north', name: '北方' }],
    initialTenants: [
      { id: '1', code: 'acme', name: 'ACME', createdAt: '2026-12-20T07:00:00.000Z' },
      { id: '2', code: 'beta', name: 'BETA', status: 'disabled', createdAt: '2026-12-20T09:00:00.000Z' },
      { id: '3', code: 'gamma', name: 'GAMMA', createdAt: '2026-12-20T08:00:00.000Z' },
      { id: '4', code: 'delta', name: 'DELTA', createdAt: '2026-12-20T06:00:00.000Z' }
    ],
    memberships: [
      { tenantId: '1', groupId: '5' },
      { tenantId: '2', groupId: '5' },
      { tenantId: '3', groupId: '5' },
      { tenantId: '4', groupId: '1' }
    ]
  })
}

describe('group tenant listing', () => {
  it('lists only the group tenants, newest first, with summary fields and pagination', async () => {
    const context = await createGroupApp(seedHarness())
    const response = await context.get('/api/system/groups/5/tenants').expect(200)
    assert.equal(response.body.data.total, 3)
    assert.equal(response.body.data.page, 1)
    assert.equal(response.body.data.pageSize, 20)
    assert.deepEqual(response.body.data.items.map((item) => item.code), ['beta', 'gamma', 'acme'])
    assert.deepEqual(Object.keys(response.body.data.items[0]), ['id', 'code', 'name', 'status'])

    const paged = await context.get('/api/system/groups/5/tenants?page=2&pageSize=2').expect(200)
    assert.equal(paged.body.data.total, 3)
    assert.deepEqual(paged.body.data.items.map((item) => item.code), ['acme'])

    const beyond = await context.get('/api/system/groups/5/tenants?page=4').expect(200)
    assert.deepEqual(beyond.body.data.items, [])
  })

  it('filters by tenant status and rejects an unknown status', async () => {
    const context = await createGroupApp(seedHarness())
    const disabled = await context.get('/api/system/groups/5/tenants?status=disabled').expect(200)
    assert.deepEqual(disabled.body.data.items.map((item) => item.code), ['beta'])
    assert.equal(disabled.body.data.total, 1)

    const invalid = await context.get('/api/system/groups/5/tenants?status=archived').expect(400)
    assert.equal(invalid.body.code, 4000)
  })

  it('keeps the listing total consistent with the detail tenant count', async () => {
    const context = await createGroupApp(seedHarness())
    const detail = await context.get('/api/system/groups/5').expect(200)
    const listing = await context.get('/api/system/groups/5/tenants').expect(200)
    const allStatus = await context.get('/api/system/groups/5/tenants?status=all').expect(200)
    assert.equal(detail.body.data.tenantCount, listing.body.data.total)
    assert.equal(allStatus.body.data.total, detail.body.data.tenantCount)
  })

  it('returns the full tenant listing for a disabled residual group with one warning', async () => {
    const harness = seedHarness()
    harness.state.groups[0].status = 'disabled'
    const context = await createGroupApp(harness)
    const response = await context.get('/api/system/groups/5/tenants').expect(200)
    assert.equal(response.body.data.total, 3)
    assert.deepEqual(response.body.data.items.map((item) => item.code), ['beta', 'gamma', 'acme'])
    const warnings = harness.calls.warns.filter((entry) => entry.payload.operation === 'group.tenants.list')
    assert.equal(warnings.length, 1)
    assert.deepEqual(warnings[0].payload.groupIds, ['5'])
  })

  it('returns 4042 for a missing group and validates identifiers and query parameters', async () => {
    const context = await createGroupApp(seedHarness())
    const missing = await context.get('/api/system/groups/9/tenants').expect(404)
    assert.equal(missing.body.code, 4042)
    const invalidId = await context.get('/api/system/groups/abc/tenants').expect(400)
    assert.equal(invalidId.body.code, 4000)
    const invalidPage = await context.get('/api/system/groups/5/tenants?pageSize=101').expect(400)
    assert.equal(invalidPage.body.code, 4000)
    const unknownParam = await context.get('/api/system/groups/5/tenants?keyword=x').expect(400)
    assert.equal(unknownParam.body.code, 4000)
  })
})
