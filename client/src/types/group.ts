export type GroupStatus = 'enabled' | 'disabled'
export type GroupStatusFilter = GroupStatus | 'all'

export interface GroupListItem {
  id: string
  code: string
  name: string
  status: GroupStatus
  tenantCount: number
  createdAt: string
  updatedAt: string
}

export interface Group extends GroupListItem {
  remark: string
}

export interface CreateGroupInput {
  code: string
  name: string
  remark?: string
}

export interface UpdateGroupInput {
  name: string
  remark?: string
}

export type GroupFormField = 'code' | 'name' | 'remark'

export interface GroupListQuery {
  page: number
  pageSize: number
  keyword?: string
  status?: GroupStatusFilter
}

export interface GroupListData {
  items: GroupListItem[]
  page: number
  pageSize: number
  total: number
}

export interface GroupTenantItem {
  id: string
  code: string
  name: string
  status: GroupStatus
}

export interface GroupTenantListQuery {
  page: number
  pageSize: number
  status: GroupStatusFilter
}

export interface GroupTenantListData {
  items: GroupTenantItem[]
  page: number
  pageSize: number
  total: number
}
