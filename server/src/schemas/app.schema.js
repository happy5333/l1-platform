import { z } from 'zod'
import { APP_CODE_PATTERN, APP_STATUS, APP_STATUS_FILTER } from '../models/app.js'

const UINT64_MAX = 18_446_744_073_709_551_615n

export const appIdSchema = z.string().superRefine((value, ctx) => {
  if (!/^[1-9][0-9]{0,19}$/.test(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '应用 ID 格式不正确' })
    return
  }
  if (BigInt(value) < 1n || BigInt(value) > UINT64_MAX) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '应用 ID 超出 BIGINT UNSIGNED 范围' })
  }
})

export const appParamsSchema = z.object({ id: appIdSchema }).strict()

// 应用列表与两类授权列表共用的分页基础 schema，默认值与上限只在此定义一次。
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
})

export const appListQuerySchema = paginationQuerySchema.extend({
  keyword: z.string().trim().max(100, '关键字最长 100 个字符').optional()
    .transform((value) => value || undefined),
  status: z.enum([APP_STATUS_FILTER.ALL, APP_STATUS_FILTER.ENABLED, APP_STATUS_FILTER.DISABLED],
    { errorMap: () => ({ message: '应用状态不合法' }) }).default(APP_STATUS_FILTER.ALL)
}).strict('存在未知查询参数')

export const createAppSchema = z.object({
  code: z.string({ required_error: '应用编码必填' })
    .min(2, '应用编码长度须为 2～32 个字符')
    .max(32, '应用编码长度须为 2～32 个字符')
    .regex(APP_CODE_PATTERN, '应用编码格式不正确'),
  name: z.string({ required_error: '应用名称必填' })
    .trim()
    .min(1, '应用名称不能为空')
    .max(100, '应用名称最长 100 个字符'),
  remark: z.string().trim().max(500, '应用备注最长 500 个字符').optional().default('')
}).strict('存在未知字段')

export const appStatusSchema = z.object({
  status: z.enum([APP_STATUS.ENABLED, APP_STATUS.DISABLED], { errorMap: () => ({ message: '应用状态不合法' }) })
}).strict('存在未知字段')
