import { errors } from '../utils/app-error.js'
import {
  buildLoginScopes,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  normalizeIp,
  verifyPassword
} from '../utils/crypto.js'

const WINDOW_MS = 5 * 60 * 1000
const IDLE_TIMEOUT_MS = 30 * 60 * 1000
const ACCOUNT_IP_THRESHOLD = 5
const IP_THRESHOLD = 20
const MAX_RETRIES = 3

function activeFailureCount(throttle, now = throttle.databaseNow) {
  if (!throttle.windowStartedAt || now.getTime() - throttle.windowStartedAt.getTime() >= WINDOW_MS) {
    return 0
  }
  return throttle.failureCount
}

function isRetryableLockError(error) {
  return !error.commitResultUnknown && (error.errno === 1213 || error.errno === 1205)
}

export async function createAuthService({
  adminRepository,
  sessionRepository,
  loginThrottleRepository,
  withTransaction,
  sessionSecret,
  passwordVerifier = verifyPassword,
  virtualPasswordHasher = () => hashPassword('virtual-account-password'),
  sessionTokenFactory = createSessionToken,
  ipNormalizer = normalizeIp,
  logger
}) {
  const virtualPasswordHash = await virtualPasswordHasher()

  async function login({ account, password, sourceIp }) {
    const ip = ipNormalizer(sourceIp)
    const scopes = buildLoginScopes(account, ip)
    const accountPrecheck = await loginThrottleRepository.precheck(scopes.accountIp)
    const ipPrecheck = await loginThrottleRepository.precheck(scopes.ip)
    if (activeFailureCount(accountPrecheck) >= ACCOUNT_IP_THRESHOLD || activeFailureCount(ipPrecheck) >= IP_THRESHOLD) {
      throw errors.loginThrottled()
    }

    const admin = await adminRepository.findCredentialsByAccount(account)
    const passwordMatches = await passwordVerifier(admin?.passwordHash ?? virtualPasswordHash, password)
    const passwordValid = Boolean(admin && passwordMatches)
    const rawToken = passwordValid ? sessionTokenFactory() : null
    const tokenHash = rawToken ? hashSessionToken(sessionSecret, rawToken) : null

    let retries = 0
    let outcome
    while (true) {
      try {
        outcome = await withTransaction(async (connection) => {
          const ipState = await loginThrottleRepository.ensureAndLock(connection, scopes.ip)
          const accountState = await loginThrottleRepository.ensureAndLock(connection, scopes.accountIp)
          const now = ipState.databaseNow
          let ipCount = activeFailureCount(ipState, now)
          let accountCount = activeFailureCount(accountState, now)

          if (ipState.windowStartedAt && ipCount === 0 && now.getTime() - ipState.windowStartedAt.getTime() >= WINDOW_MS) {
            await loginThrottleRepository.resetWindow(connection, scopes.ip, now)
          }
          if (accountState.windowStartedAt && accountCount === 0 && now.getTime() - accountState.windowStartedAt.getTime() >= WINDOW_MS) {
            await loginThrottleRepository.resetWindow(connection, scopes.accountIp, now)
          }

          if (ipCount >= IP_THRESHOLD || accountCount >= ACCOUNT_IP_THRESHOLD) {
            throw errors.loginThrottled()
          }

          if (!passwordValid) {
            await loginThrottleRepository.incrementFailure(connection, scopes.ip)
            await loginThrottleRepository.incrementFailure(connection, scopes.accountIp)
            return { authenticated: false }
          }

          await loginThrottleRepository.clear(connection, scopes.accountIp)
          const session = await sessionRepository.create(connection, admin.id, tokenHash)
          return {
            authenticated: true,
            admin: session.admin,
            absoluteExpiresAt: session.absoluteExpiresAt
          }
        }, { queryTimeoutMs: 5000, lockWaitTimeoutSeconds: 2 })
        break
      } catch (error) {
        if (retries < MAX_RETRIES && isRetryableLockError(error)) {
          retries += 1
          continue
        }
        throw error
      }
    }

    if (!outcome.authenticated) {
      throw errors.invalidCredentials()
    }
    return { ...outcome, rawToken }
  }

  async function authenticate(rawToken) {
    if (!rawToken) throw errors.unauthenticated()
    const tokenHash = hashSessionToken(sessionSecret, rawToken)
    const session = await sessionRepository.findWithAdminByTokenHash(tokenHash)
    if (!session || session.revokedAt) throw errors.unauthenticated()

    const expired = session.databaseNow >= session.absoluteExpiresAt
      || session.databaseNow.getTime() - session.lastSeenAt.getTime() >= IDLE_TIMEOUT_MS
    if (expired) {
      try {
        await sessionRepository.markRevoked(session.sessionId)
      } catch {
        logger?.warn({ sessionId: session.sessionId }, 'failed to mark expired session revoked')
      }
      throw errors.unauthenticated()
    }

    if (!await sessionRepository.touch(session.sessionId)) {
      throw errors.unauthenticated()
    }
    return {
      type: 'platform_admin',
      adminId: session.admin.id,
      account: session.admin.account,
      absoluteExpiresAt: session.absoluteExpiresAt
    }
  }

  async function logout(rawToken) {
    if (!rawToken) return
    const tokenHash = hashSessionToken(sessionSecret, rawToken)
    const session = await sessionRepository.findWithAdminByTokenHash(tokenHash)
    if (!session || session.revokedAt) return
    const expired = session.databaseNow >= session.absoluteExpiresAt
      || session.databaseNow.getTime() - session.lastSeenAt.getTime() >= IDLE_TIMEOUT_MS
    if (expired) {
      try {
        await sessionRepository.markRevoked(session.sessionId)
      } catch {
        logger?.warn({ sessionId: session.sessionId }, 'failed to mark expired session revoked during logout')
      }
      return
    }
    await sessionRepository.revokeValidByTokenHash(tokenHash)
  }

  return { login, authenticate, logout }
}
