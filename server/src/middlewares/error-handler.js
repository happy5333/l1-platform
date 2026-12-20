import { AppError } from '../utils/app-error.js'

export function createErrorHandler(logger) {
  return (error, req, res, _next) => {
    if (error.type === 'entity.too.large') {
      res.status(413).json({ code: 4000, message: '请求体过大', data: null })
      return
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      res.status(400).json({ code: 4000, message: '请求参数错误', data: null })
      return
    }
    if (error instanceof AppError && error.isOperational) {
      res.status(error.statusCode).json({ code: error.code, message: error.message, data: error.data })
      return
    }

    logger.error({
      errorName: error.name,
      databaseCode: error.code,
      method: req.method,
      path: req.path
    }, 'unhandled request failure')
    res.status(500).json({ code: 5000, message: '服务器内部错误', data: null })
  }
}
