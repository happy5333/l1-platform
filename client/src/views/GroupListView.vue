<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw, LocationQueryValue } from 'vue-router'
import {
  ElAlert,
  ElButton,
  ElEmpty,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElSelect,
  ElTag
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/input/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import {
  createGroup,
  fetchGroup,
  fetchGroups,
  setGroupStatus,
  updateGroup
} from '../api/groups'
import { ApiRequestError } from '../api/http'
import GroupFormDialog from '../components/GroupFormDialog.vue'
import { currentLocale, t } from '../i18n'
import {
  getGroupActionErrorMessage,
  getGroupFormFieldErrors,
  getGroupListErrorMessage,
  isRetryableGroupError
} from '../i18n/errors'
import type {
  CreateGroupInput,
  Group,
  GroupFormField,
  GroupListItem,
  GroupListQuery,
  GroupStatus,
  GroupStatusFilter,
  UpdateGroupInput
} from '../types/group'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
const status = ref<GroupStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const items = ref<GroupListItem[]>([])
const loading = ref(false)
const listError = ref('')
const retryable = ref(false)
const currentQuery = ref<GroupListQuery>({ page: 1, pageSize: 20, status: 'all' })
let requestSerial = 0
const formVisible = ref(false)
const formMode = ref<'create' | 'edit'>('create')
const editingGroup = ref<Group | null>(null)
const formSubmitting = ref(false)
const formError = ref('')
const formFieldErrors = ref<Partial<Record<GroupFormField, string>>>({})
const openingEditId = ref<string | null>(null)
const pendingStatusId = ref<string | null>(null)
const operationError = ref('')
const operationRetryable = ref(false)
let retryOperation: (() => Promise<void>) | null = null

const hasEffectiveFilter = computed(
  () => Boolean(currentQuery.value.keyword?.trim()) || currentQuery.value.status !== 'all'
)
const emptyDescription = computed(() => {
  if (total.value > 0) return t('group.list.emptyPage')
  return hasEffectiveFilter.value
    ? t('group.list.emptyNoMatch')
    : t('group.list.emptyNoData')
})

function firstQueryValue(value: LocationQueryValue | LocationQueryValue[]): string | null {
  return Array.isArray(value) ? value[0] : value
}

function parsePositiveInteger(value: string | null, fallback: number, maximum?: number): number {
  if (!value || !/^[1-9][0-9]*$/.test(value)) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || (maximum !== undefined && parsed > maximum)) return fallback
  return parsed
}

function parseListQuery(query: typeof route.query): GroupListQuery {
  const queryStatus = firstQueryValue(query.status)
  return {
    page: parsePositiveInteger(firstQueryValue(query.page), 1),
    pageSize: parsePositiveInteger(firstQueryValue(query.pageSize), 20, 100),
    keyword: firstQueryValue(query.keyword) || '',
    status: queryStatus === 'enabled' || queryStatus === 'disabled' ? queryStatus : 'all'
  }
}

function buildRouteQuery(query: GroupListQuery): LocationQueryRaw {
  const result: LocationQueryRaw = {
    page: String(query.page),
    pageSize: String(query.pageSize),
    status: query.status || 'all'
  }
  const trimmedKeyword = query.keyword?.trim()
  if (trimmedKeyword) result.keyword = trimmedKeyword
  return result
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(currentLocale.value, { hour12: false })
}

async function loadGroups(query: GroupListQuery = currentQuery.value): Promise<void> {
  const serial = ++requestSerial
  currentQuery.value = query
  loading.value = true
  listError.value = ''
  retryable.value = false

  try {
    const result = await fetchGroups({
      ...query,
      keyword: query.keyword?.trim() || undefined
    })
    if (serial !== requestSerial) return
    items.value = result.items
    page.value = result.page
    pageSize.value = result.pageSize
    total.value = result.total
  } catch (error) {
    if (serial !== requestSerial) return
    items.value = []
    total.value = 0
    if (error instanceof ApiRequestError && error.code === 4010) return
    listError.value = getGroupListErrorMessage(error)
    retryable.value = !(error instanceof ApiRequestError &&
      (error.code === 4030 || error.status === 403))
  } finally {
    if (serial === requestSerial) loading.value = false
  }
}

watch(
  () => route.query,
  (query) => {
    const parsed = parseListQuery(query)
    keyword.value = parsed.keyword || ''
    status.value = parsed.status || 'all'
    page.value = parsed.page
    pageSize.value = parsed.pageSize
    void loadGroups(parsed)
  },
  { immediate: true, deep: true }
)

