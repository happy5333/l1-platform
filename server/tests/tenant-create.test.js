import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import request from 'supertest'
import { createAuthHarness, createTenantHarness, createTestApp, testConfig } from './helpers/fakes.js'

async function createTenantApp(tenants = createTenantHarness()) {
  const auth = await createAuthHarness()
  const token = auth.seedSession()
  const app = createTestApp({ authService: auth.service, tenantService: tenants.service })
  return {
    auth,
    tenants,
    app,
    create(body, origin = testConfig.APP_ORIGIN) {
      return request(app)
        .post('/api/system/tenants')
        .set('Origin', origin)
        .set('Cookie', `l1_session=${token}`)
        .send(body)
    }
  }
}

describe('tenant creation', () => {
  it('creates an enabled tenant with trimmed fields and an atomic create audit', async () => {
    const context = await createTenantApp()
    const response = await context.create({ code: 'acme', name: ' ACME ', remark: ' note ' }).expect(201)
    assert.deepEqual(response.body.data, {
      id: '1',
      code: 'acme',
      name: 'ACME',
      status: 'enabled',
      remark: 'note',
      createdAt: '2026-12-20T08:00:00.000Z',
      updatedAt: '2026-12-20T08:00:00.000Z',
      groups: []
    })
    assert.equal(context.tenants.state.audits.length, 1)
    assert.deepEqual(context.tenants.state.audits[0], {
      id: '1',
      tenantId: '1',
      actorAdminId: '1',
      action: 'create',
      beforeStatus: null,
      afterStatus: 'enabled',
      createdAt: new Date('2026-12-20T08:00:00.000Z')
    })
  })

  it('accepts 100-character names and 500-character remarks', async () => {
    const context = await createTenantApp()
    const response = await context.create({
      code: 'boundary',
      name: '名'.repeat(100),
      remark: '备'.repeat(500)
    }).expect(201)
    assert.equal(response.body.data.name.length, 100)
    assert.equal(response.body.data.remark.length, 500)
  })

  it('rejects invalid codes, blank names, oversized fields and all unknown fields without writes', async () => {
    const context = await createTenantApp()
    const invalidBodies = [
      { code: 'A', name: 'ACME' },
      { code: 'a', name: 'ACME' },
      { code: 'a-', name: 'ACME' },
      { code: 'a--b', name: 'ACME' },
      { code: `a${'b'.repeat(32)}`, name: 'ACME' },
      { code: 'acme', name: '   ' },
      { code: 'acme', name: 'x'.repeat(101) },
      { code: 'acme', name: 'ACME', remark: 'x'.repeat(501) },
      { code: 'acme', name: 'ACME', status: 'disabled' },
      { code: 'acme', name: 'ACME', extra: true },
      { code: 'acme' }
    ]
    for (const body of invalidBodies) {
      const response = await context.create(body).expect(400)
      assert.equal(response.body.code, 4000)
      assert.ok(response.body.data.fieldErrors)
    }
    assert.equal(context.tenants.state.tenants.length, 0)
    assert.equal(context.tenants.state.audits.length, 0)
  })

  it('returns fieldErrors.status rather than ignoring a client-supplied status', async () => {
    const context = await createTenantApp()
    const response = await context.create({ code: 'acme', name: 'ACME', status: 'enabled' }).expect(400)
    assert.ok(Array.isArray(response.body.data.fieldErrors.status))
    assert.equal(context.tenants.state.tenants.length, 0)
  })

  it('maps only duplicate-code errors to 4090', async () => {
    const context = await createTenantApp()
    await context.create({ code: 'acme', name: 'First' }).expect(201)
    const conflict = await context.create({ code: 'acme', name: 'Second' }).expect(409)
    assert.deepEqual(conflict.body, { code: 4090, message: '租户编码已存在', data: null })
    assert.equal(context.tenants.state.tenants.length, 1)
    assert.equal(context.tenants.state.audits.length, 1)

    context.tenants.faults.insertError = new Error('database offline')
    const failure = await context.create({ code: 'other', name: 'Other' }).expect(500)
    assert.equal(failure.body.code, 5000)
    assert.equal(context.tenants.state.tenants.length, 1)
  })

  it('allows exactly one of two concurrent identical creates', async () => {
    const context = await createTenantApp()
    const responses = await Promise.all([
      context.create({ code: 'acme', name: 'First' }),
      context.create({ code: 'acme', name: 'Second' })
    ])
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409])
    assert.equal(context.tenants.state.tenants.length, 1)
    assert.equal(context.tenants.state.audits.length, 1)
  })

  it('does not disguise an audit duplicate-key error as a tenant-code conflict', async () => {
    const context = await createTenantApp()
    const auditError = new Error('audit primary-key conflict')
    auditError.errno = 1062
    context.tenants.faults.auditError = auditError
    const response = await context.create({ code: 'acme', name: 'ACME' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.tenants.state.tenants.length, 0)
    assert.equal(context.tenants.state.audits.length, 0)
  })

  it('rolls back the tenant when audit insertion fails', async () => {
    const context = await createTenantApp()
    context.tenants.faults.failAudit = true
    const response = await context.create({ code: 'acme', name: 'ACME' }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(context.tenants.state.tenants.length, 0)
    assert.equal(context.tenants.state.audits.length, 0)
  })
})
