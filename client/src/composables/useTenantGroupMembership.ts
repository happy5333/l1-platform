import { reactive } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchGroups } from '../api/groups'
import { fetchTenant, replaceTenantGroups } from '../api/tenants'
import { ApiRequestError } from '../api/http'
import { t } from '../i18n'
import { getGroupListErrorMessage, getTenantGroupErrorMessage, isRetryableGroupError } from '../i18n/errors'
import type { GroupListItem, GroupStatusFilter } from '../types/group'
import type { Tenant, TenantGroup, TenantListItem } from '../types/tenant'

const GROUP_OPTION_PAGE_SIZE = 20
const MAX_GROUPS = 3

function toTenantGroup(group: GroupListItem): TenantGroup {
  return { id: group.id, code: group.code, name: group.name, status: group.status }
}

function isForbidden(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.code === 4030 || error.status === 403)
}

export function useGroupOptions(status: GroupStatusFilter = 'enabled') {
  const state = reactive({
    options: [] as TenantGroup[],
    loading: false,
    errorMessage: '',
    page: 1,
    total: 0,
    keyword: ''
  })
  let requestSerial = 0

  async function load(nextPage = state.page, nextKeyword = state.keyword): Promise<boolean> {
    const serial = ++requestSerial
    state.loading = true
    state.errorMessage = ''
    try {
      const result = await fetchGroups({
        page: nextPage,
        pageSize: GROUP_OPTION_PAGE_SIZE,
        keyword: nextKeyword.trim() || undefined,
        status
      })
      if (serial !== requestSerial) return false
      state.options = result.items.map(toTenantGroup)
      state.page = result.page
      state.total = result.total
      state.keyword = nextKeyword
      return true
    } catch (error) {
      if (serial !== requestSerial) return false
      state.options = []
      state.total = 0
      if (!(error instanceof ApiRequestError && error.code === 4010)) {
        state.errorMessage = getGroupListErrorMessage(error)
      }
      return false
    } finally {
      if (serial === requestSerial) state.loading = false
    }
  }

  async function search(keyword: string): Promise<void> {
    await load(1, keyword)
  }

  async function changePage(page: number): Promise<void> {
    await load(page)
  }

  function reset(): void {
    requestSerial += 1
    state.options = []
    state.loading = false
    state.errorMessage = ''
    state.page = 1
    state.total = 0
    state.keyword = ''
  }

  return { state, pageSize: GROUP_OPTION_PAGE_SIZE, load, search, changePage, reset }
}

interface MembershipCallbacks {
  onSuccess: (tenant: Tenant) => void | Promise<void>
  onForbidden: () => void
}

export function useTenantGroupMembership(callbacks: MembershipCallbacks) {
  const options = useGroupOptions('enabled')
  const state = reactive({
    visible: false,
    target: null as Tenant | TenantListItem | null,
    selectedGroupIds: [] as string[],
    selectedGroups: [] as TenantGroup[],
    initialLoading: false,
    submitting: false,
    errorMessage: '',
    fieldError: '',
    selectionError: '',
    retryable: false
  })
  const knownGroups = new Map<string, TenantGroup>()
  let requestSerial = 0
  let retryAction: (() => Promise<void>) | null = null

  function clearFeedback(): void {
    state.errorMessage = ''
    state.fieldError = ''
    state.selectionError = ''
    state.retryable = false
    retryAction = null
  }

  function setCurrentGroups(groups: TenantGroup[]): void {
    for (const group of groups) knownGroups.set(group.id, group)
    state.selectedGroups = [...groups]
    state.selectedGroupIds = groups.map((group) => group.id)
  }

  function updateGroupIds(groupIds: string[]): void {
    if (state.submitting) return
    const uniqueIds = [...new Set(groupIds)]
    if (uniqueIds.length > MAX_GROUPS) {
      state.selectionError = t('group.validation.groupIdsMax')
      return
    }
    state.selectionError = ''
    state.fieldError = ''
    state.selectedGroupIds = uniqueIds
    state.selectedGroups = uniqueIds
      .map((id) => knownGroups.get(id))
      .filter((group): group is TenantGroup => Boolean(group))
  }

  function removeGroup(id: string): void {
    updateGroupIds(state.selectedGroupIds.filter((groupId) => groupId !== id))
  }

  function handleFailure(error: unknown, retry: () => Promise<void>): void {
    if (error instanceof ApiRequestError && error.code === 4010) return
    state.errorMessage = getTenantGroupErrorMessage(error)
    state.fieldError = error instanceof ApiRequestError && error.code === 4000
      ? t('group.validation.groupIdsInvalid')
      : ''
    state.retryable = isRetryableGroupError(error)
    retryAction = state.retryable ? retry : null
    if (isForbidden(error)) {
      state.target = null
      state.selectedGroupIds = []
      state.selectedGroups = []
      knownGroups.clear()
      options.reset()
      callbacks.onForbidden()
    }
  }

  async function open(tenant: Tenant | TenantListItem): Promise<void> {
    const serial = ++requestSerial
    state.visible = true
    state.target = tenant
    state.selectedGroupIds = []
    state.selectedGroups = []
    state.initialLoading = !('groups' in tenant)
    state.submitting = false
    knownGroups.clear()
    clearFeedback()
    options.reset()
    for (const option of options.state.options) knownGroups.set(option.id, option)

    const detailRequest = (async () => {
      try {
        const detail = 'groups' in tenant ? tenant : await fetchTenant(tenant.id)
        if (serial !== requestSerial) return
        state.target = detail
        setCurrentGroups(detail.groups || [])
      } catch (error) {
        if (serial !== requestSerial) return
        handleFailure(error, () => open(tenant))
      } finally {
        if (serial === requestSerial) state.initialLoading = false
      }
    })()
    const optionRequest = options.load(1, '').then(rememberOptions)
    await Promise.all([detailRequest, optionRequest])
  }

  function rememberOptions(): void {
    for (const option of options.state.options) knownGroups.set(option.id, option)
  }

  async function searchOptions(keyword: string): Promise<void> {
    await options.search(keyword)
    rememberOptions()
  }

  async function changeOptionPage(page: number): Promise<void> {
    await options.changePage(page)
    rememberOptions()
  }

  async function retryOptions(): Promise<void> {
    await options.load()
    rememberOptions()
  }

  function setVisible(visible: boolean): void {
    if (!visible && state.submitting) return
    state.visible = visible
    if (!visible) {
      requestSerial += 1
      options.reset()
    }
  }

  async function submit(): Promise<void> {
    if (
      !state.target || state.submitting || state.initialLoading || options.state.loading ||
      state.selectionError
    ) return
    const serial = requestSerial
    const targetId = state.target.id
    state.submitting = true
    state.errorMessage = ''
    state.fieldError = ''
    state.retryable = false
    retryAction = null

    let result: Tenant
    try {
      result = await replaceTenantGroups(targetId, [...state.selectedGroupIds])
    } catch (error) {
      if (serial === requestSerial) handleFailure(error, submit)
      return
    } finally {
      if (serial === requestSerial) state.submitting = false
    }
    if (serial !== requestSerial) return
    state.visible = false
    options.reset()
    ElMessage.success(t('group.membership.success'))
    await callbacks.onSuccess(result)
  }

  async function retry(): Promise<void> {
    if (!state.retryable || !retryAction || state.submitting) return
    const action = retryAction
    clearFeedback()
    await action()
  }

  return {
    state,
    options,
    open,
    setVisible,
    updateGroupIds,
    removeGroup,
    searchOptions,
    changeOptionPage,
    retryOptions,
    submit,
    retry
  }
}
