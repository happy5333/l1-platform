import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createAppMysqlContext, createBarrier, createDeferred } from './app-test-context.js'

const enabled = process.env.RUN_DB_TESTS === '1'

function assertAuditChain(initialStatus, audits, finalStatus) {
  let cursor = initialStatus
  for (const audit of audits) {
    assert.equal(audit.before_status, cursor, 'audit before_status must continue from the previous after_status')
    assert.notEqual(audit.after_status, audit.before_status)
    cursor = audit.after_status
  }
  assert.equal(cursor, finalStatus)
}

describe('SPEC-003 concurrency against real MySQL', { skip: enabled ? false : 'requires RUN_DB_TESTS=1' }, () => {
  let context

  before(async () => {
    context = await createAppMysqlContext()
  })

  after(async () => {
    if (context) await context.close()
  })

  beforeEach(async () => {
    await context.resetData()
  })

  const appTimestamp = async (appId) =>
    (await context.query('SELECT CAST(updated_at AS CHAR) AS updated_at FROM apps WHERE id = ?', [appId]))[0].updated_at

  const grantTimestamp = async (tenantId, appId) =>
    (await context.query(
      'SELECT CAST(updated_at AS CHAR) AS updated_at FROM tenant_app_grants WHERE tenant_id = ? AND app_id = ?',
      [tenantId, appId]
    ))[0].updated_at

  const grantCount = () => context.scalar('SELECT COUNT(*) FROM tenant_app_grants')
  const grantAuditCount = () => context.scalar('SELECT COUNT(*) FROM tenant_app_grant_audit_logs')
  const tenantStatus = async (tenantId) =>
    (await context.query('SELECT status FROM tenants WHERE id = ?', [tenantId]))[0].status
  const appStatus = async (appId) =>
    (await context.query('SELECT status FROM apps WHERE id = ?', [appId]))[0].status

  function pauseAtGrantPrecheck() {
    const entered = createDeferred()
    const release = createDeferred()
    return {
      entered,
      release,
      operationHooks: {
        async afterGrantPrecheckBeforeLock() {
          entered.resolve()
          await release.promise
        }
      }
    }
  }

  function pauseAtAppStatusPrecheck() {
    const entered = createDeferred()
    const release = createDeferred()
    return {
      entered,
      release,
      operationHooks: {
        async afterAppStatusPrecheckBeforeAppLock() {
          entered.resolve()
          await release.promise
        }
      }
    }
  }

  function pauseAtTenantStatusPrecheck() {
    const entered = createDeferred()
    const release = createDeferred()
    return {
      entered,
      release,
      operationHooks: {
        async afterTenantStatusPrecheckBeforeTenantLock() {
          entered.resolve()
          await release.promise
        }
      }
    }
  }

  it('AC-04: one 201 and one 4095 for concurrent identical app codes on the real unique key', async () => {
    const barrier = createBarrier(2)
    const appRepository = {
      ...context.repositories.appRepository,
      async insert(connection, input) {
        await barrier.wait()
        return context.repositories.appRepository.insert(connection, input)
      }
    }
    const api = context.createApi(context.createServices({ appRepository }))
    const responses = await Promise.all([
      api.post('/api/system/apps', { code: 'same-app', name: 'First' }),
      api.post('/api/system/apps', { code: 'same-app', name: 'Second' })
    ])

    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409])
    assert.equal(responses.find((response) => response.status === 409).body.code, 4095)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM apps WHERE code = ?', ['same-app']), 1)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM app_audit_logs'), 1)
  })

  it('AC-06: concurrent app disables converge on one transition, one audit and one timestamp advance', async () => {
    const appId = await context.insertApp('bpc')
    const beforeTimestamp = await appTimestamp(appId)
    const hookBarrier = createBarrier(2)
    let updateCalls = 0
    const appRepository = {
      ...context.repositories.appRepository,
      async updateStatus(...args) {
        updateCalls += 1
        return context.repositories.appRepository.updateStatus(...args)
      }
    }
    const api = context.createApi(context.createServices({
      appRepository,
      operationHooks: { afterAppStatusPrecheckBeforeAppLock: () => hookBarrier.wait() }
    }))

    const responses = await Promise.all([
      api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }),
      api.post(`/api/system/apps/${appId}/status`, { status: 'disabled' })
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    assert.ok(responses.every((response) => response.body.data.status === 'disabled'))
    assert.equal((await context.appRow(appId)).status, 'disabled')
    assert.equal(updateCalls, 1, 'the idempotent request must not run another UPDATE')
    assert.ok(await appTimestamp(appId) > beforeTimestamp, 'updated_at must advance exactly once')
    assert.equal(responses[0].body.data.updatedAt, responses[1].body.data.updatedAt)
    const audits = await context.appAuditRows(appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['app_disable'])
    assertAuditChain('enabled', audits, 'disabled')
  })

  it('AC-10: concurrent identical grant openings produce exactly one record, one audit and one insert', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const hookBarrier = createBarrier(2)
    let insertCalls = 0
    const grantRepository = {
      ...context.repositories.grantRepository,
      async insert(...args) {
        insertCalls += 1
        return context.repositories.grantRepository.insert(...args)
      }
    }
    const api = context.createApi(context.createServices({
      grantRepository,
      operationHooks: { afterGrantPrecheckBeforeLock: () => hookBarrier.wait() }
    }))

    const responses = await Promise.all([
      api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }),
      api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId })
    ])
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201])
    const outcomes = responses.map((response) => response.body.data.outcome).sort()
    assert.deepEqual(outcomes, ['created', 'unchanged'])
    assert.ok(responses.every((response) => response.body.data.currentEffective === true))
    assert.equal(insertCalls, 1)
    assert.equal(responses[0].body.data.updatedAt, responses[1].body.data.updatedAt)
    assert.equal(await grantCount(), 1)
    assert.equal(await grantAuditCount(), 1)
  })

  it('AC-17: concurrent grant disables converge on one transition, one audit and one timestamp advance', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId)
    const beforeTimestamp = await grantTimestamp(tenantId, appId)
    const hookBarrier = createBarrier(2)
    let updateCalls = 0
    const grantRepository = {
      ...context.repositories.grantRepository,
      async updateStatus(...args) {
        updateCalls += 1
        return context.repositories.grantRepository.updateStatus(...args)
      }
    }
    const api = context.createApi(context.createServices({
      grantRepository,
      operationHooks: { afterGrantPrecheckBeforeLock: () => hookBarrier.wait() }
    }))

    const responses = await Promise.all([
      api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {}),
      api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {})
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    assert.ok(responses.every((response) => response.body.data.status === 'disabled'))
    assert.equal((await context.grantRow(tenantId, appId)).status, 'disabled')
    assert.equal(updateCalls, 1, 'the idempotent request must not run another UPDATE')
    assert.ok(await grantTimestamp(tenantId, appId) > beforeTimestamp, 'updated_at must advance exactly once')
    assert.equal(responses[0].body.data.updatedAt, responses[1].body.data.updatedAt)
    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['grant_disable'])
    assertAuditChain('enabled', audits, 'disabled')
  })

  it('AC-17: overlapping grant enable and disable keeps the audit chain contiguous in both lock orders', async () => {
    for (const scenario of [
      { initialStatus: 'disabled', expectedEnableOutcome: 'restored' },
      { initialStatus: 'enabled', expectedEnableOutcome: null }
    ]) {
      await context.resetData()
      const tenantId = await context.insertTenant('acme')
      const appId = await context.insertApp('bpc')
      await context.insertGrant(tenantId, appId, { status: scenario.initialStatus })
      const hookBarrier = createBarrier(2)
      let updateCalls = 0
      const grantRepository = {
        ...context.repositories.grantRepository,
        async updateStatus(...args) {
          updateCalls += 1
          return context.repositories.grantRepository.updateStatus(...args)
        }
      }
      const api = context.createApi(context.createServices({
        grantRepository,
        operationHooks: { afterGrantPrecheckBeforeLock: () => hookBarrier.wait() }
      }))

      const [enableResponse, disableResponse] = await Promise.all([
        api.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }),
        api.post(`/api/system/tenants/${tenantId}/app-grants/${appId}/disable`, {})
      ])
      const label = `initial=${scenario.initialStatus}`
      assert.equal(enableResponse.status, 200, label)
      assert.equal(disableResponse.status, 200, label)
      assert.equal(disableResponse.body.data.status, 'disabled', label)
      if (scenario.expectedEnableOutcome) {
        assert.equal(enableResponse.body.data.outcome, scenario.expectedEnableOutcome, label)
      } else {
        assert.ok(['restored', 'unchanged'].includes(enableResponse.body.data.outcome), label)
      }

      const row = await context.grantRow(tenantId, appId)
      const audits = await context.grantAuditRows(tenantId, appId)
      assertAuditChain(scenario.initialStatus, audits, row.status)
      assert.equal(updateCalls, audits.length, `${label}: every audit corresponds to exactly one status update`)
    }
  })

  it('AC-18 direction A (created): tenant disabled while grant creation is in flight yields 4096 and zero residue', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const pause = pauseAtGrantPrecheck()
    const grantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const tenantApi = context.createApi()

    const grantRequest = grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId })
      .then((response) => response)
    await pause.entered.promise
    await tenantApi.post(`/api/system/tenants/${tenantId}/status`, { status: 'disabled' }).expect(200)
    pause.release.resolve()
    const grantResponse = await grantRequest

    assert.equal(grantResponse.status, 409)
    assert.equal(grantResponse.body.code, 4096)
    assert.equal(grantResponse.body.data, null)
    assert.equal(await grantCount(), 0)
    assert.equal(await grantAuditCount(), 0)
    assert.equal(await tenantStatus(tenantId), 'disabled')
  })

  it('AC-18 direction A (restored): tenant disabled while grant restore is in flight yields 4096 without touching the row', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const beforeTimestamp = await grantTimestamp(tenantId, appId)
    const pause = pauseAtGrantPrecheck()
    const grantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const tenantApi = context.createApi()

    const grantRequest = grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId })
      .then((response) => response)
    await pause.entered.promise
    await tenantApi.post(`/api/system/tenants/${tenantId}/status`, { status: 'disabled' }).expect(200)
    pause.release.resolve()
    const grantResponse = await grantRequest

    assert.equal(grantResponse.status, 409)
    assert.equal(grantResponse.body.code, 4096)
    assert.equal(grantResponse.body.data, null)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'disabled')
    assert.equal(await grantTimestamp(tenantId, appId), beforeTimestamp)
    assert.equal(await grantAuditCount(), 0)
    assert.equal(await tenantStatus(tenantId), 'disabled')
  })

  it('AC-18 direction A (created): app disabled while grant creation is in flight yields 4097 and zero residue', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const pause = pauseAtGrantPrecheck()
    const grantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const appApi = context.createApi()

    const grantRequest = grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId })
      .then((response) => response)
    await pause.entered.promise
    await appApi.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    pause.release.resolve()
    const grantResponse = await grantRequest

    assert.equal(grantResponse.status, 409)
    assert.equal(grantResponse.body.code, 4097)
    assert.equal(grantResponse.body.data, null)
    assert.equal(await grantCount(), 0)
    assert.equal(await grantAuditCount(), 0)
    assert.equal(await appStatus(appId), 'disabled')
  })

  it('AC-18 direction A (restored): app disabled while grant restore is in flight yields 4097 without touching the row', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const beforeTimestamp = await grantTimestamp(tenantId, appId)
    const pause = pauseAtGrantPrecheck()
    const grantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const appApi = context.createApi()

    const grantRequest = grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId })
      .then((response) => response)
    await pause.entered.promise
    await appApi.post(`/api/system/apps/${appId}/status`, { status: 'disabled' }).expect(200)
    pause.release.resolve()
    const grantResponse = await grantRequest

    assert.equal(grantResponse.status, 409)
    assert.equal(grantResponse.body.code, 4097)
    assert.equal(grantResponse.body.data, null)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'disabled')
    assert.equal(await grantTimestamp(tenantId, appId), beforeTimestamp)
    assert.equal(await grantAuditCount(), 0)
    assert.equal(await appStatus(appId), 'disabled')
  })

  it('AC-18 direction B (tenant, created): a grant committed before the tenant lock leaves an enabled record with false effectiveness', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const pause = pauseAtTenantStatusPrecheck()
    const tenantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const grantApi = context.createApi()

    const disableRequest = tenantApi.post(`/api/system/tenants/${tenantId}/status`, { status: 'disabled' })
      .then((response) => response)
    await pause.entered.promise
    const grantResponse = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)
    pause.release.resolve()
    const disableResponse = await disableRequest
    assert.equal(disableResponse.status, 200)

    assert.equal(grantResponse.body.data.currentEffective, true)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'enabled')
    assert.equal(await tenantStatus(tenantId), 'disabled')
    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['grant_create'])
    const listed = await grantApi.get(`/api/system/tenants/${tenantId}/app-grants`).expect(200)
    assert.equal(listed.body.data.items[0].currentEffective, false)
    assert.equal(listed.body.data.items[0].status, 'enabled')
  })

  it('AC-18 direction B (tenant, restored): a grant restored before the tenant lock leaves an enabled record with false effectiveness', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const pause = pauseAtTenantStatusPrecheck()
    const tenantApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const grantApi = context.createApi()

    const disableRequest = tenantApi.post(`/api/system/tenants/${tenantId}/status`, { status: 'disabled' })
      .then((response) => response)
    await pause.entered.promise
    const grantResponse = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    pause.release.resolve()
    const disableResponse = await disableRequest
    assert.equal(disableResponse.status, 200)

    assert.equal(grantResponse.body.data.outcome, 'restored')
    assert.equal(grantResponse.body.data.currentEffective, true)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'enabled')
    assert.equal(await tenantStatus(tenantId), 'disabled')
    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['grant_restore'])
    const listed = await grantApi.get(`/api/system/tenants/${tenantId}/app-grants`).expect(200)
    assert.equal(listed.body.data.items[0].currentEffective, false)
    assert.equal(listed.body.data.items[0].status, 'enabled')
  })

  it('AC-18 direction B (app, created): a grant committed before the app lock leaves an enabled record with false effectiveness', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    const pause = pauseAtAppStatusPrecheck()
    const appApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const grantApi = context.createApi()

    const disableRequest = appApi.post(`/api/system/apps/${appId}/status`, { status: 'disabled' })
      .then((response) => response)
    await pause.entered.promise
    const grantResponse = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(201)
    pause.release.resolve()
    const disableResponse = await disableRequest
    assert.equal(disableResponse.status, 200)

    assert.equal(grantResponse.body.data.currentEffective, true)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'enabled')
    assert.equal(await appStatus(appId), 'disabled')
    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['grant_create'])
    const tenantListed = await grantApi.get(`/api/system/tenants/${tenantId}/app-grants`).expect(200)
    assert.equal(tenantListed.body.data.items[0].currentEffective, false)
    const appListed = await grantApi.get(`/api/system/apps/${appId}/app-grants`).expect(200)
    assert.equal(appListed.body.data.items[0].currentEffective, false)
    assert.equal(appListed.body.data.items[0].status, 'enabled')
  })

  it('AC-18 direction B (app, restored): a grant restored before the app lock leaves an enabled record with false effectiveness', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc')
    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const pause = pauseAtAppStatusPrecheck()
    const appApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const grantApi = context.createApi()

    const disableRequest = appApi.post(`/api/system/apps/${appId}/status`, { status: 'disabled' })
      .then((response) => response)
    await pause.entered.promise
    const grantResponse = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    pause.release.resolve()
    const disableResponse = await disableRequest
    assert.equal(disableResponse.status, 200)

    assert.equal(grantResponse.body.data.outcome, 'restored')
    assert.equal(grantResponse.body.data.currentEffective, true)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'enabled')
    assert.equal(await appStatus(appId), 'disabled')
    const audits = await context.grantAuditRows(tenantId, appId)
    assert.deepEqual(audits.map((audit) => audit.action), ['grant_restore'])
    const appListed = await grantApi.get(`/api/system/apps/${appId}/app-grants`).expect(200)
    assert.equal(appListed.body.data.items[0].currentEffective, false)
    assert.equal(appListed.body.data.items[0].status, 'enabled')
  })

  it('AC-18 app re-enable overlap: grant writes are rejected with 4097 while re-enable is in flight and restore after commit', async () => {
    const tenantId = await context.insertTenant('acme')
    const appId = await context.insertApp('bpc', { status: 'disabled' })
    await context.insertGrant(tenantId, appId, { status: 'disabled' })
    const beforeTimestamp = await grantTimestamp(tenantId, appId)
    const pause = pauseAtAppStatusPrecheck()
    const appApi = context.createApi(context.createServices({ operationHooks: pause.operationHooks }))
    const grantApi = context.createApi()

    const enableRequest = appApi.post(`/api/system/apps/${appId}/status`, { status: 'enabled' })
      .then((response) => response)
    await pause.entered.promise
    const blocked = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(409)
    assert.equal(blocked.body.code, 4097)
    assert.equal(blocked.body.data, null)
    assert.equal((await context.grantRow(tenantId, appId)).status, 'disabled')
    assert.equal(await grantTimestamp(tenantId, appId), beforeTimestamp)
    assert.equal(await grantAuditCount(), 0)
    pause.release.resolve()
    const enableResponse = await enableRequest
    assert.equal(enableResponse.status, 200)
    assert.equal(enableResponse.body.data.status, 'enabled')

    const restored = await grantApi.post(`/api/system/tenants/${tenantId}/app-grants`, { appId }).expect(200)
    assert.equal(restored.body.data.outcome, 'restored')
    assert.equal(restored.body.data.currentEffective, true)
    assert.equal(await grantAuditCount(), 1)
    assertAuditChain('disabled', await context.grantAuditRows(tenantId, appId), 'enabled')
  })
})
