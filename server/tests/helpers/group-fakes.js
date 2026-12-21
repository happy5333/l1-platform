import request from 'supertest'
import { createGroupService } from '../../src/services/group.service.js'
import { createTenantService } from '../../src/services/tenant.service.js'
import { createTenantMembershipService } from '../../src/services/tenant-membership.service.js'
import { createAuthHarness, createTestApp, testConfig } from './fakes.js'

function copyDate(value) {
  return value == null ? null : new Date(value)
}

function compareIdentifiers(left, right) {
  const leftId = BigInt(left)
  const rightId = BigInt(right)
  if (leftId > rightId) return -1
  return leftId < rightId ? 1 : 0
}

function compareCreatedDesc(left, right) {
  const timeOrder = right.createdAt.getTime() - left.createdAt.getTime()
  if (timeOrder) return timeOrder
  return compareIdentifiers(left.id, right.id)
}

function cloneState(state) {
  return {
    now: copyDate(state.now),
    nextTenantId: state.nextTenantId,
    nextGroupId: state.nextGroupId,
    tenants: state.tenants.map((tenant) => ({
      ...tenant,
      createdAt: copyDate(tenant.createdAt),
      updatedAt: copyDate(tenant.updatedAt)
    })),
    groups: state.groups.map((group) => ({
      ...group,
      createdAt: copyDate(group.createdAt),
      updatedAt: copyDate(group.updatedAt)
    })),
    memberships: state.memberships.map((membership) => ({
      ...membership,
      createdAt: copyDate(membership.createdAt)
    })),
    audits: state.audits.map((audit) => ({ ...audit, createdAt: copyDate(audit.createdAt) })),
    groupAudits: state.groupAudits.map((audit) => ({ ...audit, createdAt: copyDate(audit.createdAt) })),
    membershipAudits: state.membershipAudits.map((audit) => ({ ...audit, createdAt: copyDate(audit.createdAt) })),
    snapshots: state.snapshots.map((snapshot) => ({ ...snapshot, createdAt: copyDate(snapshot.createdAt) }))
  }
}

