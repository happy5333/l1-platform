import { z } from 'zod'
import { MAX_GROUPS_PER_TENANT } from '../models/group.js'
import { UINT64_MAX, groupIdSchema } from './group.schema.js'

export const groupIdsSchema = z.array(groupIdSchema)
  .max(MAX_GROUPS_PER_TENANT, `每个租户最多归属 ${MAX_GROUPS_PER_TENANT} 个集团`)
  .superRefine((groupIds, ctx) => {
    const seen = new Set()
    for (const groupId of groupIds) {
      if (seen.has(groupId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: '集团集合不得包含重复项' })
        return
      }
      seen.add(groupId)
    }
  })

export const replaceTenantGroupsSchema = z.object({
  groupIds: groupIdsSchema
}).strict('存在未知字段')

export const tenantGroupFilterSchema = z.string().superRefine((value, ctx) => {
  if (value === 'all' || value === 'unassigned') return
  if (!/^[1-9][0-9]{0,19}$/.test(value) || BigInt(value) > UINT64_MAX) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '集团筛选值不合法' })
  }
})
