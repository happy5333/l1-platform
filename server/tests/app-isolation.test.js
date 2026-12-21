import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const projectUrl = new URL('../', import.meta.url)
const sourceUrl = new URL('../src/', import.meta.url)

async function listSourceFiles(directory = sourceUrl) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory)
    if (entry.isDirectory()) {
      files.push(...await listSourceFiles(child))
    } else if (entry.name.endsWith('.js')) {
      files.push(fileURLToPath(child))
    }
  }
  return files
}

describe('app isolation and downstream side effects', () => {
  it('declares no outbound HTTP client dependency', async () => {
    const packageJson = JSON.parse(await readFile(new URL('package.json', projectUrl), 'utf8'))
    const declared = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies })
    for (const forbidden of ['axios', 'node-fetch', 'got', 'undici', 'superagent', 'request', 'ky']) {
      assert.equal(declared.includes(forbidden), false, forbidden)
    }
  })

  it('contains no outbound network API calls under src', async () => {
    const patterns = [
      /\bhttp\.request\b/,
      /\bhttps\.request\b/,
      /\bhttp\.get\b/,
      /\bhttps\.get\b/,
      /\bfetch\s*\(/,
      /\bnet\.connect\b/,
      /\bnet\.createConnection\b/,
      /\bdgram\.createSocket\b/,
      /\bnew\s+WebSocket\b/,
      /\bchild_process\b/,
      /\bexecSync\b/
    ]
    for (const file of await listSourceFiles()) {
      const source = await readFile(file, 'utf8')
      for (const pattern of patterns) {
        assert.doesNotMatch(source, pattern, `${file} matches ${pattern}`)
      }
    }
  })

  it('keeps src/clients free of downstream clients', async () => {
    const clientsUrl = new URL('clients/', sourceUrl)
    try {
      const entries = await readdir(clientsUrl)
      assert.deepEqual(entries.filter((name) => name.endsWith('.js')), [])
    } catch (error) {
      assert.equal(error.code, 'ENOENT')
    }
  })

  it('uses a single database connection configuration fed only by env or TEST_DB_*', async () => {
    const configFiles = (await readdir(new URL('config/', sourceUrl))).filter((name) => name.endsWith('.js'))
    assert.deepEqual(configFiles.sort(), ['database.js', 'env.js'])

    const databaseSource = await readFile(new URL('config/database.js', sourceUrl), 'utf8')
    assert.match(databaseSource, /createPool/)
    assert.equal((databaseSource.match(/createPool/g) ?? []).length, 1)

    const poolCreators = []
    for (const file of await listSourceFiles()) {
      const source = await readFile(file, 'utf8')
      if (/createPool\s*\(/.test(source)) poolCreators.push(file)
    }
    assert.equal(poolCreators.length, 1, poolCreators.join(', '))
    assert.ok(poolCreators[0].endsWith('config/database.js'))

    const envSource = await readFile(new URL('config/env.js', sourceUrl), 'utf8')
    assert.match(envSource, /TEST_DB_/)
  })

  it('keeps app and grant SQL inside repositories and migrations', async () => {
    for (const file of await listSourceFiles()) {
      if (file.includes(`${fileURLToPath(sourceUrl)}repositories`)) continue
      const source = await readFile(file, 'utf8')
      assert.doesNotMatch(source, /FROM\s+tenant_app_grants|INSERT INTO apps|FROM\s+apps\b/, file)
    }
  })
})
