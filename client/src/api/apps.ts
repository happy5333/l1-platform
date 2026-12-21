import { http } from './http'
import type { ApiResponse } from '../types/api'
import type { App, AppListData, AppListQuery, AppStatus, CreateAppInput } from '../types/app'

export async function fetchApps(query: AppListQuery): Promise<AppListData> {
  const response = await http.get<ApiResponse<AppListData>>('/system/apps', {
    params: {
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword?.trim() || undefined,
      status: query.status || 'all'
    }
  })
  return response.data.data
}

export async function fetchApp(id: string): Promise<App> {
  const response = await http.get<ApiResponse<App>>(`/system/apps/${encodeURIComponent(id)}`)
  return response.data.data
}

export async function createApp(input: CreateAppInput): Promise<App> {
  const response = await http.post<ApiResponse<App>>('/system/apps', {
    code: input.code,
    name: input.name.trim(),
    remark: input.remark?.trim() || ''
  })
  return response.data.data
}

export async function setAppStatus(id: string, status: AppStatus): Promise<App> {
  const response = await http.post<ApiResponse<App>>(
    `/system/apps/${encodeURIComponent(id)}/status`,
    { status }
  )
  return response.data.data
}
