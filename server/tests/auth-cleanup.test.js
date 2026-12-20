import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAuthCleanupService } from '../src/services/auth-cleanup.service.js'
import { createSessionRepository } from '../src/repositories/session.repository.js'
import { createLoginThrottleRepository } from '../src/repositories/login-throttle.repository.js'
import { runAuthCleanup } from '../src/cli/cleanup-auth.js'

function createCleanupHarness({ sessions = 0, throttles = 0, lock = true, failOnSessionBatch = null } = {}) {
  const state = { sessions, throttles }
  let sessionCalls = 0
  let commits = 0
  let lockReleased = false
  const connection = { state }
  const database = {
    withConnection: async (callback) => callback(connection),
    async withTransaction(callback) {
      const snapshot = { ...connection.state }
      try {
        const result = await callback()
        commits += 1
        return result
      } catch (error) {
        Object.assign(connection.state, snapshot)
        throw error
      }
    }
  }
  const sessionRepository = {
    acquireCleanupLock: async () => lock,
    releaseCleanupLock: async () => { lockReleased = true },
    async deleteExpiredBatch(actual) {
      assert.equal(actual, connection)
      sessionCalls += 1
      if (sessionCalls === failOnSessionBatch) {
        actual.state.sessions = Math.max(0, actual.state.sessions - 500)
        throw new Error('injected cleanup batch failure')
      }
      const deleted = Math.min(500, actual.state.sessions)
      actual.state.sessions -= deleted
      return deleted
    }
  }
  const loginThrottleRepository = {
    async deleteExpiredBatch(actual) {
      const deleted = Math.min(500, actual.state.throttles)
      actual.state.throttles -= deleted
      return deleted
    }
  }
  const service = createAuthCleanupService({ sessionRepository, loginThrottleRepository, database })
  return {
    service,
    state,
    get commits() { return commits },
    get lockReleased() { return lockReleased }
  }
}

describe('authentication data cleanup', () => {
  it('uses the named lock and deletes complete batches in short transactions', async () => {
    const harness = createCleanupHarness({ sessions: 501, throttles: 1 })
    assert.deepEqual(await harness.service.cleanup(), { skipped: false, sessions: 501, throttles: 1 })
    assert.equal(harness.state.sessions, 0)
    assert.equal(harness.state.throttles, 0)
    assert.equal(harness.commits, 3)
    assert.equal(harness.lockReleased, true)
  })

  it('stops after ten batches per table even when more expired rows remain', async () => {
    const harness = createCleanupHarness({ sessions: 5001 })
    const result = await harness.service.cleanup()
    assert.equal(result.sessions, 5000)
    assert.equal(harness.state.sessions, 1)
    assert.equal(harness.commits, 11)
    assert.equal(harness.lockReleased, true)
  })

  it('safely skips overlapping cleanup without deleting rows', async () => {
    const harness = createCleanupHarness({ sessions: 100, throttles: 100, lock: false })
    assert.deepEqual(await harness.service.cleanup(), { skipped: true, sessions: 0, throttles: 0 })
    assert.equal(harness.state.sessions, 100)
    assert.equal(harness.state.throttles, 100)
    assert.equal(harness.commits, 0)
    assert.equal(harness.lockReleased, false)
  })

  it('rolls back a failed batch, retains earlier commits and releases the lock', async () => {
    const harness = createCleanupHarness({ sessions: 1000, failOnSessionBatch: 2 })
    await assert.rejects(harness.service.cleanup(), /injected cleanup batch failure/)
    assert.equal(harness.state.sessions, 500)
    assert.equal(harness.commits, 1)
    assert.equal(harness.lockReleased, true)
  })

  it('uses fixed 500-row deletes and retention longer than active windows', async () => {
    const statements = []
    const executor = {
      async execute(sql) {
        statements.push(sql)
        return [{ affectedRows: 0 }]
      }
    }
    await createSessionRepository({}).deleteExpiredBatch(executor)
    await createLoginThrottleRepository({}).deleteExpiredBatch(executor)
    assert.match(statements[0], /absolute_expires_at < UTC_TIMESTAMP\(6\) - INTERVAL 24 HOUR/)
    assert.match(statements[0], /ORDER BY id ASC LIMIT 500/)
    assert.match(statements[1], /window_started_at < UTC_TIMESTAMP\(6\) - INTERVAL 10 MINUTE/)
    assert.match(statements[1], /ORDER BY id ASC LIMIT 500/)
  })

  it('normalizes named-lock results returned as strings by bigNumberStrings', async () => {
    const repository = createSessionRepository({})
    const executor = {
      async execute(sql) {
        return [[sql.includes('GET_LOCK') ? { lock_acquired: '1' } : { lock_released: '1' }]]
      }
    }
    assert.equal(await repository.acquireCleanupLock(executor), true)
    assert.equal(await repository.releaseCleanupLock(executor), true)
  })

  it('logs only allowlisted error metadata, rethrows the original error and closes the pool', async () => {
    const sensitiveValue = 'password-or-token-must-not-be-logged'
    const failure = new Error(`driver failure containing ${sensitiveValue}`)
    failure.name = 'MysqlError'
    failure.code = 'ER_LOCK_WAIT_TIMEOUT'
    failure.errno = 1205
    failure.sqlState = 'HY000'
    failure.password = sensitiveValue
    failure.config = { headers: { authorization: `Bearer ${sensitiveValue}` } }
    let ended = false
    const entries = []
    const database = {
      pool: {},
      async withConnection() { throw failure },
      end: async () => { ended = true }
    }
    await assert.rejects(runAuthCleanup({
      envLoader: () => ({ LOG_LEVEL: 'error' }),
      databaseFactory: () => database,
      loggerFactory: () => ({
        info() {},
        error(...args) { entries.push(args) }
      })
    }), (error) => error === failure)
    assert.deepEqual(entries, [[{
      errorName: 'MysqlError',
      databaseCode: 'ER_LOCK_WAIT_TIMEOUT',
      databaseErrno: 1205,
      sqlState: 'HY000'
    }, 'authentication cleanup failed']])
    assert.equal(JSON.stringify(entries).includes(sensitiveValue), false)
    assert.equal(ended, true)
  })

  it('always closes the CLI database pool after a skipped run', async () => {
    let ended = false
    const connection = {
      async execute(sql) {
        assert.match(sql, /GET_LOCK\('l1_auth_cleanup', 10\)/)
        return [[{ lock_acquired: 0 }]]
      }
    }
    const database = {
      pool: connection,
      withConnection: async (callback) => callback(connection),
      end: async () => { ended = true }
    }
    const result = await runAuthCleanup({
      envLoader: () => ({ LOG_LEVEL: 'fatal' }),
      databaseFactory: () => database
    })
    assert.deepEqual(result, { skipped: true, sessions: 0, throttles: 0 })
    assert.equal(ended, true)
  })
})
