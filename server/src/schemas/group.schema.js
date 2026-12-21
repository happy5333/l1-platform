import { z } from 'zod'
import { GROUP_CODE_PATTERN } from '../models/group.js'

export const UINT64_MAX = 18_446_744_073_709_551_615n

export const groupIdSchema = z.string().superRefine((value, ctx) => {
  if (!/^[1-9][0-9]{0,19}$/.test(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '集团 ID 格式不正确' })
    return
  }
  if (BigInt(value) < 1n || BigInt(value) > UINT64_MAX) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '集团 ID 超出 BIGINT UNSIGNED 范围' })
  }
})

export const groupParamsSchema = z.object({ id: groupIdSchema }).strict()

export const createGroupSchema = z.object({
  code: z.string({ required_error: '集团编码必填' })
    .min(2, '集团编码长度须为 2～32 个字符')
    .max(32, '集团编码长度须为 2～32 个字符')
    .regex(GROUP_CODE_PATTERN, '集团编码格式不正确'),
  name: z.string({ required_error: '集团名称必填' })
    .trim()
    .min(1, '集团名称不能为空')
    .max(100, '集团名称最长 100 个字符'),
  remark: z.string().trim().max(500, '集团备注最长 500 个字符').optional().default('')
}).strict('存在未知字段')

export const updateGroupSchema = z.object({
  name: z.string({ required_error: '集团名称必填' })
    .trim()
    .min(1, '集团名称不能为空')
    .max(100, '集团名称最长 100 个字符'),
  remark: z.string().trim().max(500, '集团备注最长 500 个字符').optional().default('')
}).strict('存在未知字段')

export const groupStatusSchema = z.object({
  status: z.enum(['enabled', 'disabled'], { errorMap: () => ({ message: '集团状态不合法' }) })
}).strict('存在未知字段')

export const groupListQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  keyword: z.string().trim().max(100, '关键字最长 100 个字符').optional()
    .transform((value) => value || undefined),
  status: z.enum(['all', 'enabled', 'disabled'], { errorMap: () => ({ message: '集团状态不合法' }) })
    .default('all')
}).strict('存在未知查询参数')

export const groupTenantsQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['all', 'enabled', 'disabled'], { errorMap: () => ({ message: '租户状态不合法' }) })
    .default('all')
}).strict('存在未知查询参数')
