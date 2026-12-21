<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import {
  ElAlert,
  ElButton,
  ElDescriptions,
  ElDescriptionsItem,
  ElEmpty,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElResult,
  ElSelect,
  ElTag
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/descriptions/style/css'
import 'element-plus/es/components/descriptions-item/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/result/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import { fetchGroup, fetchGroupTenants, setGroupStatus, updateGroup } from '../api/groups'
import { ApiRequestError } from '../api/http'
import GroupFormDialog from '../components/GroupFormDialog.vue'
import { currentLocale, t } from '../i18n'
import {
  getGroupActionErrorMessage,
  getGroupFormFieldErrors,
  getGroupReadErrorMessage,
  isRetryableGroupError
} from '../i18n/errors'
import type {
  CreateGroupInput,
  Group,
  GroupFormField,
  GroupStatus,
  GroupStatusFilter,
  GroupTenantItem,
  GroupTenantListQuery,
  UpdateGroupInput
} from '../types/group'

const route = useRoute()
const group = ref<Group | null>(null)
const detailLoading = ref(false)
const detailError = ref('')
const detailRetryable = ref(false)
const notFound = ref(false)
const tenants = ref<GroupTenantItem[]>([])
const tenantsLoading = ref(false)
const tenantsError = ref('')
const tenantsRetryable = ref(false)
const status = ref<GroupStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const currentQuery = ref<GroupTenantListQuery>({ page: 1, pageSize: 20, status: 'all' })
const formVisible = ref(false)
const editingGroup = ref<Group | null>(null)
const formSubmitting = ref(false)
const formError = ref('')
const formFieldErrors = ref<Partial<Record<GroupFormField, string>>>({})
const openingEdit = ref(false)
const pendingStatus = ref(false)
const operationError = ref('')
const operationRetryable = ref(false)
let retryOperation: (() => Promise<void>) | null = null
let requestSerial = 0

const groupId = computed(() => (Array.isArray(route.params.id) ? route.params.id[0] : route.params.id))
const backQuery = computed(() => ({ ...route.query }))
const isBusy = computed(() => detailLoading.value || tenantsLoading.value)
const emptyDescription = computed(() => {
  if (total.value > 0) return t('group.tenants.emptyPage')
  if (group.value?.tenantCount === 0) return t('group.tenants.emptyNoData')
  return t('group.tenants.emptyNoMatch')
})

function formatTime(value?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(currentLocale.value, { hour12: false })
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 4010
}

function isForbidden(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.code === 4030 || error.status === 403)
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 4042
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

function clearSensitiveData(): void {
  group.value = null
  tenants.value = []
  total.value = 0
  detailError.value = ''
  tenantsError.value = ''
  notFound.value = false
  editingGroup.value = null
  formVisible.value = false
  openingEdit.value = false
  pendingStatus.value = false
  formSubmitting.value = false
  clearOperationFeedback()
}

async function loadContent(id: string, query: GroupTenantListQuery): Promise<void> {
  const serial = ++requestSerial
  currentQuery.value = { ...query }
  detailLoading.value = true
  tenantsLoading.value = true
  detailError.value = ''
  detailRetryable.value = false
  tenantsError.value = ''
  tenantsRetryable.value = false
  notFound.value = false
  tenants.value = []

  const [detailResult, tenantsResult] = await Promise.allSettled([
    fetchGroup(id),
    fetchGroupTenants(id, query)
  ])
  if (serial !== requestSerial) return
  detailLoading.value = false
  tenantsLoading.value = false

  const detailFailure = detailResult.status === 'rejected' ? detailResult.reason : null
  const tenantsFailure = tenantsResult.status === 'rejected' ? tenantsResult.reason : null
  if (isUnauthorized(detailFailure) || isUnauthorized(tenantsFailure)) {
    clearSensitiveData()
    return
  }
  if (isForbidden(detailFailure) || isForbidden(tenantsFailure)) {
    const error = isForbidden(detailFailure) ? detailFailure : tenantsFailure
    clearSensitiveData()
    detailError.value = getGroupReadErrorMessage(error)
    return
  }
  if (isNotFound(detailFailure) || isNotFound(tenantsFailure)) {
    clearSensitiveData()
    notFound.value = true
    return
  }

  if (detailResult.status === 'rejected') {
    clearSensitiveData()
    detailError.value = getGroupReadErrorMessage(detailResult.reason)
    detailRetryable.value = isRetryableGroupError(detailResult.reason)
    return
  }
  group.value = detailResult.value

  if (tenantsResult.status === 'rejected') {
    tenants.value = []
    total.value = 0
    tenantsError.value = getGroupReadErrorMessage(tenantsResult.reason)
    tenantsRetryable.value = isRetryableGroupError(tenantsResult.reason)
    return
  }

  tenants.value = tenantsResult.value.items
  page.value = tenantsResult.value.page
  pageSize.value = tenantsResult.value.pageSize
  total.value = tenantsResult.value.total
}

watch(
  groupId,
  (id) => {
    requestSerial += 1
    clearSensitiveData()
    detailLoading.value = false
    tenantsLoading.value = false
    status.value = 'all'
    page.value = 1
    pageSize.value = 20
    const query: GroupTenantListQuery = { page: 1, pageSize: 20, status: 'all' }
    currentQuery.value = query
    if (id) void loadContent(id, query)
  },
  { immediate: true }
)

async function handleStatusChange(): Promise<void> {
  if (isBusy.value || !groupId.value) return
  page.value = 1
  await loadContent(groupId.value, { page: 1, pageSize: pageSize.value, status: status.value })
}

async function handlePageChange(nextPage: number): Promise<void> {
  if (isBusy.value || !groupId.value) return
  await loadContent(groupId.value, { ...currentQuery.value, page: nextPage })
}

async function handlePageSizeChange(nextPageSize: number): Promise<void> {
  if (isBusy.value || !groupId.value) return
  page.value = 1
  await loadContent(groupId.value, {
    page: 1,
    pageSize: nextPageSize,
    status: status.value
  })
}

async function handleRetry(): Promise<void> {
  if (isBusy.value || !groupId.value) return
  await loadContent(groupId.value, currentQuery.value)
}

async function readLatestGroup(target: Group): Promise<Group> {
  const latest = await fetchGroup(target.id)
  if (groupId.value === target.id) group.value = latest
  return latest
}

async function openEditDialog(): Promise<void> {
  const target = group.value
  if (!target || openingEdit.value || pendingStatus.value || formSubmitting.value) return
  clearOperationFeedback()
  resetFormFeedback()
  openingEdit.value = true
  try {
    editingGroup.value = await readLatestGroup(target)
    formVisible.value = true
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getGroupActionErrorMessage(error)
      return
    }
    operationError.value = getGroupActionErrorMessage(error)
    operationRetryable.value = isRetryableGroupError(error)
    if (operationRetryable.value) retryOperation = openEditDialog
  } finally {
    openingEdit.value = false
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
  const target = editingGroup.value
  if (!target || formSubmitting.value) return
  formSubmitting.value = true
  resetFormFeedback()
  clearOperationFeedback()

  try {
    const saved = await updateGroup(target.id, payload as UpdateGroupInput)
    if (groupId.value === target.id) group.value = saved
    formVisible.value = false
    ElMessage.success(t('group.list.updated'))
    if (groupId.value === target.id) await loadContent(target.id, currentQuery.value)
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getGroupActionErrorMessage(error)
      return
    }
    formFieldErrors.value = getGroupFormFieldErrors(error)
    formError.value = getGroupActionErrorMessage(error, target.tenantCount)
  } finally {
    formSubmitting.value = false
  }
}

