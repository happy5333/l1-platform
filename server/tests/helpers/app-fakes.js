import request from 'supertest'
import { createAppService } from '../../src/services/app.service.js'
import { createAppGrantService } from '../../src/services/app-grant.service.js'
import { createTenantService } from '../../src/services/tenant.service.js'
import { mapGrant } from '../../src/models/app-grant.js'
import { createAuthHarness, createTestApp, passThroughRateLimiter, testConfig } from './fakes.js'

function copyDate(value) {
  return value == null ? null : new Date(value)
}

function compareCreatedDesc(left, right) {
  const timeOrder = right.createdAt.getTime() - left.createdAt.getTime()
  if (timeOrder) return timeOrder
  return BigInt(left.id) > BigInt(right.id) ? -1 : 1
}

function cloneState(state) {
  const copyRows = (rows) => rows.map((row) => ({
    ...row,
    createdAt: copyDate(row.createdAt),
    updatedAt: copyDate(row.updatedAt)
  }))
  return {
    now: copyDate(state.now),
    nextAppId: state.nextAppId,
    nextGrantId: state.nextGrantId,
    nextAuditId: state.nextAuditId,
    apps: copyRows(state.apps),
    tenants: copyRows(state.tenants),
    grants: copyRows(state.grants),
    appAudits: state.appAudits.map((row) => ({ ...row, createdAt: copyDate(row.createdAt) })),
    grantAudits: state.grantAudits.map((row) => ({ ...row, createdAt: copyDate(row.createdAt) }))
  }
}

function uniqueConflictError(key) {
  const error = new Error(`Duplicate entry for key '${key}'`)
  error.errno = 1062
  error.code = 'ER_DUP_ENTRY'
  error.sqlMessage = `Duplicate entry for key '${key}'`
  return error
}

