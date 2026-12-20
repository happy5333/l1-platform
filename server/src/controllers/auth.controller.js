import { sessionCookie, clearedSessionCookie, readSessionCookie } from '../utils/session-cookie.js'

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

export function createAuthController({ authService, production }) {
  return {
    login: asyncRoute(async (req, res) => {
      const result = await authService.login({
        ...req.body,
        sourceIp: req.ip
      })
      res.setHeader('Set-Cookie', sessionCookie(result.rawToken, production))
      res.json({
        code: 0,
        message: 'ok',
        data: {
          admin: result.admin,
          absoluteExpiresAt: result.absoluteExpiresAt.toISOString()
        }
      })
    }),

    current(req, res) {
      res.json({
        code: 0,
        message: 'ok',
        data: {
          admin: { id: req.auth.adminId, account: req.auth.account },
          absoluteExpiresAt: req.auth.absoluteExpiresAt.toISOString()
        }
      })
    },

    logout: asyncRoute(async (req, res) => {
      await authService.logout(readSessionCookie(req.headers.cookie))
      res.setHeader('Set-Cookie', clearedSessionCookie(production))
      res.json({ code: 0, message: 'ok', data: null })
    })
  }
}
