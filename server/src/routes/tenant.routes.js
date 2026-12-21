import { Router } from 'express'
import { createTenantController } from '../controllers/tenant.controller.js'
import { createAppGrantController } from '../controllers/app-grant.controller.js'
import { validate } from '../middlewares/validate.js'
import { requireAuth, requirePlatformAdmin } from '../middlewares/require-auth.js'
import {
  createTenantSchema,
  tenantListQuerySchema,
  tenantParamsSchema,
  tenantStatusSchema
} from '../schemas/tenant.schema.js'
import { replaceTenantGroupsSchema } from '../schemas/tenant-membership.schema.js'
import {
  createGrantSchema,
  emptyBodySchema,
  grantListQuerySchema,
  grantParamsSchema,
  tenantOnlyParamsSchema
} from '../schemas/app-grant.schema.js'

export function createTenantRoutes({ authService, tenantService, membershipService, appGrantService, writeRateLimiter }) {
  const router = Router()
  const controller = createTenantController(tenantService, membershipService)
  const grantController = createAppGrantController(appGrantService)
  const authenticated = [requireAuth(authService), requirePlatformAdmin]
  const writeLimit = writeRateLimiter ?? ((_req, _res, next) => next())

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
  router.get(
    '/:id/app-grants',
    ...authenticated,
    validate(tenantOnlyParamsSchema, 'params'),
    validate(grantListQuerySchema, 'query'),
    grantController.listByTenant
  )
  router.post(
    '/:id/app-grants',
    ...authenticated,
    writeLimit,
    validate(tenantOnlyParamsSchema, 'params'),
    validate(createGrantSchema),
    grantController.ensureEffective
  )
  router.post(
    '/:id/app-grants/:appId/disable',
    ...authenticated,
    writeLimit,
    validate(grantParamsSchema, 'params'),
    validate(emptyBodySchema),
    grantController.disable
  )

  return router
}
