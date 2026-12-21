import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import { loadIntegrationEnv } from '../../src/config/env.js'
import { createAppMysqlContext } from './app-test-context.js'

const enabled = process.env.RUN_DB_TESTS === '1'
const serverRootUrl = new URL('../../', import.meta.url)

async function listFiles(url, extension) {
  const entries = await readdir(url, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, url)
    if (entry.isDirectory()) files.push(...await listFiles(child, extension))
    else if (entry.name.endsWith(extension)) files.push(child)
  }
  return files
}

describe('SPEC-003 database scope isolation', { skip: enabled ? false : 'requires RUN_DB_TESTS=1' }, () => {
  let context
  let integrationEnv

  before(async () => {
    integrationEnv = loadIntegrationEnv()
    context = await createAppMysqlContext()
  })

  after(async () => {
    if (context) await context.close()
  })

  it('AC-20: the connection is bound to the dedicated l1_test_ database only', async () => {
    assert.match(integrationEnv.TEST_DB_NAME, /^l1_test_/)
    const [database] = await context.query('SELECT DATABASE() AS current_database')
    assert.equal(database.current_database, integrationEnv.TEST_DB_NAME)

    const [user] = await context.query('SELECT CURRENT_USER() AS db_user_name')
    assert.equal(/^root@/.test(user.db_user_name), false, `runner must not connect as root, got ${user.db_user_name}`)
  })

  it('AC-20: SHOW GRANTS references the test database and nothing else', async (t) => {
    const [user] = await context.query('SELECT CURRENT_USER() AS db_user_name')
    if (/^root@/.test(user.db_user_name)) {
      t.skip(`跳过：runner 使用 root（${user.db_user_name}）`)
      return
    }
    const grants = await context.query('SHOW GRANTS FOR CURRENT_USER()')
    const lines = grants.map((row) => Object.values(row)[0].replace(/\\/g, ''))
    assert.ok(lines.length > 0)
    for (const line of lines) {
      if (/ON \*\.\* TO/.test(line)) {
        assert.match(line, /^GRANT USAGE ON \*\.\*/, `global grant must be USAGE only: ${line}`)
        continue
      }
      assert.ok(line.includes(`\`${integrationEnv.TEST_DB_NAME}\`.`), `grant must target the test database only: ${line}`)
      assert.equal(line.includes('GRANT OPTION'), false, `unexpected grant option: ${line}`)
    }
  })

  it('AC-20: migrations and repositories never qualify names with another schema', async () => {
    const threePart = /\b[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*\b/g
    const files = [
      ...await listFiles(new URL('migrations/', serverRootUrl), '.sql'),
      ...await listFiles(new URL('src/repositories/', serverRootUrl), '.js')
    ]
    assert.ok(files.length >= 8)
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      const matches = source.match(threePart) ?? []
      assert.deepEqual(matches, [], `${fileURLToPath(file)} must not use cross-database qualifiers`)
      assert.doesNotMatch(source, /\binformation_schema\b/, `${fileURLToPath(file)}`)
    }
  })

  it('AC-20: source code contains no hard-coded development or test database name', async () => {
    const files = (await listFiles(new URL('src/', serverRootUrl), '.js'))
      .filter((file) => !fileURLToPath(file).endsWith('src/config/env.js'))
    const names = /l1_platform[a-z0-9_]*|l1_test_[a-z0-9_]*/g
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      for (const match of source.matchAll(names)) {
        const rest = source.slice(match.index + match[0].length)
        assert.doesNotMatch(rest, /^\s*\./, `${fileURLToPath(file)} qualifies schema names with ${match[0]}`)
      }
    }
    const envSource = await readFile(new URL('src/config/env.js', serverRootUrl), 'utf8')
    assert.match(envSource, /startsWith\('l1_test_'\)/, 'env.js must keep validating the l1_test_ prefix')
  })

  it('AC-20: repositories only reach the single pool handed in by composition', async () => {
    const files = await listFiles(new URL('src/repositories/', serverRootUrl), '.js')
    for (const file of files) {
      const source = await readFile(file, 'utf8')
      assert.doesNotMatch(source, /createPool|createConnection|new\s+Client|mysql\./i, fileURLToPath(file))
    }
    const databaseSource = await readFile(new URL('src/config/database.js', serverRootUrl), 'utf8')
    assert.equal((databaseSource.match(/createPool\(/g) ?? []).length, 1)
  })
})
