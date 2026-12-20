import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createTenantAuditRepository } from '../src/repositories/tenant-audit.repository.js'
import { createAuthHarness, createTenantHarness, createTestApp } from './helpers/fakes.js'

describe('tenant audit transaction boundaries', () => {
  it('rolls back status and updated_at when transition audit insertion fails', async () => {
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
    tenants.setNow('2026-12-20T09:00:00.000Z')
    tenants.faults.failAudit = true
    await assert.rejects(tenants.service.setStatus('1', 'disabled', '1'), /injected audit failure/)
    assert.equal(tenants.state.tenants[0].status, 'enabled')
    assert.equal(tenants.state.tenants[0].updatedAt.toISOString(), '2026-12-20T08:00:00.000Z')
    assert.equal(tenants.state.audits.length, 0)
  })

  it('maps append-only audit identifiers and operation time without precision loss', async () => {
    const repository = createTenantAuditRepository({
      async execute(sql, params) {
        assert.match(sql, /FROM tenant_audit_logs WHERE tenant_id = \? ORDER BY id ASC/)
        assert.deepEqual(params, ['18446744073709551615'])
        return [[{
          id: '18446744073709551614',
          tenant_id: '18446744073709551615',
          actor_admin_id: '18446744073709551613',
          action: 'create',
          before_status: null,
          after_status: 'enabled',
          created_at: '2026-12-20 08:00:00.123456'
        }]]
      }
    })
    assert.equal('update' in repository, false)
    assert.equal('delete' in repository, false)
    const audits = await repository.listForTenant('18446744073709551615')
    assert.deepEqual(audits, [{
      id: '18446744073709551614',
      tenantId: '18446744073709551615',
      actorAdminId: '18446744073709551613',
      action: 'create',
      beforeStatus: null,
      afterStatus: 'enabled',
      createdAt: '2026-12-20T08:00:00.123Z'
    }])
  })

  it('does not expose an audit HTTP route in this phase', async () => {
    const auth = await createAuthHarness()
    const tenants = createTenantHarness({ initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }] })
    const token = auth.seedSession()
    const app = createTestApp({ authService: auth.service, tenantService: tenants.service })
    const response = await request(app)
      .get('/api/system/tenants/1/audits')
      .set('Cookie', `l1_session=${token}`)
      .expect(404)
    assert.deepEqual(response.body, { code: 4040, message: '接口不存在', data: null })
  })
})
