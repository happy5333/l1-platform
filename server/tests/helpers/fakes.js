import { createHmac } from 'node:crypto'
import { createApp } from '../../src/app.js'
import { createAuthService } from '../../src/services/auth.service.js'
import { createTenantService } from '../../src/services/tenant.service.js'
import { createGroupService } from '../../src/services/group.service.js'
import { createTenantMembershipService } from '../../src/services/tenant-membership.service.js'

export const testConfig = Object.freeze({
  NODE_ENV: 'test',
  PORT: 3101,
  LOG_LEVEL: 'fatal',
  TRUST_PROXY_HOPS: 0,
  APP_ORIGIN: 'http://localhost:5181',
  SESSION_SECRET: 'test-session-secret-with-at-least-32-bytes',
  WRITE_RATE_LIMIT_WINDOW_MS: 60_000,
  WRITE_RATE_LIMIT_MAX: 30
})

export const noOpLogger = Object.freeze({
  error() {},
  warn() {},
  info() {},
  debug() {}
})

export const passThroughRateLimiter = (_req, _res, next) => next()

export function createTestApp({
  authService = {},
  tenantService = {},
  groupService = {},
  membershipService = {},
  appService = {},
  appGrantService = {},
  writeRateLimiter = passThroughRateLimiter,
  config = testConfig
} = {}) {
  return createApp({
    config,
    authService,
    tenantService,
    groupService,
    membershipService,
    appService,
    appGrantService,
    logger: noOpLogger,
    apiRateLimiter: passThroughRateLimiter,
    writeRateLimiter
  })
}

function copyDate(value) {
  return value == null ? null : new Date(value)
}

function tokenHash(rawToken) {
  return createHmac('sha256', testConfig.SESSION_SECRET).update(rawToken).digest('hex')
}

function cloneAuthState(state) {
  return {
    now: copyDate(state.now),
    admins: state.admins.map((admin) => ({ ...admin })),
    sessions: state.sessions.map((session) => ({
      ...session,
      lastSeenAt: copyDate(session.lastSeenAt),
      absoluteExpiresAt: copyDate(session.absoluteExpiresAt),
      revokedAt: copyDate(session.revokedAt),
      createdAt: copyDate(session.createdAt)
    })),
    throttles: state.throttles.map((throttle) => ({
      ...throttle,
      windowStartedAt: copyDate(throttle.windowStartedAt)
    }))
  }
}

function sessionView(session, admin, now) {
  return {
    sessionId: session.sessionId,
    admin: { id: admin.id, account: admin.account },
    lastSeenAt: copyDate(session.lastSeenAt),
    absoluteExpiresAt: copyDate(session.absoluteExpiresAt),
    revokedAt: copyDate(session.revokedAt),
    databaseNow: copyDate(now)
  }
}

