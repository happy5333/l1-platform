import { z } from 'zod'

export const accountSchema = z.string({ required_error: '账号必填' })
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, '账号格式不正确'))

export const passwordSchema = z.string({ required_error: '密码必填' })
  .min(8, '密码长度须为 8～128 个字符')
  .max(128, '密码长度须为 8～128 个字符')

export const loginSchema = z.object({
  account: accountSchema,
  password: passwordSchema
}).strict('存在未知字段')

export const adminBootstrapSchema = loginSchema
