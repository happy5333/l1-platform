import express from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import { healthRoutes } from './routes/health.routes.js'
import { createAuthRoutes } from './routes/auth.routes.js'
import { createTenantRoutes } from './routes/tenant.routes.js'
import { createGroupRoutes } from './routes/group.routes.js'
import { createAppRoutes } from './routes/app.routes.js'
import { requireOrigin } from './middlewares/require-origin.js'
import { createWriteRateLimiter } from './middlewares/write-rate-limit.js'
import { createErrorHandler } from './middlewares/error-handler.js'
import { createLogger } from './utils/logger.js'

export function createApp({
  config,
  authService = {},
  tenantService = {},
  groupService = {},
  membershipService = {},
  appService = {},
  appGrantService = {},
  logger = createLogger(config.LOG_LEVEL),
  apiRateLimiter,
  writeRateLimiter
}) {
  const app = express()
  const limiter = apiRateLimiter ?? rateLimit({
    windowMs: 60_000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ code: 4290, message: '请求过于频繁', data: null })
    }
  })
  const writeLimiter = writeRateLimiter ?? createWriteRateLimiter(config)

  app.disable('x-powered-by')
  app.set('trust proxy', config.TRUST_PROXY_HOPS)
  app.use(helmet())
  app.use('/api', limiter)
  app.use(express.json({ limit: '16kb', strict: true }))
  app.use('/api', requireOrigin(config.APP_ORIGIN))
  app.use('/health', healthRoutes)
  app.use('/api/auth', createAuthRoutes({ authService, production: config.NODE_ENV === 'production' }))
  app.use('/api/system/tenants', createTenantRoutes({
    authService,
    tenantService,
    membershipService,
    appGrantService,
    writeRateLimiter: writeLimiter
  }))
  app.use('/api/system/groups', createGroupRoutes({ authService, groupService }))
  app.use('/api/system/apps', createAppRoutes({
    authService,
    appService,
    appGrantService,
    writeRateLimiter: writeLimiter
  }))

  app.use((req, res) => {
    res.status(404).json({ code: 4040, message: '接口不存在', data: null })
  })
  app.use(createErrorHandler(logger))

  return app
}