export async function createAuthHarness({ includeAdmin = true } = {}) {
  let state = {
    admins: includeAdmin
      ? [{ id: '1', account: 'admin', passwordHash: 'test-admin-hash' }]
      : [],
    sessions: [],
    throttles: []
  }
  let transactionChain = Promise.resolve()
  let tokenCounter = 0
  const faults = {
    failIncrementScope: null,
    failPrecheck: false,
    failRevoke: false,
    deadlocks: 0,
    commitErrors: 0
  }
  const calls = {
    verify: 0,
    verifiedHashes: [],
    adminReads: 0,
    sessionCreates: 0,
    touches: 0,
    virtualHashes: 0
  }

  const adminRepository = {
    async findCredentialsByAccount(account) {
      calls.adminReads += 1
      return state.admins.find((admin) => admin.account === account) ?? null
    }
  }

  function findSession(currentState, hash) {
    const session = currentState.sessions.find((candidate) => candidate.tokenHash === hash)
    if (!session) return null
    const admin = currentState.admins.find((candidate) => candidate.id === session.adminId)
    if (!admin) return null
    return { session, admin }
  }

  const sessionRepository = {
    async findWithAdminByTokenHash(hash) {
      const found = findSession(state, hash)
      return found ? sessionView(found.session, found.admin, state.now ?? new Date()) : null
    },

    async create(connection, adminId, hash) {
      calls.sessionCreates += 1
      const admin = connection.state.admins.find((candidate) => candidate.id === adminId)
      const now = connection.state.now
      const session = {
        sessionId: String(connection.state.sessions.length + 1),
        adminId,
        tokenHash: hash,
        lastSeenAt: copyDate(now),
        absoluteExpiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
        revokedAt: null,
        createdAt: copyDate(now)
      }
      connection.state.sessions.push(session)
      return sessionView(session, admin, now)
    },

    async touch(sessionId) {
      calls.touches += 1
      const session = state.sessions.find((candidate) => candidate.sessionId === sessionId)
      const now = state.now
      if (!session || session.revokedAt || now >= session.absoluteExpiresAt
        || now.getTime() - session.lastSeenAt.getTime() >= 30 * 60 * 1000) return false
      session.lastSeenAt = copyDate(now)
      return true
    },

    async markRevoked(sessionId) {
      const session = state.sessions.find((candidate) => candidate.sessionId === sessionId)
      if (session && !session.revokedAt) session.revokedAt = copyDate(state.now)
    },

    async revokeValidByTokenHash(hash) {
      if (faults.failRevoke) throw new Error('injected revoke failure')
      const session = state.sessions.find((candidate) => candidate.tokenHash === hash)
      const now = state.now
      if (!session || session.revokedAt || now >= session.absoluteExpiresAt
        || now.getTime() - session.lastSeenAt.getTime() >= 30 * 60 * 1000) return false
      session.revokedAt = copyDate(now)
      return true
    }
  }

  function throttleView(throttle, scope, now) {
    return {
      ...scope,
      failureCount: throttle?.failureCount ?? 0,
      windowStartedAt: copyDate(throttle?.windowStartedAt),
      databaseNow: copyDate(now)
    }
  }

  function scopeMatches(throttle, scope) {
    return throttle.scopeType === scope.scopeType && throttle.scopeKey === scope.scopeKey
  }

  const loginThrottleRepository = {
    async precheck(scope) {
      if (faults.failPrecheck) throw new Error('injected throttle storage failure')
      const throttle = state.throttles.find((candidate) => scopeMatches(candidate, scope))
      return throttleView(throttle, scope, state.now)
    },

    async ensureAndLock(connection, scope) {
      if (scope.scopeType === 'ip' && faults.deadlocks > 0) {
        faults.deadlocks -= 1
        const error = new Error('injected deadlock')
        error.errno = 1213
        throw error
      }
      let throttle = connection.state.throttles.find((candidate) => scopeMatches(candidate, scope))
      if (!throttle) {
        throttle = { ...scope, failureCount: 0, windowStartedAt: copyDate(connection.state.now) }
        connection.state.throttles.push(throttle)
      }
      return throttleView(throttle, scope, connection.state.now)
    },

    async resetWindow(connection, scope, databaseNow) {
      const throttle = connection.state.throttles.find((candidate) => scopeMatches(candidate, scope))
      throttle.failureCount = 0
      throttle.windowStartedAt = copyDate(databaseNow)
    },

    async incrementFailure(connection, scope) {
      if (faults.failIncrementScope === scope.scopeType) throw new Error('injected increment failure')
      const throttle = connection.state.throttles.find((candidate) => scopeMatches(candidate, scope))
      throttle.failureCount += 1
    },

    async clear(connection, scope) {
      connection.state.throttles = connection.state.throttles.filter((candidate) => !scopeMatches(candidate, scope))
    }
  }

  state.now = new Date('2026-12-20T08:00:00.000Z')
  async function withTransaction(callback) {
    const execution = transactionChain.then(async () => {
      const working = cloneAuthState(state)
      const result = await callback({ state: working })
      if (faults.commitErrors > 0) {
        faults.commitErrors -= 1
        const error = new Error('injected unknown commit result')
        error.commitResultUnknown = true
        throw error
      }
      state = working
      return result
    })
    transactionChain = execution.catch(() => {})
    return execution
  }

  const service = await createAuthService({
    adminRepository,
    sessionRepository,
    loginThrottleRepository,
    withTransaction,
    sessionSecret: testConfig.SESSION_SECRET,
    passwordVerifier: async (hash, password) => {
      calls.verify += 1
      calls.verifiedHashes.push(hash)
      return hash === 'test-admin-hash' && password === 'correct-password'
    },
    virtualPasswordHasher: async () => {
      calls.virtualHashes += 1
      return 'virtual-admin-hash'
    },
    sessionTokenFactory: () => {
      tokenCounter += 1
      return Buffer.alloc(32, tokenCounter).toString('base64url')
    },
    logger: noOpLogger
  })

  return {
    service,
    faults,
    calls,
    get state() { return state },
    setNow(value) { state.now = new Date(value) },
    seedSession({ rawToken = Buffer.alloc(32, 90 + state.sessions.length).toString('base64url'), ...overrides } = {}) {
      const now = state.now
      const session = {
        sessionId: String(state.sessions.length + 1),
        adminId: '1',
        tokenHash: tokenHash(rawToken),
        lastSeenAt: copyDate(now),
        absoluteExpiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000),
        revokedAt: null,
        createdAt: copyDate(now),
        ...overrides
      }
      state.sessions.push(session)
      return rawToken
    },
    scope(scopeType, scopeKey) {
      return state.throttles.find((candidate) => candidate.scopeType === scopeType && candidate.scopeKey === scopeKey)
    }
  }
}

