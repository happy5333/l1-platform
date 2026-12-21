import { Router } from 'express'
import { createAppController } from '../controllers/app.controller.js'
import { createAppGrantController } from '../controllers/app-grant.controller.js'
import { validate } from '../middlewares/validate.js'
import { requireAuth, requirePlatformAdmin } from '../middlewares/require-auth.js'
import {
  appListQuerySchema,
  appParamsSchema,
  appStatusSchema,
  createAppSchema
} from '../schemas/app.schema.js'
import { grantListQuerySchema } from '../schemas/app-grant.schema.js'

export function createAppRoutes({ authService, appService, appGrantService, writeRateLimiter }) {
  const router = Router()
  const controller = createAppController(appService)
  const grantController = createAppGrantController(appGrantService)
  const authenticated = [requireAuth(authService), requirePlatformAdmin]
  const writeLimit = writeRateLimiter ?? ((_req, _res, next) => next())

  router.get('/', ...authenticated, validate(appListQuerySchema, 'query'), controller.list)
  router.post('/', ...authenticated, writeLimit, validate(createAppSchema), controller.create)
  router.get('/:id', ...authenticated, validate(appParamsSchema, 'params'), controller.detail)
  router.post(
    '/:id/status',
    ...authenticated,
    writeLimit,
    validate(appParamsSchema, 'params'),
    validate(appStatusSchema),
    controller.setStatus
  )
  router.get(
    '/:id/app-grants',
    ...authenticated,
    validate(appParamsSchema, 'params'),
    validate(grantListQuerySchema, 'query'),
    grantController.listByApp
  )

  return router
}