async function handleStatusToggle(): Promise<void> {
  const target = group.value
  if (!target || pendingStatus.value || openingEdit.value || formSubmitting.value) return
  const targetStatus: GroupStatus = target.status === 'enabled' ? 'disabled' : 'enabled'
  let authoritativeGroup = target
  clearOperationFeedback()
  pendingStatus.value = true

  try {
    if (targetStatus === 'disabled') {
      authoritativeGroup = await readLatestGroup(target)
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

    const updated = await setGroupStatus(target.id, targetStatus)
    if (groupId.value === target.id) group.value = updated
    ElMessage.success(
      t(targetStatus === 'enabled' ? 'group.status.enabledSuccess' : 'group.status.disabledSuccess')
    )
    if (groupId.value === target.id) await loadContent(target.id, currentQuery.value)
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getGroupActionErrorMessage(error)
      return
    }

    let count = authoritativeGroup.tenantCount
    if (error instanceof ApiRequestError && error.code === 4093) {
      try {
        authoritativeGroup = await readLatestGroup(authoritativeGroup)
        count = authoritativeGroup.tenantCount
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
        if (operationRetryable.value) retryOperation = handleStatusToggle
        return
      }
    }
    operationError.value = getGroupActionErrorMessage(error, count)
    operationRetryable.value = isRetryableGroupError(error)
    if (operationRetryable.value) retryOperation = handleStatusToggle
  } finally {
    pendingStatus.value = false
  }
}

