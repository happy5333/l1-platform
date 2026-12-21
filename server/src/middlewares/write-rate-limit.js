import rateLimit from 'express-rate-limit'

export function createWriteRateLimiter(config) {
  return rateLimit({
    windowMs: config.WRITE_RATE_LIMIT_WINDOW_MS,
    max: config.WRITE_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ code: 4290, message: '请求过于频繁', data: null })
    }
  })
}