export function createAppHarness({
  initialApps = [],
  initialTenants = [],
  initialGrants = [],
  operationHooks
} = {}) {
  let state = {
    now: new Date('2026-12-21T08:00:00.000Z'),
    nextAppId: 1n,
    nextGrantId: 1n,
    nextAuditId: 1n,
    apps: [],
    tenants: [],
    grants: [],
    appAudits: [],
    grantAudits: []
  }

  for (const tenant of initialTenants) {
    const id = BigInt(tenant.id ?? state.tenants.length + 1)
    state.tenants.push({
      id: id.toString(),
      code: tenant.code,
      name: tenant.name,
      status: tenant.status ?? 'enabled',
      remark: tenant.remark ?? '',
      createdAt: new Date(tenant.createdAt ?? state.now),
      updatedAt: new Date(tenant.updatedAt ?? tenant.createdAt ?? state.now)
    })
  }

  for (const app of initialApps) {
    const id = BigInt(app.id ?? state.nextAppId)
    state.apps.push({
      id: id.toString(),
      code: app.code,
      name: app.name,
      status: app.status ?? 'enabled',
      remark: app.remark ?? '',
      createdAt: new Date(app.createdAt ?? state.now),
      updatedAt: new Date(app.updatedAt ?? app.createdAt ?? state.now)
    })
    if (id >= state.nextAppId) state.nextAppId = id + 1n
  }

  for (const grant of initialGrants) {
    const id = String(grant.id ?? state.nextGrantId)
    state.grants.push({
      id,
      tenantId: String(grant.tenantId),
      appId: String(grant.appId),
      status: grant.status ?? 'enabled',
      createdAt: new Date(grant.createdAt ?? state.now),
      updatedAt: new Date(grant.updatedAt ?? grant.createdAt ?? state.now)
    })
    state.nextGrantId += 1n
  }

  const faults = {
    failAppInsert: false,
    appInsertError: null,
    failAppAudit: false,
    appAuditError: null,
    appAuditFailureOnCall: null,
    failGrantAudit: false,
    grantAuditError: null,
    grantAuditFailureOnCall: null,
    grantInsertConflictRounds: 0,
    grantInsertConflictForever: false,
    grantInsertConflictCreatesRow: true
  }
  const calls = {
    events: [],
    appPrecheckReads: [],
    appLockReads: [],
    appInsertAttempts: 0,
    appAuditInserts: 0,
    appUpdates: 0,
    grantPrecheckReads: 0,
    grantLocks: 0,
    grantInsertAttempts: 0,
    grantAuditInserts: 0,
    grantUpdates: 0,
    tenantPrecheckReads: 0,
    tenantLockReads: 0,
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

  function copyApp(app) {
    if (!app) return null
    return {
      id: app.id,
      code: app.code,
      name: app.name,
      status: app.status,
      remark: app.remark,
      createdAt: copyDate(app.createdAt),
      updatedAt: copyDate(app.updatedAt)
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

  function findApp(currentState, id) {
    return currentState.apps.find((app) => app.id === String(id)) ?? null
  }

  function findTenant(currentState, id) {
    return currentState.tenants.find((tenant) => tenant.id === String(id)) ?? null
  }

  function findGrant(currentState, tenantId, appId) {
    return currentState.grants.find(
      (grant) => grant.tenantId === String(tenantId) && grant.appId === String(appId)
    ) ?? null
  }

  function copyGrant(grant) {
    if (!grant) return null
    return {
      id: grant.id,
      tenantId: grant.tenantId,
      appId: grant.appId,
      status: grant.status,
      createdAt: copyDate(grant.createdAt),
      updatedAt: copyDate(grant.updatedAt)
    }
  }

  function grantView(currentState, grant) {
    const tenant = findTenant(currentState, grant.tenantId)
    const app = findApp(currentState, grant.appId)
    return mapGrant({
      id: grant.id,
      status: grant.status,
      created_at: grant.createdAt,
      updated_at: grant.updatedAt,
      tenant_id: tenant.id,
      tenant_code: tenant.code,
      tenant_name: tenant.name,
      tenant_status: tenant.status,
      app_id: app.id,
      app_code: app.code,
      app_name: app.name,
      app_status: app.status
    })
  }

  function listGrants(currentState, { tenantId, appId }, { status, pageSize, offset }) {
    const filtered = currentState.grants
      .filter((grant) => (tenantId ? grant.tenantId === String(tenantId) : grant.appId === String(appId)))
      .filter((grant) => status === 'all' || grant.status === status)
      .sort(compareCreatedDesc)
    const start = Number(BigInt(offset))
    if (start >= filtered.length) return { items: [], total: filtered.length }
    return {
      items: filtered.slice(start, start + pageSize).map((grant) => grantView(currentState, grant)),
      total: filtered.length
    }
  }

  const tenantRepository = {
    async findById(id, executor) {
      calls.tenantPrecheckReads += 1
      return copyTenant(findTenant(executor?.state ?? state, id))
    },

    async findByIdForUpdate(connection, id) {
      calls.tenantLockReads += 1
      calls.events.push(`tenant_lock:${id}`)
      return copyTenant(findTenant(connection.state, id))
    }
  }

  const appRepository = {
    async list({ keyword, status, pageSize, offset }) {
      const normalized = keyword?.toLowerCase()
      const filtered = state.apps.filter((app) => {
        const keywordMatches = !normalized
          || app.code.toLowerCase().includes(normalized)
          || app.name.toLowerCase().includes(normalized)
        return keywordMatches && (status === 'all' || app.status === status)
      }).sort(compareCreatedDesc)
      const start = Number(BigInt(offset))
      if (start >= filtered.length) return { items: [], total: filtered.length }
      return {
        items: filtered.slice(start, start + pageSize).map((app) => ({
          id: app.id,
          code: app.code,
          name: app.name,
          status: app.status,
          createdAt: copyDate(app.createdAt),
          updatedAt: copyDate(app.updatedAt)
        })),
        total: filtered.length
      }
    },

    async findById(id, executor) {
      calls.appPrecheckReads.push(id)
      return copyApp(findApp(executor?.state ?? state, id))
    },

    async findByIdForUpdate(connection, id) {
      calls.appLockReads.push(id)
      calls.events.push(`app_lock:${id}`)
      return copyApp(findApp(connection.state, id))
    },

    async insert(connection, input) {
      calls.appInsertAttempts += 1
      if (faults.failAppInsert) throw faults.appInsertError ?? new Error('injected app insert failure')
      if (connection.state.apps.some((app) => app.code === input.code)) {
        throw uniqueConflictError('uk_apps_code')
      }
      const app = {
        id: connection.state.nextAppId.toString(),
        code: input.code,
        name: input.name,
        status: 'enabled',
        remark: input.remark ?? '',
        createdAt: copyDate(connection.state.now),
        updatedAt: copyDate(connection.state.now)
      }
      connection.state.nextAppId += 1n
      connection.state.apps.push(app)
      return app.id
    },

    async updateStatus(connection, id, status) {
      calls.appUpdates += 1
      const app = findApp(connection.state, id)
      app.status = status
      app.updatedAt = copyDate(connection.state.now)
      return copyApp(app)
    }
  }

  const grantRepository = {
    async findByTenantAndApp(tenantId, appId, executor) {
      calls.grantPrecheckReads += 1
      return copyGrant(findGrant(executor?.state ?? state, tenantId, appId))
    },

    async findByTenantAndAppForUpdate(connection, tenantId, appId) {
      calls.grantLocks += 1
      calls.events.push(`grant_lock:${tenantId}:${appId}`)
      return copyGrant(findGrant(connection.state, tenantId, appId))
    },

    async insert(connection, { tenantId, appId }) {
      calls.grantInsertAttempts += 1
      const conflict = faults.grantInsertConflictForever || faults.grantInsertConflictRounds > 0
      if (conflict) {
        if (faults.grantInsertConflictRounds > 0) faults.grantInsertConflictRounds -= 1
        if (faults.grantInsertConflictCreatesRow) {
          connection.state.grants.push({
            id: connection.state.nextGrantId.toString(),
            tenantId: String(tenantId),
            appId: String(appId),
            status: 'enabled',
            createdAt: copyDate(connection.state.now),
            updatedAt: copyDate(connection.state.now)
          })
          connection.state.nextGrantId += 1n
        }
        throw uniqueConflictError('uk_tenant_app_grants_tenant_app')
      }
      const grant = {
        id: connection.state.nextGrantId.toString(),
        tenantId: String(tenantId),
        appId: String(appId),
        status: 'enabled',
        createdAt: copyDate(connection.state.now),
        updatedAt: copyDate(connection.state.now)
      }
      connection.state.nextGrantId += 1n
      connection.state.grants.push(grant)
      return grant.id
    },

    async updateStatus(connection, tenantId, appId, status) {
      calls.grantUpdates += 1
      const grant = findGrant(connection.state, tenantId, appId)
      grant.status = status
      grant.updatedAt = copyDate(connection.state.now)
      return copyGrant(grant)
    },

    async listByTenant({ tenantId, status, pageSize, offset }) {
      return listGrants(state, { tenantId }, { status, pageSize, offset })
    },

    async listByApp({ appId, status, pageSize, offset }) {
      return listGrants(state, { appId }, { status, pageSize, offset })
    }
  }

  const appAuditRepository = {
    async insert(connection, payload) {
      calls.appAuditInserts += 1
      if (faults.appAuditFailureOnCall === calls.appAuditInserts) {
        throw faults.appAuditError ?? new Error('injected app audit failure')
      }
      if (faults.failAppAudit) throw faults.appAuditError ?? new Error('injected app audit failure')
      connection.state.appAudits.push({
        ...payload,
        id: String(connection.state.nextAuditId++),
        createdAt: copyDate(connection.state.now)
      })
      return String(connection.state.appAudits.length)
    }
  }

  const grantAuditRepository = {
    async insert(connection, payload) {
      calls.grantAuditInserts += 1
      if (faults.grantAuditFailureOnCall === calls.grantAuditInserts) {
        throw faults.grantAuditError ?? new Error('injected grant audit failure')
      }
      if (faults.failGrantAudit) throw faults.grantAuditError ?? new Error('injected grant audit failure')
      connection.state.grantAudits.push({
        ...payload,
        id: String(connection.state.nextAuditId++),
        createdAt: copyDate(connection.state.now)
      })
      return String(connection.state.grantAudits.length)
    }
  }

  async function afterAppStatusPrecheckBeforeAppLock() {
    calls.events.push('afterAppStatusPrecheckBeforeAppLock')
    if (operationHooks?.afterAppStatusPrecheckBeforeAppLock) {
      await operationHooks.afterAppStatusPrecheckBeforeAppLock()
    }
  }

  async function afterGrantPrecheckBeforeLock() {
    calls.events.push('afterGrantPrecheckBeforeLock')
    if (operationHooks?.afterGrantPrecheckBeforeLock) {
      await operationHooks.afterGrantPrecheckBeforeLock()
    }
  }

  async function afterTenantStatusPrecheckBeforeTenantLock() {
    calls.events.push('afterTenantStatusPrecheckBeforeTenantLock')
    if (operationHooks?.afterTenantStatusPrecheckBeforeTenantLock) {
      await operationHooks.afterTenantStatusPrecheckBeforeTenantLock()
    }
  }

  const noopRepository = {
    async list() { return { items: [], total: 0 } },
    async findById() { return null },
    async findByIdForUpdate() { return null },
    async insert() { throw new Error('not used') },
    async updateStatus() { return null }
  }

  const tenantService = createTenantService({
    tenantRepository,
    tenantAuditRepository: noopRepository,
    groupRepository: noopRepository,
    membershipRepository: noopRepository,
    snapshotRepository: noopRepository,
    withTransaction,
    logger,
    operationHooks: { afterTenantStatusPrecheckBeforeTenantLock }
  })
  const appService = createAppService({
    appRepository,
    appAuditRepository,
    withTransaction,
    operationHooks: { afterAppStatusPrecheckBeforeAppLock }
  })
  const appGrantService = createAppGrantService({
    tenantRepository,
    appRepository,
    grantRepository,
    grantAuditRepository,
    withTransaction,
    logger,
    operationHooks: { afterGrantPrecheckBeforeLock }
  })

  return {
    appService,
    appGrantService,
    tenantService,
    appRepository,
    grantRepository,
    appAuditRepository,
    grantAuditRepository,
    tenantRepository,
    faults,
    calls,
    logger,
    get state() { return state },
    setNow(value) { state.now = new Date(value) }
  }
}

export async function createAppContext(harness = createAppHarness(), { writeRateLimiter } = {}) {
  const auth = await createAuthHarness()
  const token = auth.seedSession()
  const app = createTestApp({
    authService: auth.service,
    tenantService: harness.tenantService,
    appService: harness.appService,
    appGrantService: harness.appGrantService,
    writeRateLimiter: writeRateLimiter ?? passThroughRateLimiter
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
    post: (path, body, options) => send('post', path, { ...options, body })
  }
}
