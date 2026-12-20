import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createAuthHarness, createTenantHarness, createTestApp, testConfig } from './helpers/fakes.js'

async function createStatusApp() {
  const auth = await createAuthHarness()
  const tenants = createTenantHarness({
    initialTenants: [{
      id: '1',
      code: 'acme',
      name: 'ACME',
      status: 'enabled',
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-20T08:00:00.000Z'
    }]
  })
  const token = auth.seedSession()
  const app = createTestApp({ authService: auth.service, tenantService: tenants.service })
  return {
    tenants,
    app,
    token,
    setStatus(id = '1', status = 'disabled') {
      return request(app)
        .post(`/api/system/tenants/${id}/status`)
        .set('Origin', testConfig.APP_ORIGIN)
        .set('Cookie', `l1_session=${token}`)
        .send({ status })
    }
  }
}

describe('tenant status transitions', () => {
  it('disables and re-enables with actual-change timestamps and audits', async () => {
    const context = await createStatusApp()
    context.tenants.setNow('2026-12-20T09:00:00.000Z')
    const disabled = await context.setStatus('1', 'disabled').expect(200)
    assert.equal(disabled.body.data.status, 'disabled')
    assert.equal(disabled.body.data.updatedAt, '2026-12-20T09:00:00.000Z')
    assert.equal(context.tenants.state.audits.length, 1)
    assert.equal(context.tenants.state.audits[0].action, 'disable')
    assert.equal(context.tenants.state.audits[0].beforeStatus, 'enabled')
    assert.equal(context.tenants.state.audits[0].afterStatus, 'disabled')
    assert.equal(context.tenants.state.audits[0].actorAdminId, '1')

    const detail = await request(context.app)
      .get('/api/system/tenants/1')
      .set('Cookie', `l1_session=${context.token}`)
      .expect(200)
    assert.equal(detail.body.data.status, 'disabled')

    context.tenants.setNow('2026-12-20T11:00:00.000Z')
    const enabled = await context.setStatus('1', 'enabled').expect(200)
    assert.equal(enabled.body.data.status, 'enabled')
    assert.equal(enabled.body.data.updatedAt, '2026-12-20T11:00:00.000Z')
    assert.equal(context.tenants.state.audits.length, 2)
    assert.equal(context.tenants.state.audits[1].action, 'enable')
  })

  it('does not UPDATE, audit or change updated_at for a repeated status', async () => {
    const context = await createStatusApp()
    context.tenants.setNow('2026-12-20T09:00:00.000Z')
    await context.setStatus('1', 'disabled').expect(200)
    context.tenants.setNow('2026-12-20T10:00:00.000Z')
    const repeated = await context.setStatus('1', 'disabled').expect(200)
    assert.equal(repeated.body.data.updatedAt, '2026-12-20T09:00:00.000Z')
    assert.equal(context.tenants.calls.updates, 1)
    assert.equal(context.tenants.state.audits.length, 1)
    assert.equal(context.tenants.state.tenants[0].updatedAt.toISOString(), '2026-12-20T09:00:00.000Z')
  })

  it('serializes concurrent identical transitions into one actual update and audit', async () => {
    const context = await createStatusApp()
    const responses = await Promise.all([
      context.setStatus('1', 'disabled'),
      context.setStatus('1', 'disabled')
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    assert.equal(context.tenants.calls.updates, 1)
    assert.equal(context.tenants.state.audits.length, 1)
    assert.equal(context.tenants.state.tenants[0].status, 'disabled')
  })

  it('returns 4041 for a missing tenant and validates ID/status before writes', async () => {
    const context = await createStatusApp()
    await context.setStatus('999', 'disabled').expect(404, { code: 4041, message: '租户不存在', data: null })
    for (const [id, status] of [
      ['0', 'disabled'],
      ['18446744073709551616', 'disabled'],
      ['1', 'other']
    ]) {
      const response = await context.setStatus(id, status).expect(400)
      assert.equal(response.body.code, 4000)
    }
    const extra = await request(context.app)
      .post('/api/system/tenants/1/status')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${context.token}`)
      .send({ status: 'disabled', adminId: '2' })
      .expect(400)
    assert.ok(extra.body.data.fieldErrors.adminId)
    assert.equal(context.tenants.state.tenants[0].status, 'enabled')
    assert.equal(context.tenants.state.audits.length, 0)
  })
})
