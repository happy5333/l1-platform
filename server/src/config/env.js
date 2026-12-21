import dotenv from 'dotenv'
import { z } from 'zod'

const originSchema = z.string().min(1).superRefine((value, ctx) => {
  let url
  try {
    url = new URL(value)
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '必须是单一绝对 Origin' })
    return
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== value || url.username || url.password) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '不得包含路径、查询、凭据或通配符' })
  }
})

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  APP_ORIGIN: originSchema,
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).refine((value) => value.toLowerCase() !== 'root', '禁止使用 root 数据库账号'),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),
  SESSION_SECRET: z.string().min(1).refine((value) => Buffer.byteLength(value, 'utf8') >= 32, '至少需要 32 字节'),
  WRITE_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  WRITE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(30)
}).superRefine((value, ctx) => {
  if (value.NODE_ENV === 'production' && !value.APP_ORIGIN.startsWith('https://')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['APP_ORIGIN'], message: '生产环境必须使用 HTTPS Origin' })
  }
})

export function parseEnv(source) {
  return envSchema.parse(source)
}

export function loadRuntimeEnv() {
  dotenv.config()
  return parseEnv(process.env)
}

const integrationRunnerEnvSchema = z.object({
  DOCKER_BIN: z.string().min(1).optional(),
  PATH: z.string().min(1).optional(),
  HOME: z.string().min(1).optional(),
  SystemRoot: z.string().min(1).optional(),
  COMSPEC: z.string().min(1).optional(),
  PATHEXT: z.string().min(1).optional(),
  TEMP: z.string().min(1).optional(),
  TMP: z.string().min(1).optional(),
  WSL_DISTRO_NAME: z.string().min(1).optional(),
  WSL_INTEROP: z.string().min(1).optional(),
  WSLENV: z.string().optional(),
  DOCKER_HOST: z.string().min(1).optional(),
  DOCKER_CONFIG: z.string().min(1).optional(),
  DOCKER_CONTEXT: z.string().min(1).optional()
})

export function parseIntegrationRunnerEnv(source) {
  const { DOCKER_BIN, ...baseEnvironment } = integrationRunnerEnvSchema.parse(source)
  return { dockerBinary: DOCKER_BIN, baseEnvironment }
}

export function loadIntegrationRunnerEnv() {
  return parseIntegrationRunnerEnv(process.env)
}

export function loadIntegrationEnv() {
  const schema = z.object({
    TEST_DB_HOST: z.string().min(1),
    TEST_DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
    TEST_DB_USER: z.string().min(1),
    TEST_DB_PASSWORD: z.string().min(1),
    TEST_DB_NAME: z.string().min(1).regex(/^[a-zA-Z0-9_]+$/).refine(
      (value) => value.startsWith('l1_test_'),
      '集成测试只能使用 l1_test_ 前缀的独立测试库'
    )
  })
  return schema.parse({
    TEST_DB_HOST: process.env.TEST_DB_HOST,
    TEST_DB_PORT: process.env.TEST_DB_PORT,
    TEST_DB_USER: process.env.TEST_DB_USER,
    TEST_DB_PASSWORD: process.env.TEST_DB_PASSWORD,
    TEST_DB_NAME: process.env.TEST_DB_NAME
  })
}
