import { http } from './http'
import type { ApiResponse } from '../types/api'
import type { AppGrant, GrantListData, GrantListQuery } from '../types/appGrant'

export async function fetchTenantAppGrants(
  tenantId: string,
  query: GrantListQuery
): Promise<GrantListData> {
  const response = await http.get<ApiResponse<GrantListData>>(
    `/system/tenants/${encodeURIComponent(tenantId)}/app-grants`,
    { params: { page: query.page, pageSize: query.pageSize, status: query.status || 'all' } }
  )
  return response.data.data
}

export async function fetchAppTenantGrants(
  appId: string,
  query: GrantListQuery
): Promise<GrantListData> {
  const response = await http.get<ApiResponse<GrantListData>>(
    `/system/apps/${encodeURIComponent(appId)}/app-grants`,
    { params: { page: query.page, pageSize: query.pageSize, status: query.status || 'all' } }
  )
  return response.data.data
}

export async function enableAppGrant(tenantId: string, appId: string): Promise<AppGrant> {
  const response = await http.post<ApiResponse<AppGrant>>(
    `/system/tenants/${encodeURIComponent(tenantId)}/app-grants`,
    { appId }
  )
  return response.data.data
}

export async function disableAppGrant(tenantId: string, appId: string): Promise<AppGrant> {
  const response = await http.post<ApiResponse<AppGrant>>(
    `/system/tenants/${encodeURIComponent(tenantId)}/app-grants/${encodeURIComponent(appId)}/disable`,
    {}
  )
  return response.data.data
}
