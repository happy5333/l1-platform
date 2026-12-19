import express from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import { env } from './config/env.js'
import { healthRoutes } from './routes/health.routes.js'
import { errorHandler } from './middlewares/error-handler.js'

export const app = express()

app.disable('x-powered-by')
app.set('trust proxy', env.TRUST_PROXY_HOPS)
app.use(helmet())
app.use('/api', rateLimit({ windowMs: 60_000, max: 100, standardHeaders: true, legacyHeaders: false }))
app.use(express.json({ limit: '10kb' }))
app.use('/health', healthRoutes)

app.use((req, res) => {
  res.status(404).json({ code: 4040, message: '接口不存在', data: null })
})

app.use(errorHandler)