async function updateQuery(nextPage: number, nextPageSize = pageSize.value): Promise<void> {
  const query: GroupListQuery = {
    page: nextPage,
    pageSize: nextPageSize,
    keyword: keyword.value.trim(),
    status: status.value
  }
  const target = router.resolve({ name: 'group-list', query: buildRouteQuery(query) })
  if (target.fullPath === route.fullPath) {
    await loadGroups(query)
  } else {
    await router.push(target)
  }
}

async function handleSearch(): Promise<void> {
  if (loading.value) return
  await updateQuery(1)
}

async function handleStatusChange(): Promise<void> {
  if (loading.value) return
  await updateQuery(1)
}

async function handleReset(): Promise<void> {
  if (loading.value) return
  keyword.value = ''
  status.value = 'all'
  await updateQuery(1)
}

async function handlePageChange(nextPage: number): Promise<void> {
  if (loading.value) return
  await updateQuery(nextPage)
}

async function handlePageSizeChange(nextPageSize: number): Promise<void> {
  if (loading.value) return
  await updateQuery(1, nextPageSize)
}

async function handleRetry(): Promise<void> {
  if (loading.value) return
  await loadGroups()
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 4010
}

function isForbidden(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.code === 4030 || error.status === 403)
}

function clearSensitiveData(): void {
  requestSerial += 1
  loading.value = false
  items.value = []
  total.value = 0
  editingGroup.value = null
  formVisible.value = false
}

function clearOperationFeedback(): void {
  operationError.value = ''
  operationRetryable.value = false
  retryOperation = null
}

function resetFormFeedback(): void {
  formError.value = ''
  formFieldErrors.value = {}
}

function replaceGroup(group: GroupListItem): void {
  const index = items.value.findIndex((item) => item.id === group.id)
  if (index !== -1) items.value[index] = { ...group }
}

async function openGroupDetail(group: GroupListItem): Promise<void> {
  await router.push({
    name: 'group-detail',
    params: { id: group.id },
    query: { ...route.query }
  })
}

function openCreateDialog(): void {
  if (formSubmitting.value) return
  clearOperationFeedback()
  resetFormFeedback()
  formMode.value = 'create'
  editingGroup.value = null
  formVisible.value = true
}

async function openEditDialog(group: GroupListItem): Promise<void> {
  if (openingEditId.value || pendingStatusId.value || formSubmitting.value) return
  clearOperationFeedback()
  resetFormFeedback()
  openingEditId.value = group.id
  try {
    const detail = await fetchGroup(group.id)
    editingGroup.value = detail
    formMode.value = 'edit'
    formVisible.value = true
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) clearSensitiveData()
    operationError.value = getGroupActionErrorMessage(error)
    operationRetryable.value = !isForbidden(error) && isRetryableGroupError(error)
    if (operationRetryable.value) retryOperation = () => openEditDialog(group)
  } finally {
    openingEditId.value = null
  }
}

function handleFormFieldInput(field: GroupFormField): void {
  delete formFieldErrors.value[field]
}

function handleFormClosed(): void {
  editingGroup.value = null
  resetFormFeedback()
}

async function handleFormSubmit(payload: CreateGroupInput | UpdateGroupInput): Promise<void> {
  if (formSubmitting.value) return
  const mode = formMode.value
  formSubmitting.value = true
  resetFormFeedback()
  clearOperationFeedback()

  try {
    let saved: Group
    if (mode === 'create') {
      saved = await createGroup(payload as CreateGroupInput)
    } else {
      if (!editingGroup.value) return
      saved = await updateGroup(editingGroup.value.id, payload as UpdateGroupInput)
    }
    replaceGroup(saved)
    formVisible.value = false
    ElMessage.success(t(mode === 'create' ? 'group.list.created' : 'group.list.updated'))
    await loadGroups()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      operationError.value = getGroupActionErrorMessage(error)
      return
    }
    formFieldErrors.value = getGroupFormFieldErrors(error)
    formError.value = getGroupActionErrorMessage(
      error,
      editingGroup.value?.tenantCount ?? 0
    )
  } finally {
    formSubmitting.value = false
  }
}

async function latestTenantCount(group: GroupListItem): Promise<number> {
  const latest = await fetchGroup(group.id)
  replaceGroup(latest)
  return latest.tenantCount
}

