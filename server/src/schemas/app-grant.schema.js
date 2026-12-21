import { z } from 'zod'
import { GRANT_STATUS } from '../models/app-grant.js'
import { appIdSchema, paginationQuerySchema } from './app.schema.js'
import { tenantIdSchema } from './tenant.schema.js'

export const tenantOnlyParamsSchema = z.object({ id: tenantIdSchema }).strict()

export const grantParamsSchema = z.object({ id: tenantIdSchema, appId: appIdSchema }).strict()

export const grantListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['all', GRANT_STATUS.ENABLED, GRANT_STATUS.DISABLED],
    { errorMap: () => ({ message: '授权记录状态不合法' }) }).default('all')
}).strict('存在未知查询参数')

export const createGrantSchema = z.object({ appId: appIdSchema }).strict('存在未知字段')

export const emptyBodySchema = z.object({}).strict('存在未知字段')
