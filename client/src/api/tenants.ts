import { http } from './http'
import type { ApiResponse } from '../types/api'
import type {
  CreateTenantInput,
  Tenant,
  TenantListData,
  TenantListQuery,
  TenantStatus
} from '../types/tenant'

export async function fetchTenants(query: TenantListQuery): Promise<TenantListData> {
  const response = await http.get<ApiResponse<TenantListData>>('/system/tenants', {
    params: {
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword || undefined,
      status: query.status || 'all'
    }
  })
  return response.data.data
}

export async function createTenant(input: CreateTenantInput): Promise<Tenant> {
  const response = await http.post<ApiResponse<Tenant>>('/system/tenants', input)
  return response.data.data
}

export async function fetchTenant(id: string): Promise<Tenant> {
  const response = await http.get<ApiResponse<Tenant>>(`/system/tenants/${encodeURIComponent(id)}`)
  return response.data.data
}

export async function setTenantStatus(id: string, status: TenantStatus): Promise<Tenant> {
  const response = await http.post<ApiResponse<Tenant>>(
    `/system/tenants/${encodeURIComponent(id)}/status`,
    { status }
  )
  return response.data.data
}
