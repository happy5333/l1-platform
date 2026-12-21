import type { GroupStatus } from './group'

export type TenantStatus = 'enabled' | 'disabled'
export type TenantStatusFilter = TenantStatus | 'all'
export type TenantGroupFilter = 'all' | 'unassigned' | string

export interface TenantGroup {
  id: string
  code: string
  name: string
  status: GroupStatus
}

interface TenantBase {
  id: string
  code: string
  name: string
  status: TenantStatus
  createdAt: string
  updatedAt: string
}

export interface TenantListItem extends TenantBase {
  groupCount: number
}

export interface Tenant extends TenantBase {
  remark: string
  groups?: TenantGroup[]
}

export interface TenantListQuery {
  page: number
  pageSize: number
  keyword?: string
  status?: TenantStatusFilter
  group?: TenantGroupFilter
}

export interface TenantListData {
  items: TenantListItem[]
  page: number
  pageSize: number
  total: number
}

export interface CreateTenantInput {
  code: string
  name: string
  remark?: string
  groupIds?: string[]
}
