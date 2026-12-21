import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

function seedApps() {
  return [
    { id: '1', code: 'alpha', name: '阿尔法', createdAt: '2026-12-21T08:00:00.000Z' },
    { id: '2', code: 'beta', name: '贝塔控制台', status: 'disabled', createdAt: '2026-12-21T09:00:00.000Z' },
    { id: '3', code: 'gamma', name: 'Gamma', createdAt: '2026-12-21T07:00:00.000Z' }
  ]
}

describe('app list', () => {
  it('applies default pagination, fixed ordering and list-safe fields', async () => {
    const context = await createAppContext(createAppHarness({ initialApps: seedApps() }))
    const response = await context.get('/api/system/apps').expect(200)

    assert.equal(response.body.code, 0)
    assert.equal(response.body.data.page, 1)
    assert.equal(response.body.data.pageSize, 20)
    assert.equal(response.body.data.total, 3)
    assert.deepEqual(response.body.data.items.map((item) => item.code), ['beta', 'alpha', 'gamma'])
    assert.deepEqual(Object.keys(response.body.data.items[0]), [
      'id', 'code', 'name', 'status', 'createdAt', 'updatedAt'
    ])
    assert.equal(response.body.data.items[0].remark, undefined)
  })

  it('filters by keyword on code or name and by status with fixed AND semantics', async () => {
    const context = await createAppContext(createAppHarness({ initialApps: seedApps() }))

    assert.deepEqual((await context.get('/api/system/apps?keyword=贝塔').expect(200)).body.data.items
      .map((item) => item.code), ['beta'])
    assert.deepEqual((await context.get('/api/system/apps?keyword=amm').expect(200)).body.data.items
      .map((item) => item.code), ['gamma'])
    assert.deepEqual((await context.get('/api/system/apps?status=disabled').expect(200)).body.data.items
      .map((item) => item.code), ['beta'])
    assert.equal((await context.get('/api/system/apps?status=enabled&keyword=a').expect(200)).body.data.total, 2)
    assert.equal((await context.get('/api/system/apps?status=all&keyword=beta').expect(200)).body.data.total, 1)
    assert.equal((await context.get('/api/system/apps?keyword=%20%20').expect(200)).body.data.total, 3)
  })

  it('paginates the remainder and keeps the real total beyond the last page', async () => {
    const context = await createAppContext(createAppHarness({ initialApps: seedApps() }))
    const second = await context.get('/api/system/apps?page=2&pageSize=2').expect(200)
    assert.equal(second.body.data.page, 2)
    assert.equal(second.body.data.total, 3)
    assert.deepEqual(second.body.data.items.map((item) => item.code), ['gamma'])

    const beyond = await context.get('/api/system/apps?page=5').expect(200)
    assert.deepEqual(beyond.body.data.items, [])
    assert.equal(beyond.body.data.total, 3)
    assert.equal(beyond.body.data.page, 5)
  })

  it('rejects undeclared query parameters and invalid values with 4000', async () => {
    const context = await createAppContext(createAppHarness({ initialApps: seedApps() }))
    for (const query of [
      'status=archived',
      'status=',
      'status=ENABLED',
      'page=0',
      'page=-1',
      'page=1.5',
      'pageSize=0',
      'pageSize=101',
      `keyword=${'x'.repeat(101)}`,
      'sort=code',
      'order=asc',
      'grantCount=1',
      'currentEffective=true',
      'unknown=1',
      'page=1&page=2'
    ]) {
      const response = await context.get(`/api/system/apps?${query}`).expect(400)
      assert.equal(response.body.code, 4000, query)
    }
  })
})
