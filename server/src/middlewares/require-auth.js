import { errors } from '../utils/app-error.js'
import { readSessionCookie } from '../utils/session-cookie.js'

export function requireAuth(authService) {
  return async (req, _res, next) => {
    try {
      req.auth = await authService.authenticate(readSessionCookie(req.headers.cookie))
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function requirePlatformAdmin(req, _res, next) {
  if (req.auth?.type !== 'platform_admin') {
    next(errors.forbidden())
    return
  }
  next()
}
