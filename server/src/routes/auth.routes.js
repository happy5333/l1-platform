import { Router } from 'express'
import { createAuthController } from '../controllers/auth.controller.js'
import { validate } from '../middlewares/validate.js'
import { requireAuth, requirePlatformAdmin } from '../middlewares/require-auth.js'
import { loginSchema } from '../schemas/auth.schema.js'

export function createAuthRoutes({ authService, production }) {
  const router = Router()
  const controller = createAuthController({ authService, production })
  const authenticated = [requireAuth(authService), requirePlatformAdmin]

  router.post('/sessions', validate(loginSchema), controller.login)
  router.get('/sessions/current', ...authenticated, controller.current)
  router.delete('/sessions/current', controller.logout)

  return router
}