export function createGroupHarness({
  initialTenants = [],
  initialGroups = [],
  memberships = [],
  operationHooks
} = {}) {
  let state = {
    now: new Date('2026-12-20T08:00:00.000Z'),
    nextTenantId: 1n,
    nextGroupId: 1n,
    tenants: [],
    groups: [],
    memberships: [],
    audits: [],
    groupAudits: [],
    membershipAudits: [],
    snapshots: []
  }

  for (const tenant of initialTenants) {
    const id = BigInt(tenant.id ?? state.nextTenantId)
    state.tenants.push({
      id: id.toString(),
      code: tenant.code,
      name: tenant.name,
      status: tenant.status ?? 'enabled',
      remark: tenant.remark ?? '',
      createdAt: new Date(tenant.createdAt ?? state.now),
      updatedAt: new Date(tenant.updatedAt ?? tenant.createdAt ?? state.now)
    })
    if (id >= state.nextTenantId) state.nextTenantId = id + 1n
  }

  for (const group of initialGroups) {
    const id = BigInt(group.id ?? state.nextGroupId)
    state.groups.push({
      id: id.toString(),
      code: group.code,
      name: group.name,
      status: group.status ?? 'enabled',
      remark: group.remark ?? '',
      createdAt: new Date(group.createdAt ?? state.now),
      updatedAt: new Date(group.updatedAt ?? group.createdAt ?? state.now)
    })
    if (id >= state.nextGroupId) state.nextGroupId = id + 1n
  }

  let membershipSequence = 0
  for (const membership of memberships) {
    membershipSequence += 1
    state.memberships.push({
      id: String(membershipSequence),
      tenantId: String(membership.tenantId),
      groupId: String(membership.groupId),
      createdAt: copyDate(state.now)
    })
  }

  const faults = {
    failAudit: false,
    auditError: null,
    insertError: null,
    failGroupInsert: false,
    groupInsertError: null,
    failGroupAudit: false,
    groupAuditError: null,
    groupAuditFailureOnCall: null,
    failMembershipAudit: false,
    membershipAuditError: null,
    membershipAuditFailureOnCall: null,
    failSnapshot: false,
    snapshotError: null,
    snapshotFailureOnCall: null,
    membershipInsertError: null
  }
  const calls = {
    updates: 0,
    touches: 0,
    detailIds: [],
    groupUpdates: 0,
    groupLocks: [],
    groupReadExecutors: [],
    groupLockExecutors: [],
    membershipCountLockExecutors: [],
    membershipAuditAttempts: 0,
    membershipAuditSuccesses: 0,
    membershipWrites: 0,
    events: [],
    warns: []
  }

  const logger = {
    warn(payload, message) {
      calls.warns.push({ payload, message })
    },
    error() {},
    info() {},
    debug() {}
  }

  async function afterDisablePrecheckBeforeGroupLock() {
    calls.events.push('afterDisablePrecheckBeforeGroupLock')
    if (operationHooks?.afterDisablePrecheckBeforeGroupLock) {
      await operationHooks.afterDisablePrecheckBeforeGroupLock()
    }
  }

  let transactionChain = Promise.resolve()
  async function withTransaction(callback) {
    const execution = transactionChain.then(async () => {
      const working = cloneState(state)
      const result = await callback({ state: working })
      state = working
      return result
    })
    transactionChain = execution.catch(() => {})
    return execution
  }

  function membershipCount(currentState, groupId) {
    return currentState.memberships.filter((membership) => membership.groupId === groupId).length
  }

  function tenantGroupCount(currentState, tenantId) {
    return currentState.memberships.filter((membership) => membership.tenantId === tenantId).length
  }

  function findGroup(currentState, id) {
    return currentState.groups.find((group) => group.id === id) ?? null
  }

  function findTenant(currentState, id) {
    return currentState.tenants.find((tenant) => tenant.id === id) ?? null
  }

  function copyGroup(group) {
    if (!group) return null
    return {
      id: group.id,
      code: group.code,
      name: group.name,
      status: group.status,
      remark: group.remark,
      createdAt: copyDate(group.createdAt),
      updatedAt: copyDate(group.updatedAt)
    }
  }

  function copyTenant(tenant) {
    if (!tenant) return null
    return {
      id: tenant.id,
      code: tenant.code,
      name: tenant.name,
      status: tenant.status,
      remark: tenant.remark,
      createdAt: copyDate(tenant.createdAt),
      updatedAt: copyDate(tenant.updatedAt)
    }
  }

  function groupSummary(currentState, tenantId) {
    return currentState.memberships
      .filter((membership) => membership.tenantId === tenantId)
      .sort((left, right) => (BigInt(left.groupId) < BigInt(right.groupId) ? -1 : 1))
      .map((membership) => findGroup(currentState, membership.groupId))
      .filter(Boolean)
      .map((group) => ({ id: group.id, code: group.code, name: group.name, status: group.status }))
  }

  const tenantRepository = {
    async list({ keyword, status, group = 'all', pageSize, offset }) {
      const normalizedKeyword = keyword?.toLowerCase()
      const items = state.tenants.filter((tenant) => {
        const keywordMatches = !normalizedKeyword
          || tenant.code.toLowerCase().includes(normalizedKeyword)
          || tenant.name.toLowerCase().includes(normalizedKeyword)
        const statusMatches = status === 'all' || tenant.status === status
        let groupMatches = true
        if (group === 'unassigned') {
          groupMatches = tenantGroupCount(state, tenant.id) === 0
        } else if (group !== 'all') {
          groupMatches = state.memberships.some(
            (membership) => membership.tenantId === tenant.id && membership.groupId === group
          )
        }
        return keywordMatches && statusMatches && groupMatches
      }).sort(compareCreatedDesc)
      const start = BigInt(offset)
      if (start >= BigInt(items.length)) return { items: [], total: items.length, disabledGroupTenantIds: [] }
      const items2 = items.slice(Number(start), Number(start) + pageSize).map((tenant) => ({
        id: tenant.id,
        code: tenant.code,
        name: tenant.name,
        status: tenant.status,
        createdAt: copyDate(tenant.createdAt),
        updatedAt: copyDate(tenant.updatedAt),
        groupCount: tenantGroupCount(state, tenant.id)
      }))
      return {
        items: items2,
        total: items.length,
        disabledGroupTenantIds: items2
          .filter((tenant) => groupSummary(state, tenant.id).some((group) => group.status === 'disabled'))
          .map((tenant) => tenant.id)
      }
    },

    async findById(id, executor) {
      calls.detailIds.push(id)
      return copyTenant(findTenant(executor?.state ?? state, id))
    },

    async findByIdForUpdate(connection, id) {
      return copyTenant(findTenant(connection.state, id))
    },

    async insert(connection, input) {
      if (faults.insertError) throw faults.insertError
      if (connection.state.tenants.some((tenant) => tenant.code === input.code)) {
        const error = new Error('duplicate tenant code')
        error.errno = 1062
        throw error
      }
      const tenant = {
        id: connection.state.nextTenantId.toString(),
        code: input.code,
        name: input.name,
        status: 'enabled',
        remark: input.remark ?? '',
        createdAt: copyDate(connection.state.now),
        updatedAt: copyDate(connection.state.now)
      }
      connection.state.nextTenantId += 1n
      connection.state.tenants.push(tenant)
      return tenant.id
    },

    async updateStatus(connection, id, status) {
      calls.updates += 1
      const tenant = findTenant(connection.state, id)
      tenant.status = status
      tenant.updatedAt = copyDate(connection.state.now)
      return copyTenant(tenant)
    },

    async touchUpdatedAt(connection, id) {
      calls.touches += 1
      const tenant = findTenant(connection.state, id)
      tenant.updatedAt = copyDate(connection.state.now)
      return copyTenant(tenant)
    }
  }

  const groupRepository = {
    async list({ keyword, status, pageSize, offset }) {
      const normalizedKeyword = keyword?.toLowerCase()
      const items = state.groups.filter((group) => {
        const keywordMatches = !normalizedKeyword
          || group.code.toLowerCase().includes(normalizedKeyword)
          || group.name.toLowerCase().includes(normalizedKeyword)
        return keywordMatches && (status === 'all' || group.status === status)
      }).sort(compareCreatedDesc)
      const start = BigInt(offset)
      if (start >= BigInt(items.length)) return { items: [], total: items.length }
      const rows = items.slice(Number(start), Number(start) + pageSize).map((group) => ({
        id: group.id,
        code: group.code,
        name: group.name,
        status: group.status,
        createdAt: copyDate(group.createdAt),
        updatedAt: copyDate(group.updatedAt),
        tenantCount: membershipCount(state, group.id)
      }))
      return { items: rows, total: items.length }
    },

    async findDetail(id) {
      const group = findGroup(state, id)
      if (!group) return null
      return { ...copyGroup(group), tenantCount: membershipCount(state, id) }
    },

    async findById(id, executor) {
      calls.events.push(`group_read:${id}`)
      calls.groupReadExecutors.push(executor ?? null)
      return copyGroup(findGroup(executor?.state ?? state, id))
    },

    async findByIdForUpdate(connection, id) {
      calls.events.push(`group_lock:${id}`)
      calls.groupLocks.push(id)
      calls.groupLockExecutors.push(connection)
      return copyGroup(findGroup(connection.state, id))
    },

    async insert(connection, { code, name, remark }) {
      if (faults.failGroupInsert) throw new Error('injected group insert failure')
      if (faults.groupInsertError) throw faults.groupInsertError
      if (connection.state.groups.some((group) => group.code === code)) {
        const error = new Error("Duplicate entry 'code' for key 'uk_tenant_groups_code'")
        error.errno = 1062
        error.sqlMessage = `Duplicate entry '${code}' for key 'uk_tenant_groups_code'`
        throw error
      }
      const group = {
        id: connection.state.nextGroupId.toString(),
        code,
        name,
        status: 'enabled',
        remark,
        createdAt: copyDate(connection.state.now),
        updatedAt: copyDate(connection.state.now)
      }
      connection.state.nextGroupId += 1n
      connection.state.groups.push(group)
      return group.id
    },

    async updateFields(connection, id, { name, remark }) {
      calls.groupUpdates += 1
      const group = findGroup(connection.state, id)
      group.name = name
      group.remark = remark
      group.updatedAt = copyDate(connection.state.now)
      return copyGroup(group)
    },

    async updateStatus(connection, id, status) {
      calls.groupUpdates += 1
      const group = findGroup(connection.state, id)
      group.status = status
      group.updatedAt = copyDate(connection.state.now)
      return copyGroup(group)
    }
  }

  const membershipRepository = {
    async listGroupIds(tenantId, executor) {
      const current = executor?.state ?? state
      return current.memberships
        .filter((membership) => membership.tenantId === tenantId)
        .map((membership) => membership.groupId)
        .sort((left, right) => (BigInt(left) < BigInt(right) ? -1 : 1))
    },

    async lockMemberships(connection, tenantId) {
      calls.events.push(`membership_lock:${tenantId}`)
      return connection.state.memberships
        .filter((membership) => membership.tenantId === tenantId)
        .sort((left, right) => (BigInt(left.groupId) < BigInt(right.groupId) ? -1 : 1))
        .map((membership) => ({ id: membership.id, groupId: membership.groupId }))
    },

    async countByGroupId(executor, groupId) {
      return membershipCount(executor?.state ?? state, groupId)
    },

    async countByGroupIdForUpdate(connection, groupId) {
      calls.events.push(`membership_count_lock:${groupId}`)
      calls.membershipCountLockExecutors.push(connection)
      return membershipCount(connection.state, groupId)
    },

    async insert(connection, { tenantId, groupId }) {
      calls.membershipWrites += 1
      if (faults.membershipInsertError) throw faults.membershipInsertError
      if (connection.state.memberships.some(
        (membership) => membership.tenantId === tenantId && membership.groupId === groupId
      )) {
        const error = new Error("Duplicate entry for key 'uk_tenant_group_memberships_tenant_group'")
        error.errno = 1062
        throw error
      }
      connection.state.memberships.push({
        id: String(connection.state.memberships.length + 1),
        tenantId,
        groupId,
        createdAt: copyDate(connection.state.now)
      })
    },

    async remove(connection, { tenantId, groupId }) {
      calls.membershipWrites += 1
      connection.state.memberships = connection.state.memberships.filter(
        (membership) => !(membership.tenantId === tenantId && membership.groupId === groupId)
      )
    },

    async listGroupsForTenant(tenantId, executor) {
      return groupSummary(executor?.state ?? state, tenantId)
    },

    async listTenantsByGroup({ groupId, status, pageSize, offset }) {
      const items = state.memberships
        .filter((membership) => membership.groupId === groupId)
        .map((membership) => findTenant(state, membership.tenantId))
        .filter(Boolean)
        .filter((tenant) => status === 'all' || tenant.status === status)
        .sort(compareCreatedDesc)
      const start = BigInt(offset)
      if (start >= BigInt(items.length)) return { items: [], total: items.length }
      return {
        items: items.slice(Number(start), Number(start) + pageSize).map((tenant) => ({
          id: tenant.id,
          code: tenant.code,
          name: tenant.name,
          status: tenant.status
        })),
        total: items.length
      }
    },

    async readUtcNow(connection) {
      return copyDate(connection.state.now)
    }
  }

  const tenantAuditRepository = {
    async insert(connection, audit) {
      if (faults.failAudit) throw new Error('injected audit failure')
      if (faults.auditError) throw faults.auditError
      connection.state.audits.push({
        id: String(connection.state.audits.length + 1),
        ...audit,
        createdAt: copyDate(connection.state.now)
      })
      return String(connection.state.audits.length)
    }
  }

  let groupAuditCalls = 0
  let membershipAuditCalls = 0
  let snapshotCalls = 0

  const groupAuditRepository = {
    async insert(connection, audit) {
      groupAuditCalls += 1
      if (faults.failGroupAudit || faults.groupAuditFailureOnCall === groupAuditCalls) {
        throw new Error('injected group audit failure')
      }
      if (faults.groupAuditError) throw faults.groupAuditError
      connection.state.groupAudits.push({
        id: String(connection.state.groupAudits.length + 1),
        ...audit,
        createdAt: copyDate(connection.state.now)
      })
      return String(connection.state.groupAudits.length)
    }
  }

  const membershipAuditRepository = {
    async insert(connection, audit) {
      membershipAuditCalls += 1
      calls.membershipAuditAttempts = membershipAuditCalls
      if (faults.failMembershipAudit || faults.membershipAuditFailureOnCall === membershipAuditCalls) {
        throw new Error('injected membership audit failure')
      }
      if (faults.membershipAuditError) throw faults.membershipAuditError
      connection.state.membershipAudits.push({
        id: String(connection.state.membershipAudits.length + 1),
        ...audit
      })
      calls.membershipAuditSuccesses += 1
      return String(connection.state.membershipAudits.length)
    }
  }

  const snapshotRepository = {
    async insert(connection, { tenantAuditLogId, initialGroupIds }) {
      snapshotCalls += 1
      if (faults.failSnapshot || faults.snapshotFailureOnCall === snapshotCalls) {
        throw new Error('injected snapshot failure')
      }
      if (faults.snapshotError) throw faults.snapshotError
      connection.state.snapshots.push({
        id: String(connection.state.snapshots.length + 1),
        tenantAuditLogId,
        initialGroupIds: [...initialGroupIds],
        createdAt: copyDate(connection.state.now)
      })
      return String(connection.state.snapshots.length)
    }
  }

  const tenantService = createTenantService({
    tenantRepository,
    tenantAuditRepository,
    groupRepository,
    membershipRepository,
    snapshotRepository,
    withTransaction,
    logger
  })
  const groupService = createGroupService({
    groupRepository,
    groupAuditRepository,
    membershipRepository,
    withTransaction,
    logger,
    operationHooks: { afterDisablePrecheckBeforeGroupLock }
  })
  const membershipService = createTenantMembershipService({
    tenantRepository,
    groupRepository,
    membershipRepository,
    membershipAuditRepository,
    withTransaction,
    logger
  })

  return {
    service: tenantService,
    tenantService,
    groupService,
    membershipService,
    tenantRepository,
    tenantAuditRepository,
    groupRepository,
    groupAuditRepository,
    membershipRepository,
    membershipAuditRepository,
    snapshotRepository,
    faults,
    calls,
    get state() { return state },
    setNow(value) { state.now = new Date(value) }
  }
}

export async function createGroupApp(harness = createGroupHarness()) {
  const auth = await createAuthHarness()
  const token = auth.seedSession()
  const app = createTestApp({
    authService: auth.service,
    tenantService: harness.tenantService,
    groupService: harness.groupService,
    membershipService: harness.membershipService
  })

  function send(method, path, { body, origin = testConfig.APP_ORIGIN, cookie = token } = {}) {
    let operation = request(app)[method](path)
    if (method !== 'get') operation = operation.set('Origin', origin)
    if (cookie) operation = operation.set('Cookie', `l1_session=${cookie}`)
    if (body !== undefined) operation = operation.send(body)
    return operation
  }

  return {
    auth,
    harness,
    app,
    token,
    get: (path, options) => send('get', path, options),
    post: (path, body, options) => send('post', path, { ...options, body }),
    put: (path, body, options) => send('put', path, { ...options, body })
  }
}