async function handleStatusToggle(group: GroupListItem): Promise<void> {
  if (pendingStatusId.value || openingEditId.value || formSubmitting.value) return
  const targetStatus: GroupStatus = group.status === 'enabled' ? 'disabled' : 'enabled'
  let authoritativeGroup: Group | GroupListItem = group
  clearOperationFeedback()
  pendingStatusId.value = group.id

  try {
    if (targetStatus === 'disabled') {
      authoritativeGroup = await fetchGroup(group.id)
      replaceGroup(authoritativeGroup)
      try {
        await ElMessageBox.confirm(
          t('group.status.disableConfirm', {
            name: authoritativeGroup.name,
            count: authoritativeGroup.tenantCount
          }),
          t('group.status.disableConfirmTitle'),
          {
            type: 'warning',
            confirmButtonText: t('group.status.confirmDisable'),
            cancelButtonText: t('group.status.cancel')
          }
        )
      } catch {
        return
      }
    }

    const updated = await setGroupStatus(group.id, targetStatus)
    replaceGroup(updated)
    ElMessage.success(
      t(targetStatus === 'enabled' ? 'group.status.enabledSuccess' : 'group.status.disabledSuccess')
    )
    await loadGroups()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      operationError.value = getGroupActionErrorMessage(error)
      return
    }

    let count = authoritativeGroup.tenantCount
    if (error instanceof ApiRequestError && error.code === 4093) {
      try {
        count = await latestTenantCount(authoritativeGroup)
      } catch (latestError) {
        if (isUnauthorized(latestError) || isForbidden(latestError)) {
          clearSensitiveData()
          if (isForbidden(latestError)) {
            operationError.value = getGroupActionErrorMessage(latestError)
          }
          return
        }
        operationError.value = getGroupActionErrorMessage(latestError)
        operationRetryable.value = isRetryableGroupError(latestError)
        if (operationRetryable.value) retryOperation = () => handleStatusToggle(authoritativeGroup)
        return
      }
    }
    operationError.value = getGroupActionErrorMessage(error, count)
    operationRetryable.value = isRetryableGroupError(error)
    if (operationRetryable.value) retryOperation = () => handleStatusToggle(authoritativeGroup)
  } finally {
    pendingStatusId.value = null
  }
}

async function handleOperationRetry(): Promise<void> {
  const retry = retryOperation
  if (!retry || pendingStatusId.value || openingEditId.value) return
  clearOperationFeedback()
  await retry()
}
</script>

