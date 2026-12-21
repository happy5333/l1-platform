import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createGroupApp, createGroupHarness } from './helpers/group-fakes.js'
import { createTestApp, testConfig } from './helpers/fakes.js'
import request from 'supertest'
import { Buffer } from 'node:buffer'

const endpoints = [
  { method: 'get', path: '/api/system/groups' },
  { method: 'get', path: '/api/system/groups/1' },
  { method: 'get', path: '/api/system/groups/1/tenants' },
  { method: 'post', path: '/api/system/groups', body: { code: 'new-group', name: 'New Group' } },
  { method: 'put', path: '/api/system/groups/1', body: { name: 'New Group' } },
  { method: 'post', path: '/api/system/groups/1/status', body: { status: 'disabled' } },
  { method: 'put', path: '/api/system/tenants/1/groups', body: { groupIds: [] } }
]

function sendEndpoint(app, endpoint, cookie, origin = testConfig.APP_ORIGIN) {
  let operation = request(app)[endpoint.method](endpoint.path)
  if (endpoint.method !== 'get') operation = operation.set('Origin', origin).send(endpoint.body)
  if (cookie) operation = operation.set('Cookie', `l1_session=${cookie}`)
  return operation
}

function seedHarness() {
  return createGroupHarness({
    initialGroups: [{ id: '1', code: 'north', name: '北方' }],
    initialTenants: [{ id: '1', code: 'acme', name: 'ACME' }],
    memberships: [{ tenantId: '1', groupId: '1' }]
  })
}

describe('group security boundaries', () => {
  it('rejects missing and forged credentials on every group operation', async () => {
    const context = await createGroupApp(seedHarness())
    const forged = Buffer.alloc(32, 7).toString('base64url')
    for (const cookie of [null, forged]) {
      for (const endpoint of endpoints) {
        const response = await sendEndpoint(context.app, endpoint, cookie).expect(401)
        assert.equal(response.body.code, 4010)
      }
    }
    assert.equal(context.harness.state.groups[0].status, 'enabled')
    assert.equal(context.harness.state.groupAudits.length, 0)
    assert.equal(context.harness.state.membershipAudits.length, 0)
  })

  it('rejects a non-platform-admin principal without invoking writes', async () => {
    const harness = seedHarness()
    const authService = { authenticate: async () => ({ type: 'other', adminId: '1', account: 'other' }) }
    const app = createTestApp({
      authService,
      tenantService: harness.tenantService,
      groupService: harness.groupService,
      membershipService: harness.membershipService
    })
    const token = Buffer.alloc(32, 9).toString('base64url')
    for (const endpoint of endpoints) {
      const response = await sendEndpoint(app, endpoint, token).expect(403)
      assert.equal(response.body.code, 4030)
    }
    assert.equal(harness.calls.groupUpdates, 0)
    assert.equal(harness.calls.membershipWrites, 0)
    assert.equal(harness.state.groupAudits.length, 0)
  })

  it('rejects writes without the configured Origin header', async () => {
    const context = await createGroupApp(seedHarness())
    for (const endpoint of endpoints.filter((item) => item.method !== 'get')) {
      const response = await sendEndpoint(context.app, endpoint, context.token, 'http://evil.example')
        .expect(403)
      assert.equal(response.body.code, 4031)
    }
    assert.equal(context.harness.state.groupAudits.length, 0)
  })

  it('does not expose audit logs or unsupported verbs', async () => {
    const context = await createGroupApp(seedHarness())
    for (const path of [
      '/api/system/group-audit-logs',
      '/api/system/groups/1/audits',
      '/api/system/group-membership-audit-logs',
      '/api/system/tenants/1/group-audits'
    ]) {
      const response = await context.get(path).expect(404)
      assert.equal(response.body.code, 4040)
    }
    const deleted = await request(context.app)
      .delete('/api/system/groups/1')
      .set('Origin', testConfig.APP_ORIGIN)
      .set('Cookie', `l1_session=${context.token}`)
      .expect(404)
    assert.equal(deleted.body.code, 4040)
    assert.equal(context.harness.state.groups.length, 1)
  })

  it('rejects actorAdminId supplied by the client', async () => {
    const context = await createGroupApp(seedHarness())
    const create = await context.post('/api/system/groups', {
      code: 'other', name: 'Other', actorAdminId: '99'
    }).expect(400)
    assert.ok(Array.isArray(create.body.data.fieldErrors.actorAdminId))

    const replace = await context.put('/api/system/tenants/1/groups', {
      groupIds: [], actorAdminId: '99'
    }).expect(400)
    assert.ok(Array.isArray(replace.body.data.fieldErrors.actorAdminId))
    assert.equal(context.harness.state.memberships.length, 1)
  })
})
