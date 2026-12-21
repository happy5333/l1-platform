import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createBarrier, createDeferred, createGroupMysqlContext } from './group-test-context.js'

const enabled = process.env.RUN_DB_TESTS === '1'

function databaseError(errno) {
  const error = new Error(`injected database error ${errno}`)
  error.errno = errno
  error.code = errno === 1213 ? 'ER_LOCK_DEADLOCK' : 'ER_LOCK_WAIT_TIMEOUT'
  return error
}

async function disabledWithMembershipCount(context) {
  return context.scalar(
    `SELECT COUNT(*) FROM tenant_groups g
     WHERE g.status = 'disabled' AND EXISTS
       (SELECT 1 FROM tenant_group_memberships m WHERE m.group_id = g.id)`
  )
}

describe('SPEC-002 real MySQL concurrency', { skip: enabled ? false : 'requires RUN_DB_TESTS=1' }, () => {
  let context

  before(async () => {
    context = await createGroupMysqlContext()
  })

  after(async () => {
    if (context) await context.close()
  })

  beforeEach(async () => {
    await context.resetData()
  })

  it('AC-21-a: opposite input order on two tenants still requests every group lock in ascending order', async () => {
    const tenants = [await context.insertTenant('tenant-a'), await context.insertTenant('tenant-b')]
    const groups = [
      await context.insertGroup('ordered-a'),
      await context.insertGroup('ordered-b'),
      await context.insertGroup('ordered-c')
    ]
    const owners = new Map()
    const requests = new Map()
    const barrier = createBarrier(2)
    const tenantRepository = {
      ...context.repositories.tenantRepository,
      async findByIdForUpdate(connection, id) {
        owners.set(connection.threadId, String(id))
        return context.repositories.tenantRepository.findByIdForUpdate(connection, id)
      }
    }
    const groupRepository = {
      ...context.repositories.groupRepository,
      async findByIdForUpdate(connection, id) {
        const owner = owners.get(connection.threadId)
        assert.ok(owner, 'group lock must belong to an active tenant transaction')
        const tenantRequests = requests.get(owner) ?? []
        tenantRequests.push(String(id))
        requests.set(owner, tenantRequests)
        if (tenantRequests.length === 1) await barrier.wait()
        return context.repositories.groupRepository.findByIdForUpdate(connection, id)
      }
    }
    const api = context.createApi(context.createServices({ tenantRepository, groupRepository }))
    const responses = await Promise.all([
      api.put(`/api/system/tenants/${tenants[0]}/groups`, { groupIds: [...groups].reverse() }),
      api.put(`/api/system/tenants/${tenants[1]}/groups`, { groupIds: [groups[1], groups[2], groups[0]] })
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    for (const tenant of tenants) {
      assert.deepEqual(requests.get(tenant), [...groups].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1))
      assert.deepEqual(await context.membershipIds(tenant), requests.get(tenant))
    }
  })

  it('AC-21-b: a real 1205 maps to 5000 once, without retry or partial business/audit writes', async () => {
    const tenant = await context.insertTenant('lock-timeout')
    const group = await context.insertGroup('locked-group')
    await context.pool.execute("UPDATE tenants SET updated_at = '2026-01-01 00:00:00.000000' WHERE id = ?", [tenant])
    const before = await context.tenantRow(tenant)
    const holder = await context.pool.getConnection()
    let transactions = 0
    try {
      await holder.beginTransaction()
      const [locked] = await holder.execute('SELECT id FROM tenant_groups WHERE id = ? FOR UPDATE', [group])
      assert.equal(locked.length, 1)
      const services = context.createServices({
        withTransaction: async (callback, options) => {
          transactions += 1
          return context.database.withTransaction(callback, options)
        }
      })
      const response = await context.createApi(services)
        .put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] }).expect(500)
      assert.equal(response.body.code, 5000)
      assert.equal(transactions, 1)
      assert.equal(context.logger.errors.at(-1).payload.databaseCode, 'ER_LOCK_WAIT_TIMEOUT')
    } finally {
      await holder.rollback()
      holder.release()
    }
    assert.deepEqual(await context.membershipIds(tenant), [])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 0)
    assert.equal((await context.tenantRow(tenant)).updated_at.getTime(), before.updated_at.getTime())
  })

  it('AC-21-b: injected 1213 on the second audit maps to 5000 without retry and rolls back both differences', async () => {
    const tenant = await context.insertTenant('deadlock-injection')
    const groups = [await context.insertGroup('deadlock-a'), await context.insertGroup('deadlock-b')]
    await context.attach(tenant, groups[0])
    await context.pool.execute("UPDATE tenants SET updated_at = '2026-01-01 00:00:00.000000' WHERE id = ?", [tenant])
    const before = await context.tenantRow(tenant)
    let transactions = 0
    let audits = 0
    const membershipAuditRepository = {
      ...context.repositories.membershipAuditRepository,
      async insert(connection, audit) {
        audits += 1
        if (audits === 2) throw databaseError(1213)
        return context.repositories.membershipAuditRepository.insert(connection, audit)
      }
    }
    const services = context.createServices({
      membershipAuditRepository,
      withTransaction: async (callback, options) => {
        transactions += 1
        return context.database.withTransaction(callback, options)
      }
    })
    const response = await context.createApi(services)
      .put(`/api/system/tenants/${tenant}/groups`, { groupIds: [groups[1]] }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(transactions, 1)
    assert.equal(audits, 2)
    assert.equal(context.logger.errors.at(-1).payload.databaseCode, 'ER_LOCK_DEADLOCK')
    assert.deepEqual(await context.membershipIds(tenant), [groups[0]])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 0)
    assert.equal((await context.tenantRow(tenant)).updated_at.getTime(), before.updated_at.getTime())
  })

  it('AC-21-c / AC-15: precheck, group lock and current count share one connection and see a committed add', async () => {
    const tenant = await context.insertTenant('current-read')
    const group = await context.insertGroup('current-read-group')
    const before = await context.groupRow(group)
    const atPrecheck = createDeferred()
    const releasePrecheck = createDeferred()
    const executors = { reads: [], locks: [], counts: [] }
    const groupRepository = {
      ...context.repositories.groupRepository,
      async findById(id, executor) {
        executors.reads.push(executor)
        return context.repositories.groupRepository.findById(id, executor)
      },
      async findByIdForUpdate(connection, id) {
        executors.locks.push(connection)
        return context.repositories.groupRepository.findByIdForUpdate(connection, id)
      }
    }
    const membershipRepository = {
      ...context.repositories.membershipRepository,
      async countByGroupIdForUpdate(connection, id) {
        executors.counts.push(connection)
        return context.repositories.membershipRepository.countByGroupIdForUpdate(connection, id)
      }
    }
    const disabling = context.createServices({
      groupRepository,
      membershipRepository,
      operationHooks: {
        afterDisablePrecheckBeforeGroupLock: async () => {
          atPrecheck.resolve()
          await releasePrecheck.promise
        }
      }
    })
    const disablePromise = Promise.resolve(
      context.createApi(disabling).post(`/api/system/groups/${group}/status`, { status: 'disabled' })
    )
    try {
      await atPrecheck.promise
      await context.createApi().put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] }).expect(200)
    } finally {
      releasePrecheck.resolve()
    }
    const disableResponse = await disablePromise
    assert.equal(disableResponse.status, 409)
    assert.equal(disableResponse.body.code, 4093)
    assert.equal(executors.reads.length, 1)
    assert.ok(executors.reads[0], 'existence precheck must receive the transaction connection')
    assert.strictEqual(executors.locks[0], executors.reads[0])
    assert.strictEqual(executors.counts[0], executors.reads[0])
    const afterRow = await context.groupRow(group)
    assert.equal(afterRow.status, 'enabled')
    assert.equal(afterRow.updated_at.getTime(), before.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_audit_logs WHERE group_id = ?', [group]), 0)
    assert.deepEqual(await context.membershipIds(tenant), [group])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 1)
  })

  it('AC-22: enable-first, membership-first and true lock competition never leave disabled residual data', async () => {
    for (const scenario of ['enable-first', 'membership-first', 'competing']) {
      const tenant = await context.insertTenant(`ac22-${scenario}`)
      const group = await context.insertGroup(`ac22-${scenario}`, { status: 'disabled' })
      if (scenario === 'enable-first') {
        const api = context.createApi()
        await api.post(`/api/system/groups/${group}/status`, { status: 'enabled' }).expect(200)
        await api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] }).expect(200)
        assert.deepEqual(await context.membershipIds(tenant), [group])
      } else if (scenario === 'membership-first') {
        const api = context.createApi()
        const rejected = await api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] }).expect(409)
        assert.equal(rejected.body.code, 4092)
        await api.post(`/api/system/groups/${group}/status`, { status: 'enabled' }).expect(200)
        assert.deepEqual(await context.membershipIds(tenant), [])
      } else {
        const barrier = createBarrier(2)
        const groupRepository = {
          ...context.repositories.groupRepository,
          async findByIdForUpdate(connection, id) {
            await barrier.wait()
            return context.repositories.groupRepository.findByIdForUpdate(connection, id)
          }
        }
        const api = context.createApi(context.createServices({ groupRepository }))
        const [enableResponse, membershipResponse] = await Promise.all([
          api.post(`/api/system/groups/${group}/status`, { status: 'enabled' }),
          api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] })
        ])
        assert.equal(enableResponse.status, 200)
        assert.ok(membershipResponse.status === 200
          || (membershipResponse.status === 409 && membershipResponse.body.code === 4092))
        assert.deepEqual(await context.membershipIds(tenant), membershipResponse.status === 200 ? [group] : [])
      }
      assert.equal((await context.groupRow(group)).status, 'enabled')
      assert.equal(await disabledWithMembershipCount(context), 0)
      assert.equal(await context.scalar(
        "SELECT COUNT(*) FROM tenant_group_audit_logs WHERE group_id = ? AND action = 'group_enable'", [group]
      ), 1)
    }
  })

  it('AC-15: same-tenant replacements use the locked current set and preserve deterministic difference audits', async () => {
    const tenant = await context.insertTenant('same-tenant')
    const groups = [
      await context.insertGroup('same-a'),
      await context.insertGroup('same-b'),
      await context.insertGroup('same-c')
    ]
    await context.attach(tenant, groups[0])
    const firstAtPreRead = createDeferred()
    const releaseFirst = createDeferred()
    const secondAtTenantLock = createDeferred()
    const firstServices = context.createServices({
      membershipRepository: {
        ...context.repositories.membershipRepository,
        async listGroupIds(id, executor) {
          const result = await context.repositories.membershipRepository.listGroupIds(id, executor)
          firstAtPreRead.resolve()
          await releaseFirst.promise
          return result
        }
      }
    })
    const secondServices = context.createServices({
      tenantRepository: {
        ...context.repositories.tenantRepository,
        async findByIdForUpdate(connection, id) {
          secondAtTenantLock.resolve()
          return context.repositories.tenantRepository.findByIdForUpdate(connection, id)
        }
      }
    })
    const first = Promise.resolve(context.createApi(firstServices)
      .put(`/api/system/tenants/${tenant}/groups`, { groupIds: [groups[0], groups[1]] }))
    await firstAtPreRead.promise
    const second = Promise.resolve(context.createApi(secondServices)
      .put(`/api/system/tenants/${tenant}/groups`, { groupIds: [groups[1], groups[2]] }))
    await secondAtTenantLock.promise
    releaseFirst.resolve()
    const [firstResponse, secondResponse] = await Promise.all([first, second])
    assert.equal(firstResponse.status, 200)
    assert.equal(secondResponse.status, 200)
    assert.deepEqual(await context.membershipIds(tenant), [groups[1], groups[2]].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1))
    const [audits] = await context.pool.execute(
      `SELECT group_id, action, before_group_ids, after_group_ids
       FROM tenant_group_membership_audit_logs WHERE tenant_id = ? ORDER BY id ASC`, [tenant]
    )
    assert.deepEqual(audits.map((row) => [String(row.group_id), row.action]), [
      [groups[1], 'group_membership_add'],
      [groups[0], 'group_membership_remove'],
      [groups[2], 'group_membership_add']
    ])
    assert.deepEqual(audits[0].before_group_ids, [groups[0]])
    assert.deepEqual(audits[0].after_group_ids, [groups[0], groups[1]].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1))
    assert.deepEqual(audits[1].before_group_ids, [groups[0], groups[1]].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1))
    assert.deepEqual(audits[1].after_group_ids, [groups[1], groups[2]].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1))
  })

  it('AC-15: a disable committed before an add makes that add fail with 4092 and no membership writes', async () => {
    const tenant = await context.insertTenant('add-after-disable')
    const group = await context.insertGroup('add-after-disable')
    const atGroupLock = createDeferred()
    const releaseGroupLock = createDeferred()
    const addingServices = context.createServices({
      groupRepository: {
        ...context.repositories.groupRepository,
        async findByIdForUpdate(connection, id) {
          atGroupLock.resolve()
          await releaseGroupLock.promise
          return context.repositories.groupRepository.findByIdForUpdate(connection, id)
        }
      }
    })
    const addPromise = Promise.resolve(context.createApi(addingServices)
      .put(`/api/system/tenants/${tenant}/groups`, { groupIds: [group] }))
    try {
      await atGroupLock.promise
      await context.createApi().post(`/api/system/groups/${group}/status`, { status: 'disabled' }).expect(200)
    } finally {
      releaseGroupLock.resolve()
    }
    const addResponse = await addPromise
    assert.equal(addResponse.status, 409)
    assert.equal(addResponse.body.code, 4092)
    assert.equal((await context.groupRow(group)).status, 'disabled')
    assert.deepEqual(await context.membershipIds(tenant), [])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 0)
  })

  it('AC-08: concurrent identical disable and enable requests each write only the real transition audit', async () => {
    const group = await context.insertGroup('status-race')
    const disableBarrier = createBarrier(2)
    const disabling = context.createServices({
      operationHooks: { afterDisablePrecheckBeforeGroupLock: () => disableBarrier.wait() }
    })
    const disableApi = context.createApi(disabling)
    const disabled = await Promise.all([
      disableApi.post(`/api/system/groups/${group}/status`, { status: 'disabled' }),
      disableApi.post(`/api/system/groups/${group}/status`, { status: 'disabled' })
    ])
    assert.deepEqual(disabled.map((response) => response.status), [200, 200])
    assert.equal((await context.groupRow(group)).status, 'disabled')
    assert.equal(await context.scalar(
      "SELECT COUNT(*) FROM tenant_group_audit_logs WHERE group_id = ? AND action = 'group_disable'", [group]
    ), 1)

    const enableBarrier = createBarrier(2)
    const enabling = context.createServices({
      groupRepository: {
        ...context.repositories.groupRepository,
        async findByIdForUpdate(connection, id) {
          await enableBarrier.wait()
          return context.repositories.groupRepository.findByIdForUpdate(connection, id)
        }
      }
    })
    const enableApi = context.createApi(enabling)
    const enabledRows = await Promise.all([
      enableApi.post(`/api/system/groups/${group}/status`, { status: 'enabled' }),
      enableApi.post(`/api/system/groups/${group}/status`, { status: 'enabled' })
    ])
    assert.deepEqual(enabledRows.map((response) => response.status), [200, 200])
    assert.equal((await context.groupRow(group)).status, 'enabled')
    assert.equal(await context.scalar(
      "SELECT COUNT(*) FROM tenant_group_audit_logs WHERE group_id = ? AND action = 'group_enable'", [group]
    ), 1)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_audit_logs WHERE group_id = ?', [group]), 2)
  })

  it('AC-18: create-versus-disable has one winner in either order and rolls back the losing create', async () => {
    const createFirstGroup = await context.insertGroup('create-first')
    const atDisablePrecheck = createDeferred()
    const releaseDisable = createDeferred()
    const disabling = context.createServices({
      operationHooks: {
        afterDisablePrecheckBeforeGroupLock: async () => {
          atDisablePrecheck.resolve()
          await releaseDisable.promise
        }
      }
    })
    const disablePromise = Promise.resolve(context.createApi(disabling)
      .post(`/api/system/groups/${createFirstGroup}/status`, { status: 'disabled' }))
    try {
      await atDisablePrecheck.promise
      await context.createApi().post('/api/system/tenants', {
        code: 'create-first', name: 'Create First', groupIds: [createFirstGroup]
      }).expect(201)
    } finally {
      releaseDisable.resolve()
    }
    const rejectedDisable = await disablePromise
    assert.equal(rejectedDisable.status, 409)
    assert.equal(rejectedDisable.body.code, 4093)
    assert.equal((await context.groupRow(createFirstGroup)).status, 'enabled')
    const createFirstTenant = await context.scalar('SELECT id FROM tenants WHERE code = ?', ['create-first'])
    assert.deepEqual(await context.membershipIds(createFirstTenant), [createFirstGroup])
    const snapshotCount = await context.scalar('SELECT COUNT(*) FROM tenant_creation_group_snapshots')
    const tenantAuditCount = await context.scalar('SELECT COUNT(*) FROM tenant_audit_logs')
    assert.equal(snapshotCount, 1)
    assert.equal(tenantAuditCount, 1)

    const disableFirstGroup = await context.insertGroup('disable-first')
    const atCreateGroupLock = createDeferred()
    const releaseCreate = createDeferred()
    const creating = context.createServices({
      groupRepository: {
        ...context.repositories.groupRepository,
        async findByIdForUpdate(connection, id) {
          atCreateGroupLock.resolve()
          await releaseCreate.promise
          return context.repositories.groupRepository.findByIdForUpdate(connection, id)
        }
      }
    })
    const createPromise = Promise.resolve(context.createApi(creating).post('/api/system/tenants', {
      code: 'disable-first', name: 'Disable First', groupIds: [disableFirstGroup]
    }))
    try {
      await atCreateGroupLock.promise
      await context.createApi().post(`/api/system/groups/${disableFirstGroup}/status`, { status: 'disabled' }).expect(200)
    } finally {
      releaseCreate.resolve()
    }
    const rejectedCreate = await createPromise
    assert.equal(rejectedCreate.status, 409)
    assert.equal(rejectedCreate.body.code, 4092)
    assert.equal((await context.groupRow(disableFirstGroup)).status, 'disabled')
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenants WHERE code = ?', ['disable-first']), 0)
    assert.deepEqual(await context.membershipIds(createFirstTenant), [createFirstGroup])
    assert.equal(await context.scalar(
      'SELECT COUNT(*) FROM tenant_group_memberships WHERE group_id = ?', [disableFirstGroup]
    ), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_creation_group_snapshots'), snapshotCount)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_audit_logs'), tenantAuditCount)
  })
})
