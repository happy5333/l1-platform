import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { loadRuntimeEnv } from '../config/env.js'
import { createDatabase } from '../config/database.js'
import { createAdminRepository } from '../repositories/admin.repository.js'
import { createAdminBootstrapService } from '../services/admin-bootstrap.service.js'
import { adminBootstrapSchema } from '../schemas/auth.schema.js'
import { createLogger } from '../utils/logger.js'

export function readHiddenLine(input, output, prompt) {
  return new Promise((resolve, reject) => {
    let value = ''
    output.write(prompt)
    input.setRawMode(true)
    input.setEncoding('utf8')
    input.resume()

    function cleanup() {
      input.off('data', onData)
      input.setRawMode(false)
      input.pause()
    }

    function onData(chunk) {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup()
          output.write('\n')
          reject(new Error('PROMPT_CANCELLED'))
          return
        }
        if (character === '\r' || character === '\n') {
          cleanup()
          output.write('\n')
          resolve(value)
          return
        }
        if (character === '\u007f' || character === '\b') {
          value = Array.from(value).slice(0, -1).join('')
        } else if (character >= ' ' && character !== '\u007f') {
          value += character
        }
      }
    }

    input.on('data', onData)
  })
}

export async function promptForCredentials(input, output) {
  const readline = createInterface({ input, output, terminal: true })
  let account
  try {
    account = await readline.question('管理员账号：')
  } finally {
    readline.close()
  }
  const password = await readHiddenLine(input, output, '密码（输入不回显）：')
  const confirmation = await readHiddenLine(input, output, '再次输入密码：')
  if (password !== confirmation) throw new Error('PASSWORD_CONFIRMATION_MISMATCH')
  return { account, password }
}

export async function runAdminInitialization({
  input = process.stdin,
  output = process.stdout,
  envLoader = loadRuntimeEnv,
  databaseFactory = createDatabase,
  prompt = promptForCredentials
} = {}) {
  const config = envLoader()
  const logger = createLogger(config.LOG_LEVEL)
  if (!input.isTTY || !output.isTTY) throw new Error('TTY_REQUIRED')

  const credentials = await prompt(input, output)
  const parsed = adminBootstrapSchema.safeParse(credentials)
  if (!parsed.success) throw new Error('INVALID_ADMIN_CREDENTIALS')

  const database = databaseFactory(config)
  try {
    const service = createAdminBootstrapService({
      adminRepository: createAdminRepository(database.pool),
      database
    })
    const adminId = await service.initialize(parsed.data)
    logger.info({ adminId }, 'platform administrator initialized')
  } finally {
    await database.end()
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    await runAdminInitialization()
  } catch (error) {
    const messages = {
      TTY_REQUIRED: '必须通过交互式 TTY 执行',
      PASSWORD_CONFIRMATION_MISMATCH: '两次密码不一致',
      INVALID_ADMIN_CREDENTIALS: '账号或密码格式不正确',
      ADMIN_ALREADY_EXISTS: '平台管理员已存在',
      ADMIN_BOOTSTRAP_LOCK_UNAVAILABLE: '另一初始化流程正在执行',
      PROMPT_CANCELLED: '操作已取消'
    }
    process.stderr.write(`管理员初始化失败：${messages[error.message] ?? '未预期错误，请检查服务日志'}\n`)
    process.exitCode = 1
  }
}
