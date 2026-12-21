import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAppContext, createAppHarness } from './helpers/app-fakes.js'

describe('app detail', () => {
  it('returns the complete app object including remark and real status', async () => {
    const harness = createAppHarness({
      initialApps: [{
        id: '5',
        code: 'bpc',
        name: 'BPC 业务过程协同',
        status: 'disabled',
        remark: '内部应用',
        createdAt: '2026-12-21T03:00:00.000Z',
        updatedAt: '2026-12-21T04:00:00.000Z'
      }]
    })
    const context = await createAppContext(harness)
    const response = await context.get('/api/system/apps/5').expect(200)

    assert.deepEqual(response.body.data, {
      id: '5',
      code: 'bpc',
      name: 'BPC 业务过程协同',
      status: 'disabled',
      remark: '内部应用',
      createdAt: '2026-12-21T03:00:00.000Z',
      updatedAt: '2026-12-21T04:00:00.000Z'
    })
    assert.equal(harness.calls.grantPrecheckReads, 0)
  })

  it('returns 4043 for a missing app', async () => {
    const context = await createAppContext(createAppHarness())
    const response = await context.get('/api/system/apps/999').expect(404)
    assert.equal(response.body.code, 4043)
    assert.equal(response.body.data, null)
  })

  it('rejects malformed identifiers before touching the database', async () => {
    const harness = createAppHarness()
    const context = await createAppContext(harness)
    for (const id of ['0', '01', '-1', '1.0', 'abc', `${'1'.repeat(21)}`, '18446744073709551616']) {
      const response = await context.get(`/api/system/apps/${id}`).expect(400)
      assert.equal(response.body.code, 4000, id)
    }
    assert.deepEqual(harness.calls.appPrecheckReads, [])
  })

  it('keeps the detail contract free of grant aggregates and undeclared keys', async () => {
    const context = await createAppContext(createAppHarness({
      initialApps: [{ id: '1', code: 'bpc', name: 'BPC' }],
      initialTenants: [{ id: '20', code: 'acme', name: 'ACME' }],
      initialGrants: [{ tenantId: '20', appId: '1' }]
    }))
    const response = await context.get('/api/system/apps/1').expect(200)
    assert.deepEqual(Object.keys(response.body.data), [
      'id', 'code', 'name', 'status', 'remark', 'createdAt', 'updatedAt'
    ])
  })
})
