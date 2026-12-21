import { Router } from 'express'
import { createTenantController } from '../controllers/tenant.controller.js'
import { validate } from '../middlewares/validate.js'
import { requireAuth, requirePlatformAdmin } from '../middlewares/require-auth.js'
import {
  createTenantSchema,
  tenantListQuerySchema,
  tenantParamsSchema,
  tenantStatusSchema
} from '../schemas/tenant.schema.js'
import { replaceTenantGroupsSchema } from '../schemas/tenant-membership.schema.js'

export function createTenantRoutes({ authService, tenantService, membershipService }) {
  const router = Router()
  const controller = createTenantController(tenantService, membershipService)
  const authenticated = [requireAuth(authService), requirePlatformAdmin]

  router.get('/', validate(tenantListQuerySchema, 'query'), ...authenticated, controller.list)
  router.post('/', validate(createTenantSchema), ...authenticated, controller.create)
  router.get('/:id', validate(tenantParamsSchema, 'params'), ...authenticated, controller.detail)
  router.post(
    '/:id/status',
    validate(tenantParamsSchema, 'params'),
    validate(tenantStatusSchema),
    ...authenticated,
    controller.setStatus
  )
  router.put(
    '/:id/groups',
    validate(tenantParamsSchema, 'params'),
    validate(replaceTenantGroupsSchema),
    ...authenticated,
    controller.replaceGroups
  )

  return router
}
