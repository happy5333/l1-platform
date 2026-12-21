import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

function seed() {
  return createAppHarness({
    initialTenants: [
      { id: '20', code: 'acme', name: 'ACME', status: 'enabled' },
      { id: '21', code: 'beta', name: 'BETA', status: 'disabled', createdAt: '2026-12-21T07:00:00.000Z' }
    ],
    initialApps: [
      { id: '5', code: 'bpc', name: 'BPC', status: 'enabled' },
      { id: '6', code: 'erp', name: 'ERP', status: 'disabled' }
    ],
    initialGrants: [
      { id: '31', tenantId: '20', appId: '5', createdAt: '2026-12-21T01:00:00.000Z' },
      { id: '32', tenantId: '20', appId: '6', createdAt: '2026-12-21T02:00:00.000Z' },
      { id: '33', tenantId: '21', appId: '5', status: 'disabled', createdAt: '2026-12-21T03:00:00.000Z' }
    ]
  })
}

describe('app grant lists', () => {
  it('lists tenant grants with derived currentEffective and full summaries', async () => {
    const context = await createAppContext(seed())
    const response = await context.get('/api/system/tenants/20/app-grants').expect(200)

    assert.equal(response.body.data.page, 1)
    assert.equal(response.body.data.pageSize, 20)
    assert.equal(response.body.data.total, 2)
    assert.deepEqual(response.body.data.items.map((item) => item.id), ['32', '31'])
    const [erpGrant, bpcGrant] = response.body.data.items
    assert.equal(erpGrant.status, 'enabled')
    assert.equal(erpGrant.currentEffective, false)
    assert.deepEqual(erpGrant.app, { id: '6', code: 'erp', name: 'ERP', status: 'disabled' })
    assert.deepEqual(Object.keys(erpGrant), [
      'id', 'status', 'currentEffective', 'createdAt', 'updatedAt', 'tenant', 'app'
    ])
    assert.equal(bpcGrant.currentEffective, true)
    assert.deepEqual(bpcGrant.tenant, { id: '20', code: 'acme', name: 'ACME', status: 'enabled' })
  })

  it('filters by record status only and keeps main-data disabled rows visible', async () => {
    const context = await createAppContext(seed())
    const enabled = await context.get('/api/system/tenants/20/app-grants?status=enabled').expect(200)
    assert.deepEqual(enabled.body.data.items.map((item) => item.id), ['32', '31'])
    assert.equal(enabled.body.data.items[1].currentEffective, true)

    const disabledTenant = await context.get('/api/system/tenants/21/app-grants').expect(200)
    assert.equal(disabledTenant.body.data.total, 1)
    assert.equal(disabledTenant.body.data.items[0].status, 'disabled')
    assert.equal(disabledTenant.body.data.items[0].currentEffective, false)

    const disabled = await context.get('/api/system/tenants/21/app-grants?status=disabled').expect(200)
    assert.equal(disabled.body.data.total, 1)
  })

  it('lists app grants with the same shape and derived effectiveness', async () => {
    const context = await createAppContext(seed())
    const response = await context.get('/api/system/apps/5/app-grants').expect(200)
    assert.equal(response.body.data.total, 2)
    const ids = response.body.data.items.map((item) => item.id)
    assert.deepEqual(ids, ['33', '31'])
    assert.deepEqual(response.body.data.items.map((item) => item.currentEffective), [false, true])
    assert.deepEqual(response.body.data.items[1].tenant.code, 'acme')

    const disabledApp = await context.get('/api/system/apps/6/app-grants').expect(200)
    assert.equal(disabledApp.body.data.total, 1)
    assert.equal(disabledApp.body.data.items[0].currentEffective, false)
  })

  it('returns empty items with a real total beyond the last page', async () => {
    const context = await createAppContext(seed())
    const response = await context.get('/api/system/tenants/20/app-grants?page=3&pageSize=1').expect(200)
    assert.deepEqual(response.body.data.items, [])
    assert.equal(response.body.data.total, 2)
    assert.equal(response.body.data.page, 3)
  })

  it('returns 4041 for a missing tenant and 4043 for a missing app', async () => {
    const context = await createAppContext(seed())
    assert.equal((await context.get('/api/system/tenants/99/app-grants').expect(404)).body.code, 4041)
    assert.equal((await context.get('/api/system/apps/99/app-grants').expect(404)).body.code, 4043)
  })

  it('rejects undeclared query parameters and invalid values with 4000', async () => {
    const context = await createAppContext(seed())
    for (const query of [
      'keyword=bpc',
      'group=1',
      'currentEffective=true',
      'appId=5',
      'status=',
      'status=ENABLED',
      'status=enabledx',
      'pageSize=101',
      'page=0'
    ]) {
      const tenantResponse = await context.get(`/api/system/tenants/20/app-grants?${query}`).expect(400)
      assert.equal(tenantResponse.body.code, 4000, query)
      const appResponse = await context.get(`/api/system/apps/5/app-grants?${query}`).expect(400)
      assert.equal(appResponse.body.code, 4000, query)
    }
  })

  it('returns an empty list when no grants exist without creating rows', async () => {
    const harness = createAppHarness({
      initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
      initialApps: [{ id: '5', code: 'bpc', name: 'BPC' }]
    })
    const context = await createAppContext(harness)
    const response = await context.get('/api/system/tenants/20/app-grants').expect(200)
    assert.deepEqual(response.body.data.items, [])
    assert.equal(response.body.data.total, 0)
    assert.equal(harness.state.grants.length, 0)
  })
})
