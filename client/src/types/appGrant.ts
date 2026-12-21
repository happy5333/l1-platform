import type { AppStatus } from './app'
import type { TenantStatus } from './tenant'

export type GrantStatus = 'enabled' | 'disabled'
export type GrantStatusFilter = GrantStatus | 'all'
export type GrantOutcome = 'created' | 'restored' | 'unchanged'

export interface GrantAppSummary {
  id: string
  code: string
  name: string
  status: AppStatus
}

export interface GrantTenantSummary {
  id: string
  code: string
  name: string
  status: TenantStatus
}

export interface AppGrantListItem {
  id: string
  status: GrantStatus
  currentEffective: boolean
  createdAt: string
  updatedAt: string
  tenant: GrantTenantSummary
  app: GrantAppSummary
}

export interface AppGrant extends AppGrantListItem {
  outcome?: GrantOutcome
}

export interface GrantListQuery {
  page: number
  pageSize: number
  status: GrantStatusFilter
}

export interface GrantListData {
  items: AppGrantListItem[]
  page: number
  pageSize: number
  total: number
}

export interface GrantTargetOption {
  id: string
  code: string
  name: string
  status: AppStatus | TenantStatus
}
