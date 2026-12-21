import { Router } from 'express'
import { createGroupController } from '../controllers/group.controller.js'
import { validate } from '../middlewares/validate.js'
import { requireAuth, requirePlatformAdmin } from '../middlewares/require-auth.js'
import {
  createGroupSchema,
  groupListQuerySchema,
  groupParamsSchema,
  groupStatusSchema,
  groupTenantsQuerySchema,
  updateGroupSchema
} from '../schemas/group.schema.js'

export function createGroupRoutes({ authService, groupService }) {
  const router = Router()
  const controller = createGroupController(groupService)
  const authenticated = [requireAuth(authService), requirePlatformAdmin]

  router.get('/', validate(groupListQuerySchema, 'query'), ...authenticated, controller.list)
  router.post('/', validate(createGroupSchema), ...authenticated, controller.create)
  router.get('/:id', validate(groupParamsSchema, 'params'), ...authenticated, controller.detail)
  router.put(
    '/:id',
    validate(groupParamsSchema, 'params'),
    validate(updateGroupSchema),
    ...authenticated,
    controller.update
  )
  router.post(
    '/:id/status',
    validate(groupParamsSchema, 'params'),
    validate(groupStatusSchema),
    ...authenticated,
    controller.setStatus
  )
  router.get(
    '/:id/tenants',
    validate(groupParamsSchema, 'params'),
    validate(groupTenantsQuerySchema, 'query'),
    ...authenticated,
    controller.listTenants
  )

  return router
}
