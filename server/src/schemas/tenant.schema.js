import { z } from 'zod'
import { groupIdsSchema, tenantGroupFilterSchema } from './tenant-membership.schema.js'

const UINT64_MAX = 18_446_744_073_709_551_615n

export const tenantIdSchema = z.string().superRefine((value, ctx) => {
  if (!/^[1-9][0-9]{0,19}$/.test(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '租户 ID 格式不正确' })
    return
  }
  if (BigInt(value) < 1n || BigInt(value) > UINT64_MAX) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '租户 ID 超出 BIGINT UNSIGNED 范围' })
  }
})

export const tenantParamsSchema = z.object({ id: tenantIdSchema }).strict()

export const createTenantSchema = z.object({
  code: z.string({ required_error: '租户编码必填' })
    .min(2, '租户编码长度须为 2～32 个字符')
    .max(32, '租户编码长度须为 2～32 个字符')
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, '租户编码格式不正确'),
  name: z.string({ required_error: '租户名称必填' })
    .trim()
    .min(1, '租户名称不能为空')
    .max(100, '租户名称最长 100 个字符'),
  remark: z.string().trim().max(500, '租户备注最长 500 个字符').optional().default(''),
  groupIds: groupIdsSchema.optional()
}).strict('存在未知字段')

export const tenantStatusSchema = z.object({
  status: z.enum(['enabled', 'disabled'], { errorMap: () => ({ message: '租户状态不合法' }) })
}).strict('存在未知字段')

export const tenantListQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  keyword: z.string().trim().max(100, '关键字最长 100 个字符').optional()
    .transform((value) => value || undefined),
  status: z.enum(['all', 'enabled', 'disabled']).default('all'),
  group: tenantGroupFilterSchema.default('all')
}).strict('存在未知查询参数')
