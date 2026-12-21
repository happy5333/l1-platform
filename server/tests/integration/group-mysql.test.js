import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createBarrier, createGroupMysqlContext } from './group-test-context.js'

const enabled = process.env.RUN_DB_TESTS === '1'
const defaultQuery = { keyword: undefined, status: 'all', group: 'all', page: 1, pageSize: 100 }
const groupQuery = { keyword: undefined, status: 'all', page: 1, pageSize: 100 }
const sortIds = (ids) => [...ids].sort((left, right) => BigInt(left) < BigInt(right) ? -1 : 1)

function databaseError(errno) {
  const error = new Error(`injected database error ${errno}`)
  error.errno = errno
  error.code = errno === 1213 ? 'ER_LOCK_DEADLOCK' : 'ER_LOCK_WAIT_TIMEOUT'
  return error
}

describe('SPEC-002 real MySQL integration', { skip: enabled ? false : 'requires RUN_DB_TESTS=1' }, () => {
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

  it('AC-02: concurrent identical group codes produce one 201 and one 4091 on the real unique key', async () => {
    const barrier = createBarrier(2)
    const groupRepository = {
      ...context.repositories.groupRepository,
      async insert(connection, input) {
        await barrier.wait()
        return context.repositories.groupRepository.insert(connection, input)
      }
    }
    const api = context.createApi(context.createServices({ groupRepository }))
    const responses = await Promise.all([
      api.post('/api/system/groups', { code: 'same-code', name: 'First' }),
      api.post('/api/system/groups', { code: 'same-code', name: 'Second' })
    ])
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409])
    assert.equal(responses.find((response) => response.status === 409).body.code, 4091)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_groups WHERE code = ?', ['same-code']), 1)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_audit_logs'), 1)
  })

  it('AC-20: direct dirty rows remain fully readable with bounded warnings and legal convergence audits', async () => {
    const dirtyTenant = await context.insertTenant('dirty')
    const disabledGroups = [
      await context.insertGroup('disabled-a', { status: 'disabled', remark: 'preserved-a' }),
      await context.insertGroup('disabled-b', { status: 'disabled', remark: 'preserved-b' })
    ]
    for (const groupId of disabledGroups) await context.attach(dirtyTenant, groupId)

    const tenant = await context.insertTenant('four-groups')
    const groups = []
    for (const code of ['group-a', 'group-b', 'group-c']) {
      const groupId = await context.insertGroup(code)
      groups.push(groupId)
      await context.attach(tenant, groupId)
    }
    const fourth = await context.insertGroup('group-d')
    groups.push(fourth)
    await context.attach(tenant, fourth)
    assert.equal((await context.membershipIds(tenant)).length, 4, 'the direct fourth membership must be allowed')
    await assert.rejects(context.attach(tenant, groups[0]), (error) => {
      assert.equal(error.errno, 1062)
      return true
    })

    const services = context.createServices()
    const api = context.createApi(services)
    const readWithWarning = async (operation, execute) => {
      context.logger.clear()
      const response = await execute()
      assert.equal(response.status, 200)
      const warnings = context.logger.warnings.filter((entry) => entry.payload.operation === operation)
      assert.equal(warnings.length, 1, `${operation} must emit one aggregate warning`)
      return { response, warning: warnings[0] }
    }

    const groupList = await readWithWarning('group.list', () => api.get('/api/system/groups'))
    const dirtyRows = groupList.response.body.data.items.filter((group) => disabledGroups.includes(group.id))
    assert.equal(dirtyRows.length, 2)
    assert.deepEqual(dirtyRows.map((group) => group.tenantCount), [1, 1])
    assert.deepEqual([...groupList.warning.payload.groupIds].sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1), sortIds(disabledGroups))

    const detail = await readWithWarning('group.detail', () => api.get(`/api/system/groups/${disabledGroups[0]}`))
    assert.equal(detail.response.body.data.status, 'disabled')
    assert.equal(detail.response.body.data.remark, 'preserved-a')
    assert.equal(detail.response.body.data.tenantCount, 1)

    const groupTenants = await readWithWarning('group.tenants.list',
      () => api.get(`/api/system/groups/${disabledGroups[0]}/tenants`))
    assert.equal(groupTenants.response.body.data.total, 1)
    assert.equal(groupTenants.response.body.data.items[0].code, 'dirty')

    const tenantList = await readWithWarning('tenant.list', () => api.get('/api/system/tenants?keyword=dirty'))
    assert.equal(tenantList.response.body.data.total, 1)
    assert.equal(tenantList.response.body.data.items[0].groupCount, 2)
    assert.equal('disabledGroupTenantIds' in tenantList.response.body.data, false)
    assert.deepEqual(tenantList.warning.payload.tenantIds, [dirtyTenant])

    const tenantDetail = await readWithWarning('tenant.detail', () => api.get(`/api/system/tenants/${dirtyTenant}`))
    assert.deepEqual(tenantDetail.response.body.data.groups.map((group) => group.id), sortIds(disabledGroups))
    assert.ok(tenantDetail.response.body.data.groups.every((group) => group.status === 'disabled'))

    const beforeRejected = await context.tenantRow(tenant)
    const rejected = await api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: groups }).expect(400)
    assert.equal(rejected.body.code, 4000)
    assert.deepEqual(await context.membershipIds(tenant), sortIds(groups))
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 0)
    assert.equal((await context.tenantRow(tenant)).updated_at.getTime(), beforeRejected.updated_at.getTime())

    const target = sortIds([groups[1], groups[3]])
    const converged = await api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: target }).expect(200)
    assert.deepEqual(converged.body.data.groups.map((group) => group.id), target)
    assert.deepEqual(await context.membershipIds(tenant), target)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 2)
    const [auditRows] = await context.pool.execute(
      `SELECT action, before_group_ids, after_group_ids FROM tenant_group_membership_audit_logs
       WHERE tenant_id = ? ORDER BY group_id ASC`, [tenant]
    )
    assert.deepEqual(auditRows.map((row) => row.action), ['group_membership_remove', 'group_membership_remove'])
    for (const row of auditRows) {
      assert.deepEqual(row.before_group_ids, sortIds(groups))
      assert.deepEqual(row.after_group_ids, target)
    }
    const afterConverged = await context.tenantRow(tenant)
    assert.ok(afterConverged.updated_at.getTime() > beforeRejected.updated_at.getTime())

    await api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: target }).expect(200)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 2)
    assert.equal((await context.tenantRow(tenant)).updated_at.getTime(), afterConverged.updated_at.getTime())

    const directDetail = await services.groupService.getById(disabledGroups[0])
    assert.equal(directDetail.tenantCount, 1)
    const directList = await services.tenantService.list(defaultQuery)
    assert.ok(directList.items.find((item) => item.id === dirtyTenant))
    const directGroupList = await services.groupService.list(groupQuery)
    assert.ok(directGroupList.items.every((group) => group.tenantCount >= 0))
  })

  it('AC-20: two real transactions replacing different triples never create a fourth membership or 1213', async () => {
    const tenant = await context.insertTenant('triple-race')
    const groups = []
    for (const code of ['triple-a', 'triple-b', 'triple-c', 'triple-d']) {
      groups.push(await context.insertGroup(code))
    }
    const barrier = createBarrier(2)
    const tenantRepository = {
      ...context.repositories.tenantRepository,
      async findByIdForUpdate(connection, id) {
        await barrier.wait()
        return context.repositories.tenantRepository.findByIdForUpdate(connection, id)
      }
    }
    const api = context.createApi(context.createServices({ tenantRepository }))
    const responses = await Promise.all([
      api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: groups.slice(0, 3) }),
      api.put(`/api/system/tenants/${tenant}/groups`, { groupIds: groups.slice(1, 4).reverse() })
    ])
    assert.deepEqual(responses.map((response) => response.status), [200, 200])
    const finalIds = await context.membershipIds(tenant)
    assert.equal(finalIds.length, 3)
    assert.ok([
      sortIds(groups.slice(0, 3)).join(','),
      sortIds(groups.slice(1, 4)).join(',')
    ].includes(finalIds.join(',')))
    const auditCount = await context.scalar(
      'SELECT COUNT(*) FROM tenant_group_membership_audit_logs WHERE tenant_id = ?', [tenant]
    )
    assert.ok(auditCount >= 3)
  })

  it('AC-16: group create and update audit failures roll back every field and timestamp', async () => {
    const failingAudit = { insert: async () => { throw databaseError(1205) } }
    const api = context.createApi(context.createServices({ groupAuditRepository: failingAudit }))
    const created = await api.post('/api/system/groups', { code: 'audit-create', name: 'Create' }).expect(500)
    assert.equal(created.body.code, 5000)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_groups'), 0)

    const groupId = await context.insertGroup('audit-update', { name: 'Before', remark: 'before-remark' })
    await context.pool.execute("UPDATE tenant_groups SET updated_at = '2026-01-01 00:00:00.000000' WHERE id = ?", [groupId])
    const before = await context.groupRow(groupId)
    const updated = await api.put(`/api/system/groups/${groupId}`, { name: 'After', remark: 'after-remark' }).expect(500)
    assert.equal(updated.body.code, 5000)
    const afterRow = await context.groupRow(groupId)
    assert.equal(afterRow.name, before.name)
    assert.equal(afterRow.remark, before.remark)
    assert.equal(afterRow.updated_at.getTime(), before.updated_at.getTime())
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_audit_logs'), 0)
  })

  it('AC-16: both enable and disable audit failures restore status and updated_at', async () => {
    for (const target of ['disabled', 'enabled']) {
      const groupId = await context.insertGroup(`audit-${target}`, {
        status: target === 'disabled' ? 'enabled' : 'disabled'
      })
      await context.pool.execute("UPDATE tenant_groups SET updated_at = '2026-01-01 00:00:00.000000' WHERE id = ?", [groupId])
      const before = await context.groupRow(groupId)
      const api = context.createApi(context.createServices({
        groupAuditRepository: { insert: async () => { throw databaseError(1205) } }
      }))
      const response = await api.post(`/api/system/groups/${groupId}/status`, { status: target }).expect(500)
      assert.equal(response.body.code, 5000)
      const afterRow = await context.groupRow(groupId)
      assert.equal(afterRow.status, before.status)
      assert.equal(afterRow.updated_at.getTime(), before.updated_at.getTime())
    }
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_audit_logs'), 0)
  })

  it('AC-16: tenant creation snapshot failure rolls back tenant, memberships, audit and snapshot', async () => {
    const groupId = await context.insertGroup('snapshot-group')
    const api = context.createApi(context.createServices({
      snapshotRepository: { insert: async () => { throw databaseError(1205) } }
    }))
    const response = await api.post('/api/system/tenants', {
      code: 'snapshot-tenant', name: 'Snapshot', groupIds: [groupId]
    }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenants WHERE code = ?', ['snapshot-tenant']), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_memberships'), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_audit_logs'), 0)
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_creation_group_snapshots'), 0)
  })

  it('AC-16: the second real membership audit fails after one success and rolls back all differences', async () => {
    const tenant = await context.insertTenant('second-audit')
    const groups = [
      await context.insertGroup('audit-a'),
      await context.insertGroup('audit-b'),
      await context.insertGroup('audit-c')
    ]
    await context.attach(tenant, groups[0])
    await context.pool.execute("UPDATE tenants SET updated_at = '2026-01-01 00:00:00.000000' WHERE id = ?", [tenant])
    const before = await context.tenantRow(tenant)
    let attempts = 0
    let successes = 0
    const membershipAuditRepository = {
      ...context.repositories.membershipAuditRepository,
      async insert(connection, audit) {
        attempts += 1
        if (attempts === 2) throw databaseError(1213)
        const result = await context.repositories.membershipAuditRepository.insert(connection, audit)
        successes += 1
        return result
      }
    }
    const api = context.createApi(context.createServices({ membershipAuditRepository }))
    const response = await api.put(`/api/system/tenants/${tenant}/groups`, {
      groupIds: [groups[1], groups[2]]
    }).expect(500)
    assert.equal(response.body.code, 5000)
    assert.equal(attempts, 2)
    assert.equal(successes, 1)
    assert.deepEqual(await context.membershipIds(tenant), [groups[0]])
    assert.equal(await context.scalar('SELECT COUNT(*) FROM tenant_group_membership_audit_logs'), 0)
    assert.equal((await context.tenantRow(tenant)).updated_at.getTime(), before.updated_at.getTime())
  })
})