<template>
  <section class="group-list-page" aria-labelledby="group-list-title">
    <div class="page-heading">
      <div>
        <h1 id="group-list-title">{{ t('group.list.title') }}</h1>
        <p>{{ t('group.list.subtitle') }}</p>
      </div>
      <el-button data-testid="open-create" type="primary" @click="openCreateDialog">
        {{ t('group.list.create') }}
      </el-button>
    </div>

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        data-testid="keyword-input"
        clearable
        :placeholder="t('group.list.keywordPlaceholder')"
        :aria-label="t('group.list.keywordAria')"
        @keyup.enter="handleSearch"
      />
      <el-select
        v-model="status"
        data-testid="status-filter"
        :aria-label="t('group.list.statusAria')"
        @change="handleStatusChange"
      >
        <el-option :label="t('group.list.statusAll')" value="all" />
        <el-option :label="t('group.status.enabled')" value="enabled" />
        <el-option :label="t('group.status.disabled')" value="disabled" />
      </el-select>
      <el-button data-testid="search-button" type="primary" :disabled="loading" @click="handleSearch">
        {{ t('group.list.search') }}
      </el-button>
      <el-button data-testid="reset-button" :disabled="loading" @click="handleReset">
        {{ t('group.list.reset') }}
      </el-button>
    </div>

    <el-alert
      v-if="listError"
      class="list-alert"
      type="error"
      :title="listError"
      :closable="false"
      show-icon
    >
      <el-button v-if="retryable" data-testid="retry-list" :disabled="loading" @click="handleRetry">
        {{ t('group.list.retry') }}
      </el-button>
    </el-alert>
    <el-alert
      v-if="operationError"
      class="list-alert"
      type="error"
      :title="operationError"
      :closable="false"
      show-icon
    >
      <el-button
        v-if="operationRetryable"
        data-testid="retry-operation"
        @click="handleOperationRetry"
      >
        {{ t('group.list.retry') }}
      </el-button>
    </el-alert>
    <div v-if="loading" class="list-loading" role="status">
      {{ t('group.list.loading') }}
    </div>

    <div class="group-table-scroll">
      <table class="group-table" data-testid="group-table">
        <thead>
          <tr>
            <th>{{ t('group.list.columnId') }}</th>
            <th>{{ t('group.list.columnCode') }}</th>
            <th>{{ t('group.list.columnName') }}</th>
            <th>{{ t('group.list.columnStatus') }}</th>
            <th>{{ t('group.list.columnTenantCount') }}</th>
            <th>{{ t('group.list.columnCreatedAt') }}</th>
            <th>{{ t('group.list.columnUpdatedAt') }}</th>
            <th>{{ t('group.list.columnActions') }}</th>
          </tr>
        </thead>
        <tbody v-if="items.length">
          <tr v-for="group in items" :key="group.id">
            <td>{{ group.id }}</td>
            <td>{{ group.code }}</td>
            <td>{{ group.name }}</td>
            <td>
              <el-tag :type="group.status === 'enabled' ? 'success' : 'info'">
                {{ t(group.status === 'enabled' ? 'group.status.enabled' : 'group.status.disabled') }}
              </el-tag>
            </td>
            <td :data-testid="`tenant-count-${group.id}`">{{ group.tenantCount }}</td>
            <td>{{ formatTime(group.createdAt) }}</td>
            <td>{{ formatTime(group.updatedAt) }}</td>
            <td class="group-actions">
              <el-button
                :data-testid="`detail-${group.id}`"
                link
                type="primary"
                :disabled="pendingStatusId !== null || openingEditId !== null"
                @click="openGroupDetail(group)"
              >
                {{ t('group.list.detail') }}
              </el-button>
              <el-button
                :data-testid="`edit-${group.id}`"
                link
                type="primary"
                :loading="openingEditId === group.id"
                :disabled="pendingStatusId !== null || (openingEditId !== null && openingEditId !== group.id)"
                @click="openEditDialog(group)"
              >
                {{ t('group.list.edit') }}
              </el-button>
              <el-button
                :data-testid="`status-${group.id}`"
                link
                :type="group.status === 'enabled' ? 'danger' : 'success'"
                :loading="pendingStatusId === group.id"
                :disabled="pendingStatusId !== null || openingEditId !== null"
                @click="handleStatusToggle(group)"
              >
                {{ t(group.status === 'enabled' ? 'group.status.disable' : 'group.status.enable') }}
              </el-button>
            </td>
          </tr>
        </tbody>
        <tbody v-else>
          <tr>
            <td colspan="8" class="group-empty">
              <el-empty
                v-if="!loading && !listError && !operationError"
                :description="emptyDescription"
              />
              <span v-else-if="listError || operationError">{{ t('group.list.loadFailed') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <el-pagination
      class="group-pagination"
      background
      layout="total, sizes, prev, pager, next"
      :current-page="page"
      :page-size="pageSize"
      :page-sizes="[10, 20, 50, 100]"
      :total="total"
      :disabled="loading"
      @current-change="handlePageChange"
      @size-change="handlePageSizeChange"
    />

    <GroupFormDialog
      v-model:visible="formVisible"
      :mode="formMode"
      :group="editingGroup"
      :submitting="formSubmitting"
      :error-message="formError"
      :field-errors="formFieldErrors"
      @submit="handleFormSubmit"
      @field-input="handleFormFieldInput"
      @closed="handleFormClosed"
    />
  </section>
</template>

<style scoped>
.group-list-page {
  padding: var(--spacing-lg);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-base);
  background: var(--surface-color);
  box-shadow: var(--shadow-base);
}

.page-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  margin-bottom: var(--spacing-lg);
}

.page-heading h1 {
  margin: 0 0 var(--spacing-xs);
  font-size: var(--font-size-xl);
}

.page-heading p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.filter-bar {
  display: grid;
  grid-template-columns: minmax(220px, 360px) 160px auto auto;
  gap: var(--spacing-sm);
  margin-bottom: var(--spacing-md);
}

.list-alert {
  margin-bottom: var(--spacing-md);
}

.list-loading {
  padding: var(--spacing-sm);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  text-align: center;
}

.group-table-scroll {
  overflow-x: auto;
}

.group-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-base);
}

.group-table th,
.group-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.group-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.group-table tbody tr:hover {
  background: var(--border-color-light);
}

.group-actions {
  white-space: nowrap;
}

.group-empty {
  height: 180px;
  text-align: center !important;
}

.group-pagination {
  margin-top: var(--spacing-lg);
  justify-content: flex-end;
}

@media (max-width: 800px) {
  .filter-bar {
    grid-template-columns: 1fr 1fr;
  }

  .page-heading {
    align-items: flex-start;
  }
}
</style>
