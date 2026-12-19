import { logger } from '../utils/logger.js'

export function errorHandler(err, req, res, _next) {
  logger.error({ err, method: req.method, path: req.path }, 'request failed')
  res.status(500).json({
    code: 5000,
    message: '服务器内部错误',
    data: null
  })
}
