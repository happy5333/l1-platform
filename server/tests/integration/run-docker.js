import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { loadIntegrationRunnerEnv } from '../../src/config/env.js'

const execFileAsync = promisify(execFile)
const serverRoot = fileURLToPath(new URL('../../', import.meta.url))
const mysqlVariableNames = ['MYSQL_ROOT_PASSWORD', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD']

function createIntegrationRunnerConfig(source, platform = process.platform, pid = process.pid) {
  const isWsl = Boolean(source.baseEnvironment.WSL_DISTRO_NAME)
  const uniqueSuffix = `${pid.toString(36)}${randomBytes(5).toString('hex')}`
  const rootPassword = randomBytes(24).toString('base64url')
  const databasePassword = randomBytes(24).toString('base64url')
  const config = {
    dockerBinary: source.dockerBinary ?? (platform === 'win32' || isWsl ? 'docker.exe' : 'docker'),
    image: 'mysql:8.0',
    containerName: `l1-mysql-it-${uniqueSuffix}`,
    databaseName: `l1_test_${uniqueSuffix}`,
    databaseUser: `l1_it_${randomBytes(6).toString('hex')}`,
    rootPassword,
    databasePassword,
    secrets: [rootPassword, databasePassword],
    baseEnvironment: source.baseEnvironment,
    isWsl,
    inheritedWslEnvironment: source.baseEnvironment.WSLENV
  }
  config.dockerEnvironment = {
    ...config.baseEnvironment,
    MYSQL_ROOT_PASSWORD: config.rootPassword,
    MYSQL_DATABASE: config.databaseName,
    MYSQL_USER: config.databaseUser,
    MYSQL_PASSWORD: config.databasePassword,
    ...(config.isWsl ? {
      WSLENV: [config.inheritedWslEnvironment, ...mysqlVariableNames].filter(Boolean).join(':')
    } : {})
  }
  return config
}

function createIntegrationChildEnvironment(config, port) {
  return {
    ...config.baseEnvironment,
    TEST_DB_HOST: '127.0.0.1',
    TEST_DB_PORT: String(port),
    TEST_DB_USER: config.databaseUser,
    TEST_DB_PASSWORD: config.databasePassword,
    TEST_DB_NAME: config.databaseName,
    RUN_DB_TESTS: '1'
  }
}

const config = createIntegrationRunnerConfig(loadIntegrationRunnerEnv())

function redact(value) {
  return config.secrets.reduce((text, secret) => text.split(secret).join('[redacted]'), String(value))
}

async function docker(args) {
  try {
    return await execFileAsync(config.dockerBinary, args, {
      env: config.dockerEnvironment,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024
    })
  } catch (error) {
    throw new Error(redact(error.stderr || error.message))
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function waitForDatabase(port) {
  const deadline = Date.now() + 120_000
  let lastError
  while (Date.now() < deadline) {
    let connection
    try {
      connection = await mysql.createConnection({
        host: '127.0.0.1',
        port,
        user: config.databaseUser,
        password: config.databasePassword,
        database: config.databaseName,
        connectTimeout: 1500,
        multipleStatements: false,
        allowPublicKeyRetrieval: true
      })
      const [rows] = await connection.query('SELECT VERSION() AS version')
      const version = rows[0].version
      const match = /^8\.0\.(\d+)/.exec(version)
      if (!match || Number(match[1]) < 16) {
        throw new Error(`集成测试需要 MySQL 8.0.16+，实际为 ${version}`)
      }
      process.stdout.write(`临时 MySQL ${version} 已就绪，开始执行真实数据库集成测试。\n`)
      return
    } catch (error) {
      lastError = error
      await delay(1000)
    } finally {
      if (connection) await connection.end().catch(() => {})
    }
  }
  throw new Error(`临时 MySQL 在 120 秒内未就绪（${lastError?.code ?? '未知连接错误'}）`)
}

async function runTests(port) {
  const exitCode = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '--test',
      '--test-concurrency=1',
      'tests/integration/mysql.test.js',
      'tests/integration/group-mysql.test.js',
      'tests/integration/group-concurrency.test.js',
      'tests/integration/app-mysql.test.js',
      'tests/integration/app-concurrency.test.js',
      'tests/integration/app-db-scope.test.js'
    ], {
      cwd: serverRoot,
      env: createIntegrationChildEnvironment(config, port),
      stdio: 'inherit'
    })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (signal) reject(new Error(`集成测试进程被信号 ${signal} 终止`))
      else resolve(code ?? 1)
    })
  })
  if (exitCode !== 0) throw new Error(`真实 MySQL 集成测试失败（退出码 ${exitCode}）`)
}

let containerCreated = false
try {
  await docker([
    'run', '-d',
    '--name', config.containerName,
    '--tmpfs', '/var/lib/mysql:rw,nosuid,nodev,size=1g',
    '-e', 'MYSQL_ROOT_PASSWORD',
    '-e', 'MYSQL_DATABASE',
    '-e', 'MYSQL_USER',
    '-e', 'MYSQL_PASSWORD',
    '-p', '127.0.0.1::3306',
    config.image,
    '--character-set-server=utf8mb4',
    '--collation-server=utf8mb4_general_ci',
    '--default-time-zone=+00:00'
  ])
  containerCreated = true
  const { stdout } = await docker(['port', config.containerName, '3306/tcp'])
  const portMatch = /:(\d+)\s*$/.exec(stdout.trim())
  if (!portMatch) throw new Error('无法解析临时 MySQL 的仅本机映射端口')
  try {
    await waitForDatabase(Number(portMatch[1]))
  } catch (error) {
    const [{ stdout: status }, logs] = await Promise.all([
      docker(['ps', '-a', '--filter', `name=^${config.containerName}$`, '--format', '{{.Status}}']),
      docker(['logs', '--tail', '40', config.containerName])
    ])
    throw new Error(`${error.message}\n容器状态：${status.trim() || '不存在'}\n${redact(`${logs.stdout}${logs.stderr}`).trim()}`)
  }
  await runTests(Number(portMatch[1]))
  process.stdout.write('真实 MySQL 集成测试全部通过。\n')
} catch (error) {
  process.stderr.write(`${redact(error.message)}\n`)
  process.exitCode = 1
} finally {
  if (containerCreated) {
    try {
      await docker(['rm', '-f', config.containerName])
      process.stdout.write('临时 MySQL 容器已删除。\n')
    } catch (error) {
      process.stderr.write(`临时容器清理失败，请检查 ${config.containerName}：${redact(error.message)}\n`)
      process.exitCode = 1
    }
  }
}
