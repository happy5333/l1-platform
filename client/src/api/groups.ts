import { http } from './http'
import type { ApiResponse } from '../types/api'
import type {
  CreateGroupInput,
  Group,
  GroupListData,
  GroupListQuery,
  GroupStatus,
  GroupTenantListData,
  GroupTenantListQuery,
  UpdateGroupInput
} from '../types/group'

export async function fetchGroups(query: GroupListQuery): Promise<GroupListData> {
  const response = await http.get<ApiResponse<GroupListData>>('/system/groups', {
    params: {
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword?.trim() || undefined,
      status: query.status || 'all'
    }
  })
  return response.data.data
}

export async function fetchGroup(id: string): Promise<Group> {
  const response = await http.get<ApiResponse<Group>>(`/system/groups/${encodeURIComponent(id)}`)
  return response.data.data
}

export async function fetchGroupTenants(
  id: string,
  query: GroupTenantListQuery
): Promise<GroupTenantListData> {
  const response = await http.get<ApiResponse<GroupTenantListData>>(
    `/system/groups/${encodeURIComponent(id)}/tenants`,
    { params: query }
  )
  return response.data.data
}

export async function createGroup(input: CreateGroupInput): Promise<Group> {
  const response = await http.post<ApiResponse<Group>>('/system/groups', {
    code: input.code,
    name: input.name.trim(),
    remark: input.remark?.trim() || ''
  })
  return response.data.data
}

export async function updateGroup(id: string, input: UpdateGroupInput): Promise<Group> {
  const response = await http.put<ApiResponse<Group>>(`/system/groups/${encodeURIComponent(id)}`, {
    name: input.name.trim(),
    remark: input.remark?.trim() || ''
  })
  return response.data.data
}

export async function setGroupStatus(id: string, status: GroupStatus): Promise<Group> {
  const response = await http.post<ApiResponse<Group>>(
    `/system/groups/${encodeURIComponent(id)}/status`,
    { status }
  )
  return response.data.data
}
