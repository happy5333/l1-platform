import { errors } from '../utils/app-error.js'

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function requireOrigin(appOrigin) {
  return (req, _res, next) => {
    if (!WRITE_METHODS.has(req.method)) {
      next()
      return
    }
    const origin = req.headers.origin
    if (typeof origin !== 'string' || origin !== appOrigin) {
      next(errors.invalidOrigin())
      return
    }
    next()
  }
}