async function handleOperationRetry(): Promise<void> {
  const retry = retryOperation
  if (!retry || pendingStatus.value || openingEdit.value) return
  clearOperationFeedback()
  await retry()
}
</script>

<template>
  <section class="group-detail-page" aria-labelledby="group-detail-title">
    <div class="detail-toolbar">
      <RouterLink data-testid="back-to-list" :to="{ name: 'group-list', query: backQuery }">
        {{ t('group.detail.back') }}
      </RouterLink>
    </div>

    <div v-if="detailLoading && !group" class="detail-loading" role="status">
      {{ t('group.detail.loading') }}
    </div>

    <el-result
      v-else-if="notFound"
      icon="warning"
      :title="t('group.detail.notFoundTitle')"
      :sub-title="t('group.detail.notFoundSubtitle')"
    />

    <el-alert
      v-else-if="detailError"
      type="error"
      :title="detailError"
      :closable="false"
      show-icon
    >
      <el-button
        v-if="detailRetryable"
        data-testid="retry-detail"
        :disabled="isBusy"
        @click="handleRetry"
      >
        {{ t('group.list.retry') }}
      </el-button>
    </el-alert>

    <template v-else-if="group">
      <div class="detail-heading">
        <div>
          <h1 id="group-detail-title">{{ group.name }}</h1>
          <p>{{ t('group.detail.title') }}</p>
        </div>
        <div class="detail-actions">
          <el-button
            data-testid="edit-group"
            :loading="openingEdit"
            :disabled="pendingStatus || formSubmitting"
            @click="openEditDialog"
          >
            {{ t('group.list.edit') }}
          </el-button>
          <el-button
            data-testid="toggle-group-status"
            :type="group.status === 'enabled' ? 'danger' : 'primary'"
            :loading="pendingStatus"
            :disabled="openingEdit || formSubmitting"
            @click="handleStatusToggle"
          >
            {{ t(group.status === 'enabled' ? 'group.status.disable' : 'group.status.enable') }}
          </el-button>
        </div>
      </div>

      <el-alert
        v-if="operationError"
        class="operation-alert"
        type="error"
        :title="operationError"
        :closable="false"
        show-icon
      >
        <el-button
          v-if="operationRetryable"
          data-testid="retry-operation"
          :disabled="pendingStatus || openingEdit"
          @click="handleOperationRetry"
        >
          {{ t('group.list.retry') }}
        </el-button>
      </el-alert>

      <el-descriptions :column="1" border data-testid="group-descriptions">
        <el-descriptions-item :label="t('group.detail.code')">{{ group.code }}</el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.name')">{{ group.name }}</el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.status')">
          <el-tag :type="group.status === 'enabled' ? 'success' : 'info'">
            {{ t(group.status === 'enabled' ? 'group.status.enabled' : 'group.status.disabled') }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.remark')">
          {{ group.remark || '—' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.tenantCount')">
          <span data-testid="group-tenant-count">{{ group.tenantCount }}</span>
        </el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.createdAt')">
          {{ formatTime(group.createdAt) }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('group.detail.updatedAt')">
          {{ formatTime(group.updatedAt) }}
        </el-descriptions-item>
      </el-descriptions>

      <section class="group-tenants" aria-labelledby="group-tenants-title">
        <div class="tenants-heading">
          <h2 id="group-tenants-title">{{ t('group.tenants.title') }}</h2>
          <div class="tenant-tools">
            <RouterLink
              data-testid="view-group-tenants"
              :to="{ name: 'tenant-list', query: { group: group.id } }"
            >
              {{ t('group.tenants.viewTenants') }}
            </RouterLink>
            <el-select
              v-model="status"
              class="tenant-status-filter"
              data-testid="tenant-status-filter"
              :aria-label="t('group.tenants.statusAria')"
              :disabled="isBusy"
              @change="handleStatusChange"
            >
              <el-option :label="t('group.list.statusAll')" value="all" />
              <el-option :label="t('group.status.enabled')" value="enabled" />
              <el-option :label="t('group.status.disabled')" value="disabled" />
            </el-select>
          </div>
        </div>

        <el-alert
          v-if="tenantsError"
          class="tenants-alert"
          type="error"
          :title="tenantsError"
          :closable="false"
          show-icon
        >
          <el-button
            v-if="tenantsRetryable"
            data-testid="retry-tenants"
            :disabled="isBusy"
            @click="handleRetry"
          >
            {{ t('group.list.retry') }}
          </el-button>
        </el-alert>
        <div v-if="tenantsLoading" class="tenants-loading" role="status">
          {{ t('group.tenants.loading') }}
        </div>

        <div class="group-tenants-table-scroll">
          <table class="group-tenants-table" data-testid="group-tenants-table">
            <thead>
              <tr>
                <th>{{ t('group.tenants.columnId') }}</th>
                <th>{{ t('group.tenants.columnCode') }}</th>
                <th>{{ t('group.tenants.columnName') }}</th>
                <th>{{ t('group.tenants.columnStatus') }}</th>
                <th>{{ t('group.tenants.columnActions') }}</th>
              </tr>
            </thead>
            <tbody v-if="tenants.length">
              <tr v-for="tenant in tenants" :key="tenant.id">
                <td>{{ tenant.id }}</td>
                <td>{{ tenant.code }}</td>
                <td>{{ tenant.name }}</td>
                <td>
                  <el-tag :type="tenant.status === 'enabled' ? 'success' : 'info'">
                    {{ t(tenant.status === 'enabled' ? 'group.status.enabled' : 'group.status.disabled') }}
                  </el-tag>
                </td>
                <td>
                  <RouterLink
                    :data-testid="`tenant-detail-${tenant.id}`"
                    :to="{ name: 'tenant-detail', params: { id: tenant.id } }"
                  >
                    {{ t('group.tenants.view') }}
                  </RouterLink>
                </td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr>
                <td colspan="5" class="group-tenants-empty">
                  <el-empty
                    v-if="!tenantsLoading && !tenantsError"
                    :description="emptyDescription"
                  />
                  <span v-else-if="tenantsError">{{ t('group.tenants.loadFailed') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <el-pagination
          class="group-tenants-pagination"
          background
          layout="total, sizes, prev, pager, next"
          :current-page="page"
          :page-size="pageSize"
          :page-sizes="[10, 20, 50, 100]"
          :total="total"
          :disabled="isBusy"
          @current-change="handlePageChange"
          @size-change="handlePageSizeChange"
        />
      </section>
    </template>

    <GroupFormDialog
      :visible="formVisible"
      mode="edit"
      :group="editingGroup"
      :submitting="formSubmitting"
      :error-message="formError"
      :field-errors="formFieldErrors"
      @update:visible="formVisible = $event"
      @field-input="handleFormFieldInput"
      @closed="handleFormClosed"
      @submit="handleFormSubmit"
    />
  </section>
</template>

<style scoped>
.group-detail-page {
  padding: var(--spacing-lg);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius-base);
  background: var(--surface-color);
  box-shadow: var(--shadow-base);
}

.detail-toolbar {
  margin-bottom: var(--spacing-md);
  font-size: var(--font-size-sm);
}

.detail-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--spacing-md);
  margin-bottom: var(--spacing-lg);
}

.detail-actions,
.tenant-tools {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.operation-alert {
  margin-bottom: var(--spacing-lg);
}

.detail-heading h1 {
  margin: 0 0 var(--spacing-xs);
  font-size: var(--font-size-xl);
}

.detail-heading p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.detail-loading,
.tenants-loading {
  padding: var(--spacing-lg);
  color: var(--text-secondary);
  text-align: center;
}

.group-tenants {
  margin-top: var(--spacing-lg);
  padding-top: var(--spacing-lg);
  border-top: 1px solid var(--border-color);
}

.tenants-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  margin-bottom: var(--spacing-md);
}

.tenants-heading h2 {
  margin: 0;
  font-size: var(--font-size-lg);
}

.tenant-status-filter {
  width: 160px;
}

.tenants-alert {
  margin-bottom: var(--spacing-md);
}

.group-tenants-table-scroll {
  overflow-x: auto;
}

.group-tenants-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-base);
}

.group-tenants-table th,
.group-tenants-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.group-tenants-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.group-tenants-table tbody tr:hover {
  background: var(--border-color-light);
}

.group-tenants-empty {
  height: 160px;
  text-align: center !important;
}

.group-tenants-pagination {
  margin-top: var(--spacing-lg);
  justify-content: flex-end;
}
</style>
