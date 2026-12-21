import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createTenantRepository } from '../src/repositories/tenant.repository.js'
import { createAuthHarness, createTenantHarness, createTestApp } from './helpers/fakes.js'

const fixtures = [
  { id: '1', code: 'literal', name: '100%_\\ Literal', status: 'enabled', remark: 'secret-remark', createdAt: '2026-12-20T08:01:00.000Z' },
  { id: '2', code: 'acme', name: 'ACME', status: 'enabled', createdAt: '2026-12-20T08:04:00.000Z' },
  { id: '3', code: 'beta', name: 'Beta', status: 'disabled', createdAt: '2026-12-20T08:03:00.000Z' },
  { id: '4', code: 'acme-two', name: 'Other', status: 'enabled', createdAt: '2026-12-20T08:02:00.000Z' }
]

async function createListApp(initialTenants = fixtures) {
  const auth = await createAuthHarness()
  const tenants = createTenantHarness({ initialTenants })
  const token = auth.seedSession()
  const app = createTestApp({ authService: auth.service, tenantService: tenants.service })
  return {
    tenants,
    get(path) {
      return request(app).get(path).set('Cookie', `l1_session=${token}`)
    }
  }
}

describe('tenant list and detail', () => {
  it('uses deterministic created_at/id ordering, default pagination and list-safe fields', async () => {
    const context = await createListApp()
    const response = await context.get('/api/system/tenants').expect(200)
    assert.equal(response.body.data.page, 1)
    assert.equal(response.body.data.pageSize, 20)
    assert.equal(response.body.data.total, 4)
    assert.deepEqual(response.body.data.items.map((tenant) => tenant.id), ['2', '3', '4', '1'])
    assert.equal('remark' in response.body.data.items[0], false)
  })

  it('returns custom pages, real totals and empty out-of-range pages', async () => {
    const context = await createListApp()
    const first = await context.get('/api/system/tenants?page=1&pageSize=2').expect(200)
    const second = await context.get('/api/system/tenants?page=2&pageSize=2').expect(200)
    const outside = await context.get('/api/system/tenants?page=999&pageSize=2').expect(200)
    assert.deepEqual(first.body.data.items.map((tenant) => tenant.id), ['2', '3'])
    assert.deepEqual(second.body.data.items.map((tenant) => tenant.id), ['4', '1'])
    assert.equal(second.body.data.total, 4)
    assert.deepEqual(outside.body.data.items, [])
    assert.equal(outside.body.data.total, 4)
  })

  it('combines case-insensitive code/name OR matching with status AND matching', async () => {
    const context = await createListApp()
    const keyword = await context.get('/api/system/tenants?keyword=AcMe').expect(200)
    assert.deepEqual(keyword.body.data.items.map((tenant) => tenant.id), ['2', '4'])
    const enabled = await context.get('/api/system/tenants?keyword=beta&status=enabled').expect(200)
    assert.deepEqual(enabled.body.data.items, [])
    const disabled = await context.get('/api/system/tenants?keyword=beta&status=disabled').expect(200)
    assert.deepEqual(disabled.body.data.items.map((tenant) => tenant.id), ['3'])
  })

  it('treats LIKE wildcard characters as literal keyword input', async () => {
    const context = await createListApp()
    for (const keyword of ['%', '_', '\\']) {
      const response = await context.get(`/api/system/tenants?keyword=${encodeURIComponent(keyword)}`).expect(200)
      assert.deepEqual(response.body.data.items.map((tenant) => tenant.id), ['1'])
    }
  })

  it('rejects invalid and unknown list query parameters', async () => {
    const context = await createListApp()
    for (const query of [
      'page=0', 'page=-1', 'page=abc', 'pageSize=0', 'pageSize=101',
      'status=other', 'unknown=x', `keyword=${'x'.repeat(101)}`
    ]) {
      const response = await context.get(`/api/system/tenants?${query}`).expect(400)
      assert.equal(response.body.code, 4000)
    }
  })

  it('returns only the requested complete tenant detail', async () => {
    const context = await createListApp()
    const response = await context.get('/api/system/tenants/1').expect(200)
    assert.equal(response.body.data.id, '1')
    assert.equal(response.body.data.remark, 'secret-remark')
    assert.deepEqual(Object.keys(response.body.data), [
      'id', 'code', 'name', 'status', 'remark', 'createdAt', 'updatedAt', 'groups'
    ])
    assert.deepEqual(response.body.data.groups, [])
  })

  it('accepts the maximum uint64 as a string but rejects overflow before repository access', async () => {
    const context = await createListApp()
    const maximum = '18446744073709551615'
    const missing = await context.get(`/api/system/tenants/${maximum}`).expect(404)
    assert.equal(missing.body.code, 4041)
    assert.equal(context.tenants.calls.detailIds.at(-1), maximum)

    const reads = context.tenants.calls.detailIds.length
    for (const id of ['18446744073709551616', '99999999999999999999', '0', '01', 'abc', '-1']) {
      const response = await context.get(`/api/system/tenants/${id}`).expect(400)
      assert.equal(response.body.code, 4000)
    }
    assert.equal(context.tenants.calls.detailIds.length, reads)
  })

  it('maps a maximum uint64 database identifier without Number conversion', async () => {
    const maximum = '18446744073709551615'
    const context = await createListApp([{ id: maximum, code: 'maximum', name: 'Maximum', remark: 'full' }])
    const response = await context.get(`/api/system/tenants/${maximum}`).expect(200)
    assert.equal(response.body.data.id, maximum)
    assert.equal(response.body.data.remark, 'full')
  })

  it('escapes SQL LIKE metacharacters and reuses parameterized filters for COUNT and SELECT', async () => {
    const calls = []
    const pool = {
      async execute(sql, params) {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT COUNT')) return [[{ total: '1' }]]
        return [[{
          id: '18446744073709551615',
          code: 'literal',
          name: 'Literal',
          status: 'enabled',
          remark: 'not-returned',
          created_at: '2026-12-20 08:00:00.000000',
          updated_at: '2026-12-20 08:00:00.000000'
        }]]
      }
    }
    const result = await createTenantRepository(pool).list({
      keyword: 'A%_\\',
      status: 'enabled',
      pageSize: 20,
      offset: '0'
    })
    assert.equal(calls.length, 2)
    const expectedPattern = '%A\\%\\_\\\\%'
    assert.deepEqual(calls[0].params, [expectedPattern, expectedPattern, 'enabled'])
    assert.deepEqual(calls[1].params, [expectedPattern, expectedPattern, 'enabled', 20, '0'])
    assert.match(calls[1].sql, /ORDER BY tenants\.created_at DESC, tenants\.id DESC LIMIT \? OFFSET \?/)
    assert.equal(result.items[0].id, '18446744073709551615')
    assert.equal('remark' in result.items[0], false)
  })
})
