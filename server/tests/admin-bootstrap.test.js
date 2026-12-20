import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { createAdminBootstrapService } from '../src/services/admin-bootstrap.service.js'
import { readHiddenLine, runAdminInitialization } from '../src/cli/init-admin.js'

function createConcurrentBootstrapHarness() {
  let lockTail = Promise.resolve()
  const administrators = []
  const database = {
    withConnection: async (callback) => callback({}),
    withTransaction: async (callback) => callback()
  }
  const repository = {
    async acquireBootstrapLock(connection) {
      const previous = lockTail
      let release
      lockTail = new Promise((resolve) => { release = resolve })
      await previous
      connection.releaseLock = release
      return true
    },
    countForBootstrap: async () => administrators.length,
    async insert(connection, input) {
      administrators.push({ ...input })
      return String(administrators.length)
    },
    async releaseBootstrapLock(connection) { connection.releaseLock(); return true }
  }
  const service = createAdminBootstrapService({
    adminRepository: repository,
    database,
    passwordHasher: async (password) => `hash:${password}`
  })
  return { service, administrators }
}

describe('administrator bootstrap', () => {
  it('hashes before the named lock and transaction and releases the same connection', async () => {
    const events = []
    const connection = { name: 'dedicated' }
    const database = {
      async withConnection(callback) {
        events.push('connection')
        try { return await callback(connection) } finally { events.push('release-connection') }
      },
      async withTransaction(callback, options) {
        assert.equal(options.connection, connection)
        events.push('begin')
        const result = await callback()
        events.push('commit')
        return result
      }
    }
    const repository = {
      async acquireBootstrapLock(actual) { assert.equal(actual, connection); events.push('lock'); return true },
      async countForBootstrap(actual) { assert.equal(actual, connection); events.push('count'); return 0 },
      async insert(actual, input) {
        assert.equal(actual, connection)
        assert.deepEqual(input, { account: 'admin', passwordHash: 'computed-hash' })
        events.push('insert')
        return '1'
      },
      async releaseBootstrapLock(actual) { assert.equal(actual, connection); events.push('unlock'); return true }
    }
    const service = createAdminBootstrapService({
      adminRepository: repository,
      database,
      passwordHasher: async (password) => {
        assert.equal(password, 'correct-password')
        events.push('hash')
        return 'computed-hash'
      }
    })

    assert.equal(await service.initialize({ account: 'admin', password: 'correct-password' }), '1')
    assert.deepEqual(events, ['hash', 'connection', 'lock', 'begin', 'count', 'insert', 'commit', 'unlock', 'release-connection'])
  })

  it('rejects a nonempty administrator table without overwriting it', async () => {
    let inserted = false
    let unlocked = false
    const service = createAdminBootstrapService({
      adminRepository: {
        acquireBootstrapLock: async () => true,
        countForBootstrap: async () => 1,
        insert: async () => { inserted = true },
        releaseBootstrapLock: async () => { unlocked = true }
      },
      database: {
        withConnection: async (callback) => callback({}),
        withTransaction: async (callback) => callback()
      },
      passwordHasher: async () => 'hash'
    })
    await assert.rejects(service.initialize({ account: 'other', password: 'password' }), /ADMIN_ALREADY_EXISTS/)
    assert.equal(inserted, false)
    assert.equal(unlocked, true)
  })

  it('allows exactly one of two different concurrent initializations', async () => {
    const { service, administrators } = createConcurrentBootstrapHarness()
    const inputs = [
      { account: 'admin-one', password: 'password-one' },
      { account: 'admin-two', password: 'password-two' }
    ]
    const results = await Promise.allSettled(inputs.map((input) => service.initialize(input)))
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
    assert.equal(administrators.length, 1)
    const successIndex = results.findIndex((result) => result.status === 'fulfilled')
    assert.equal(administrators[0].account, inputs[successIndex].account)
    assert.equal(administrators[0].passwordHash, `hash:${inputs[successIndex].password}`)
  })

  it('allows exactly one same-account initialization and retains only the winner password hash', async () => {
    const { service, administrators } = createConcurrentBootstrapHarness()
    const inputs = [
      { account: 'admin', password: 'password-one' },
      { account: 'admin', password: 'password-two' }
    ]
    const results = await Promise.allSettled(inputs.map((input) => service.initialize(input)))
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1)
    assert.equal(administrators.length, 1)
    const successIndex = results.findIndex((result) => result.status === 'fulfilled')
    assert.equal(administrators[0].account, 'admin')
    assert.equal(administrators[0].passwordHash, `hash:${inputs[successIndex].password}`)
  })

  it('does not echo hidden password input, including spaces', async () => {
    const input = new PassThrough()
    input.isTTY = true
    input.setRawMode = () => {}
    let outputText = ''
    const output = { isTTY: true, write(chunk) { outputText += chunk } }
    const resultPromise = readHiddenLine(input, output, 'Password: ')
    input.write(' secret password \r')
    assert.equal(await resultPromise, ' secret password ')
    assert.doesNotMatch(outputText, /secret password/)
    assert.match(outputText, /^Password: \n$/)
  })

  it('does not open a database when confirmation fails', async () => {
    let databaseCreated = false
    await assert.rejects(runAdminInitialization({
      input: { isTTY: true },
      output: { isTTY: true },
      envLoader: () => ({ LOG_LEVEL: 'fatal' }),
      prompt: async () => { throw new Error('PASSWORD_CONFIRMATION_MISMATCH') },
      databaseFactory: () => { databaseCreated = true }
    }), /PASSWORD_CONFIRMATION_MISMATCH/)
    assert.equal(databaseCreated, false)
  })
})
