export type AppStatus = 'enabled' | 'disabled'
export type AppStatusFilter = AppStatus | 'all'

export interface AppListItem {
  id: string
  code: string
  name: string
  status: AppStatus
  createdAt: string
  updatedAt: string
}

export interface App extends AppListItem {
  remark: string
}

export interface CreateAppInput {
  code: string
  name: string
  remark?: string
}

export type AppFormField = 'code' | 'name' | 'remark'

export interface AppListQuery {
  page: number
  pageSize: number
  keyword?: string
  status?: AppStatusFilter
}

export interface AppListData {
  items: AppListItem[]
  page: number
  pageSize: number
  total: number
}
