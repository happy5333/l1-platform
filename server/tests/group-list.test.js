import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'
import { createGroupRepository } from '../src/repositories/group.repository.js'

function seedGroups() {
  return [
    { id: '1', code: 'alpha', name: '阿尔法', createdAt: '2026-12-20T08:00:00.000Z' },
    { id: '2', code: 'beta', name: '贝塔集团', status: 'disabled', createdAt: '2026-12-20T09:00:00.000Z' },
    { id: '3', code: 'gamma', name: 'Gamma', createdAt: '2026-12-20T07:00:00.000Z' }
  ]
}

describe('group list', () => {
  it('uses default pagination, deterministic ordering, tenant counts and list-safe fields', async () => {
    const harness = createGroupHarness({
      initialGroups: seedGroups(),
      initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
      memberships: [{ tenantId: '1', groupId: '1' }]
    })
    const context = await createGroupApp(harness)
    const response = await context.get('/api/system/groups').expect(200)

    assert.equal(response.body.data.page, 1)
    assert.equal(response.body.data.pageSize, 20)
    assert.equal(response.body.data.total, 3)
    assert.deepEqual(response.body.data.items.map((item) => item.code), ['beta', 'alpha', 'gamma'])
    assert.deepEqual(Object.keys(response.body.data.items[0]), [
      'id', 'code', 'name', 'status', 'createdAt', 'updatedAt', 'tenantCount'
    ])
    assert.equal(response.body.data.items[0].tenantCount, 0)
    assert.equal(response.body.data.items[1].tenantCount, 1)
  })

  it('filters by keyword on code or name and by status, and paginates the remainder', async () => {
    const context = await createGroupApp(createGroupHarness({ initialGroups: seedGroups() }))

    const byName = await context.get('/api/system/groups?keyword=贝塔').expect(200)
    assert.deepEqual(byName.body.data.items.map((item) => item.code), ['beta'])

    const byCode = await context.get('/api/system/groups?keyword=amm').expect(200)
    assert.deepEqual(byCode.body.data.items.map((item) => item.code), ['gamma'])

    const disabled = await context.get('/api/system/groups?status=disabled').expect(200)
    assert.deepEqual(disabled.body.data.items.map((item) => item.code), ['beta'])

    const combined = await context.get('/api/system/groups?status=enabled&keyword=a').expect(200)
    assert.equal(combined.body.data.total, 2)

    const secondPage = await context.get('/api/system/groups?page=2&pageSize=2').expect(200)
    assert.equal(secondPage.body.data.total, 3)
    assert.equal(secondPage.body.data.page, 2)
    assert.deepEqual(secondPage.body.data.items.map((item) => item.code), ['gamma'])

    const beyond = await context.get('/api/system/groups?page=5&pageSize=20').expect(200)
    assert.deepEqual(beyond.body.data.items, [])
    assert.equal(beyond.body.data.total, 3)
  })

  it('rejects invalid filters and unknown query parameters with 4000', async () => {
    const context = await createGroupApp(createGroupHarness({ initialGroups: seedGroups() }))
    for (const query of [
      'status=archived',
      'page=0',
      'pageSize=0',
      'pageSize=101',
      'keyword=' + 'x'.repeat(101),
      'unknown=1',
      'page=1&page=2'
    ]) {
      const response = await context.get(`/api/system/groups?${query}`).expect(400)
      assert.equal(response.body.code, 4000)
    }
  })

  it('returns disabled groups with real memberships and emits one bounded warning per list request', async () => {
    const harness = createGroupHarness({
      initialGroups: [
        { id: '1', code: 'alpha', name: 'Alpha', status: 'disabled' },
        { id: '2', code: 'beta', name: 'Beta', status: 'disabled' }
      ],
      initialTenants: [
        { id: '1', code: 'acme', name: 'ACME' },
        { id: '2', code: 'beta', name: 'BETA' }
      ],
      memberships: [{ tenantId: '1', groupId: '1' }, { tenantId: '2', groupId: '2' }]
    })
    const context = await createGroupApp(harness)
    const response = await context.get('/api/system/groups').expect(200)
    assert.equal(response.body.data.total, 2)
    assert.deepEqual(response.body.data.items.map((item) => item.tenantCount), [1, 1])
    const warnings = harness.calls.warns.filter((entry) => entry.payload.operation === 'group.list')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0].payload.anomaly, 'disabled_group_with_tenants')
    assert.deepEqual([...warnings[0].payload.groupIds].sort(), ['1', '2'])
  })

  it('aggregates tenant counts with one join instead of per-row counting and escapes LIKE wildcards', async () => {
    const calls = []
    const pool = {
      async execute(sql, params) {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT COUNT(*)')) return [[{ total: '1' }]]
        return [[{
          id: '18446744073709551615',
          code: 'A%_\\',
          name: 'Aggregate',
          status: 'enabled',
          created_at: new Date('2026-12-20T08:00:00.000Z'),
          updated_at: new Date('2026-12-20T08:00:00.000Z'),
          tenant_count: 2
        }]]
      }
    }
    const repository = createGroupRepository(pool)
    const result = await repository.list({
      keyword: 'A%_\\',
      status: 'enabled',
      pageSize: 20,
      offset: '0'
    })

    assert.equal(calls.length, 2)
    const expectedPattern = '%A\\%\\_\\\\%'
    assert.deepEqual(calls[0].params, [expectedPattern, expectedPattern, 'enabled'])
    assert.deepEqual(calls[1].params, [expectedPattern, expectedPattern, 'enabled', 20, '0'])
    assert.match(calls[1].sql, /LEFT JOIN tenant_group_memberships/)
    assert.match(calls[1].sql, /COUNT\(m\.id\) AS tenant_count/)
    assert.match(calls[1].sql, /GROUP BY/)
    assert.match(calls[1].sql, /ORDER BY g\.created_at DESC, g\.id DESC LIMIT \? OFFSET \?/)
    assert.doesNotMatch(calls[1].sql, /SELECT \*/)
    assert.equal(result.total, 1)
    assert.equal(result.items[0].id, '18446744073709551615')
    assert.equal(result.items[0].tenantCount, 2)
    assert.equal('remark' in result.items[0], false)
  })

  it('skips the page query when the requested offset is past the total', async () => {
    const calls = []
    const pool = {
      async execute(sql) {
        calls.push(sql)
        return [[{ total: '3' }]]
      }
    }
    const repository = createGroupRepository(pool)
    const result = await repository.list({ keyword: undefined, status: 'all', pageSize: 20, offset: '60' })
    assert.equal(calls.length, 1)
    assert.deepEqual(result, { items: [], total: 3 })
  })

  it('refuses to output unsafe count magnitudes', async () => {
    const pool = {
      async execute() {
        return [[{ total: '9007199254740993' }]]
      }
    }
    const repository = createGroupRepository(pool)
    await assert.rejects(
      () => repository.list({ keyword: undefined, status: 'all', pageSize: 20, offset: '0' }),
      RangeError
    )
  })
})