function cloneTenantState(state) {
  return {
    now: copyDate(state.now),
    nextId: state.nextId,
    tenants: state.tenants.map((tenant) => ({
      ...tenant,
      createdAt: copyDate(tenant.createdAt),
      updatedAt: copyDate(tenant.updatedAt)
    })),
    audits: state.audits.map((audit) => ({ ...audit, createdAt: copyDate(audit.createdAt) }))
  }
}

export function createTenantHarness({ initialTenants = [] } = {}) {
  let state = {
    now: new Date('2026-12-20T08:00:00.000Z'),
    nextId: 1n,
    tenants: [],
    audits: []
  }
  for (const tenant of initialTenants) {
    const id = BigInt(tenant.id ?? state.nextId)
    state.tenants.push({
      id: id.toString(),
      code: tenant.code,
      name: tenant.name,
      status: tenant.status ?? 'enabled',
      remark: tenant.remark ?? '',
      createdAt: new Date(tenant.createdAt ?? state.now),
      updatedAt: new Date(tenant.updatedAt ?? tenant.createdAt ?? state.now)
    })
    if (id >= state.nextId) state.nextId = id + 1n
  }

  const faults = { failAudit: false, auditError: null, insertError: null }
  const calls = { updates: 0, detailIds: [] }
  let transactionChain = Promise.resolve()

  async function withTransaction(callback) {
    const execution = transactionChain.then(async () => {
      const working = cloneTenantState(state)
      const result = await callback({ state: working })
      state = working
      return result
    })
    transactionChain = execution.catch(() => {})
    return execution
  }

  function find(currentState, id) {
    return currentState.tenants.find((tenant) => tenant.id === id) ?? null
  }

  const tenantRepository = {
    async list({ keyword, status, pageSize, offset }) {
      const normalizedKeyword = keyword?.toLowerCase()
      const items = state.tenants.filter((tenant) => {
        const keywordMatches = !normalizedKeyword
          || tenant.code.toLowerCase().includes(normalizedKeyword)
          || tenant.name.toLowerCase().includes(normalizedKeyword)
        return keywordMatches && (status === 'all' || tenant.status === status)
      }).sort((left, right) => {
        const timeOrder = right.createdAt.getTime() - left.createdAt.getTime()
        if (timeOrder) return timeOrder
        return BigInt(left.id) > BigInt(right.id) ? -1 : BigInt(left.id) < BigInt(right.id) ? 1 : 0
      })
      const start = BigInt(offset)
      if (start >= BigInt(items.length)) return { items: [], total: items.length }
      const page = items.slice(Number(start), Number(start) + pageSize)
        .map(({ remark: _remark, ...tenant }) => ({ ...tenant }))
      return { items: page, total: items.length }
    },

    async findById(id, executor) {
      calls.detailIds.push(id)
      const tenant = find(executor?.state ?? state, id)
      return tenant ? { ...tenant } : null
    },

    async findByIdForUpdate(connection, id) {
      const tenant = find(connection.state, id)
      return tenant ? { ...tenant } : null
    },

    async insert(connection, input) {
      if (faults.insertError) throw faults.insertError
      if (connection.state.tenants.some((tenant) => tenant.code === input.code)) {
        const error = new Error('duplicate tenant code')
        error.errno = 1062
        throw error
      }
      const tenant = {
        id: connection.state.nextId.toString(),
        code: input.code,
        name: input.name,
        status: 'enabled',
        remark: input.remark,
        createdAt: copyDate(connection.state.now),
        updatedAt: copyDate(connection.state.now)
      }
      connection.state.nextId += 1n
      connection.state.tenants.push(tenant)
      return tenant.id
    },

    async updateStatus(connection, id, status) {
      calls.updates += 1
      const tenant = find(connection.state, id)
      tenant.status = status
      tenant.updatedAt = copyDate(connection.state.now)
      return { ...tenant }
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

  const groupRepository = {
    async findByIdForUpdate() {
      return null
    }
  }
  const membershipRepository = {
    async listGroupsForTenant() {
      return []
    }
  }
  const snapshotRepository = {
    async insert() {
      return '1'
    }
  }

  const service = createTenantService({
    tenantRepository,
    tenantAuditRepository,
    groupRepository,
    membershipRepository,
    snapshotRepository,
    withTransaction
  })
  return {
    service,
    tenantRepository,
    tenantAuditRepository,
    faults,
    calls,
    get state() { return state },
    setNow(value) { state.now = new Date(value) }
  }
}
