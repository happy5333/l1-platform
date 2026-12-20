export type TenantStatus = 'enabled' | 'disabled'
export type TenantStatusFilter = TenantStatus | 'all'

export interface TenantListItem {
  id: string
  code: string
  name: string
  status: TenantStatus
  createdAt: string
  updatedAt: string
}

export interface Tenant extends TenantListItem {
  remark: string
}

export interface TenantListQuery {
  page: number
  pageSize: number
  keyword?: string
  status?: TenantStatusFilter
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
}
