<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ElAlert,
  ElButton,
  ElDrawer,
  ElEmpty,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElSelect,
  ElTag
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/drawer/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import { fetchApps } from '../api/apps'
import { disableAppGrant, enableAppGrant, fetchTenantAppGrants } from '../api/appGrants'
import { ApiRequestError } from '../api/http'
import AppGrantOpenDialog from './AppGrantOpenDialog.vue'
import { currentLocale, t } from '../i18n'
import {
  getAppGrantActionErrorMessage,
  getAppGrantFieldError,
  getAppGrantListErrorMessage,
  isRetryableAppError
} from '../i18n/errors'
import type {
  AppGrant,
  AppGrantListItem,
  GrantStatusFilter,
  GrantTargetOption,
  GrantTenantSummary
} from '../types/appGrant'

interface Props {
  visible: boolean
  tenant: GrantTenantSummary | null
}

const props = withDefaults(defineProps<Props>(), {
  visible: false,
  tenant: null
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const OPTION_PAGE_SIZE = 20

const items = ref<AppGrantListItem[]>([])
const loading = ref(false)
const listError = ref('')
const listRetryable = ref(false)
const status = ref<GrantStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const pendingGrantId = ref<string | null>(null)
const operationError = ref('')
const operationRetryable = ref(false)
const dialogVisible = ref(false)
const dialogOptions = ref<GrantTargetOption[]>([])
const dialogLoading = ref(false)
const dialogError = ref('')
const dialogRetryable = ref(false)
const dialogPage = ref(1)
const dialogTotal = ref(0)
const dialogKeyword = ref('')
const dialogSubmitting = ref(false)
const dialogErrorMessage = ref('')
const dialogFieldError = ref('')
const dialogSelected = ref('')
let requestSerial = 0
let dialogSerial = 0
let retryOperation: (() => Promise<void>) | null = null

const drawerVisible = computed({
  get: () => props.visible,
  set: (value: boolean) => {
    if (!value && dialogSubmitting.value) return
    emit('update:visible', value)
  }
})
const title = computed(() =>
  props.tenant
    ? `${t('grant.list.title')} - ${props.tenant.name}`
    : t('grant.list.title')
)
const emptyDescription = computed(() => {
  if (total.value > 0) return t('grant.list.emptyPage')
  return status.value === 'all' ? t('grant.list.emptyNoData') : t('grant.list.emptyNoMatch')
})
const dialogTargetLabel = computed(() => {
  const target = props.tenant
  return target ? `${target.code} · ${target.name}` : ''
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

function clearOperationFeedback(): void {
  operationError.value = ''
  operationRetryable.value = false
  retryOperation = null
}

function resetState(): void {
  requestSerial += 1
  dialogSerial += 1
  items.value = []
  loading.value = false
  listError.value = ''
  listRetryable.value = false
  status.value = 'all'
  page.value = 1
  pageSize.value = 20
  total.value = 0
  pendingGrantId.value = null
  dialogVisible.value = false
  dialogOptions.value = []
  dialogLoading.value = false
  dialogError.value = ''
  dialogTotal.value = 0
  dialogKeyword.value = ''
  dialogSubmitting.value = false
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  dialogSelected.value = ''
  clearOperationFeedback()
}

async function loadGrants(
  nextPage = page.value,
  nextPageSize = pageSize.value,
  nextStatus = status.value
): Promise<void> {
  const target = props.tenant
  if (!target) return
  const serial = ++requestSerial
  loading.value = true
  listError.value = ''
  listRetryable.value = false
  try {
    const result = await fetchTenantAppGrants(target.id, {
      page: nextPage,
      pageSize: nextPageSize,
      status: nextStatus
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
    if (isUnauthorized(error)) return
    if (isForbidden(error)) {
      listError.value = getAppGrantListErrorMessage(error)
      return
    }
    listError.value = getAppGrantListErrorMessage(error)
    listRetryable.value = isRetryableAppError(error)
  } finally {
    if (serial === requestSerial) loading.value = false
  }
}

watch(
  () => [props.visible, props.tenant?.id] as const,
  ([visible]) => {
    if (!visible) {
      resetState()
      return
    }
    if (!props.tenant) return
    items.value = []
    status.value = 'all'
    page.value = 1
    pageSize.value = 20
    total.value = 0
    clearOperationFeedback()
    void loadGrants(1, 20, 'all')
  },
  { immediate: true }
)

async function handleStatusChange(): Promise<void> {
  if (loading.value) return
  page.value = 1
  await loadGrants(1, pageSize.value, status.value)
}

async function handlePageChange(nextPage: number): Promise<void> {
  if (loading.value) return
  await loadGrants(nextPage, pageSize.value, status.value)
}

async function handlePageSizeChange(nextPageSize: number): Promise<void> {
  if (loading.value) return
  await loadGrants(1, nextPageSize, status.value)
}

async function handleRetry(): Promise<void> {
  if (loading.value) return
  await loadGrants()
}

function outcomeMessage(result: AppGrant): string {
  if (result.outcome === 'restored') return t('grant.outcome.restored')
  if (result.outcome === 'unchanged') return t('grant.outcome.unchanged')
  return t('grant.outcome.created')
}

async function handleRestore(grant: AppGrantListItem): Promise<void> {
  if (pendingGrantId.value) return
  clearOperationFeedback()
  pendingGrantId.value = grant.id
  try {
    const result = await enableAppGrant(grant.tenant.id, grant.app.id)
    ElMessage.success(outcomeMessage(result))
    await loadGrants()
  } catch (error) {
    if (isUnauthorized(error)) return
    if (isForbidden(error)) {
      items.value = []
      total.value = 0
      listError.value = getAppGrantActionErrorMessage(error)
      return
    }
    operationError.value = getAppGrantActionErrorMessage(error)
    operationRetryable.value = isRetryableAppError(error)
    if (operationRetryable.value) retryOperation = () => handleRestore(grant)
    if (error instanceof ApiRequestError && error.code === 4044) await loadGrants()
  } finally {
    pendingGrantId.value = null
  }
}

async function handleDisable(grant: AppGrantListItem): Promise<void> {
  if (pendingGrantId.value) return
  clearOperationFeedback()
  try {
    await ElMessageBox.confirm(
      t('grant.action.disableConfirm', { tenant: grant.tenant.name, app: grant.app.name }),
      t('grant.action.disableConfirmTitle'),
      {
        type: 'warning',
        confirmButtonText: t('grant.action.disable'),
        cancelButtonText: t('app.status.cancel')
      }
    )
  } catch {
    return
  }

  pendingGrantId.value = grant.id
  try {
    await disableAppGrant(grant.tenant.id, grant.app.id)
    ElMessage.success(t('grant.action.disableSuccess'))
    await loadGrants()
  } catch (error) {
    if (isUnauthorized(error)) return
    if (isForbidden(error)) {
      items.value = []
      total.value = 0
      listError.value = getAppGrantActionErrorMessage(error)
      return
    }
    operationError.value = getAppGrantActionErrorMessage(error)
    operationRetryable.value = isRetryableAppError(error)
    if (operationRetryable.value) retryOperation = () => handleDisable(grant)
    if (error instanceof ApiRequestError && error.code === 4044) await loadGrants()
  } finally {
    pendingGrantId.value = null
  }
}

async function handleOperationRetry(): Promise<void> {
  const retry = retryOperation
  if (!retry || pendingGrantId.value) return
  clearOperationFeedback()
  await retry()
}

async function loadAppOptions(nextPage: number, keyword: string): Promise<void> {
  const serial = ++dialogSerial
  dialogLoading.value = true
  dialogError.value = ''
  dialogRetryable.value = false
  try {
    const result = await fetchApps({
      page: nextPage,
      pageSize: OPTION_PAGE_SIZE,
      keyword: keyword.trim() || undefined,
      status: 'enabled'
    })
    if (serial !== dialogSerial) return
    dialogOptions.value = result.items.map((app) => ({
      id: app.id,
      code: app.code,
      name: app.name,
      status: app.status
    }))
    dialogPage.value = result.page
    dialogTotal.value = result.total
    dialogKeyword.value = keyword
  } catch (error) {
    if (serial !== dialogSerial) return
    dialogOptions.value = []
    dialogTotal.value = 0
    if (isUnauthorized(error)) return
    dialogError.value = getAppGrantActionErrorMessage(error)
    dialogRetryable.value = isRetryableAppError(error)
  } finally {
    if (serial === dialogSerial) dialogLoading.value = false
  }
}

function openDialog(): void {
  if (dialogSubmitting.value || !props.tenant) return
  clearOperationFeedback()
  dialogVisible.value = true
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  dialogSelected.value = ''
  dialogOptions.value = []
  dialogPage.value = 1
  dialogTotal.value = 0
  void loadAppOptions(1, '')
}

async function handleSearch(keyword: string): Promise<void> {
  await loadAppOptions(1, keyword)
}

async function handleOptionPage(nextPage: number): Promise<void> {
  await loadAppOptions(nextPage, dialogKeyword.value)
}

async function handleOptionsRetry(): Promise<void> {
  await loadAppOptions(dialogPage.value, dialogKeyword.value)
}

async function handleConfirm(appId: string): Promise<void> {
  const target = props.tenant
  if (!target || !appId || dialogSubmitting.value) return
  dialogSubmitting.value = true
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  try {
    const result = await enableAppGrant(target.id, appId)
    dialogVisible.value = false
    ElMessage.success(outcomeMessage(result))
    await loadGrants()
  } catch (error) {
    if (isUnauthorized(error)) return
    dialogFieldError.value = getAppGrantFieldError(error, 'appId')
    dialogErrorMessage.value = getAppGrantActionErrorMessage(error)
    dialogRetryable.value = isRetryableAppError(error)
  } finally {
    dialogSubmitting.value = false
  }
}

async function handleDialogRetry(): Promise<void> {
  if (!dialogRetryable.value) return
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  await loadAppOptions(dialogPage.value, dialogKeyword.value)
}
</script>

<template>
  <el-drawer
    v-model="drawerVisible"
    :title="title"
    size="640px"
    :close-on-click-modal="!dialogSubmitting"
    :close-on-press-escape="!dialogSubmitting"
    :show-close="!dialogSubmitting"
    data-testid="tenant-app-grant-drawer"
  >
    <div class="grant-content">
      <p class="grant-subtitle">{{ t('grant.list.tenantSubtitle') }}</p>

      <div class="grant-toolbar">
        <el-select
          v-model="status"
          class="grant-status-filter"
          data-testid="drawer-grant-status-filter"
          :aria-label="t('grant.list.statusAria')"
          :disabled="loading"
          @change="handleStatusChange"
        >
          <el-option :label="t('grant.list.statusAll')" value="all" />
          <el-option :label="t('app.status.enabled')" value="enabled" />
          <el-option :label="t('app.status.disabled')" value="disabled" />
        </el-select>
        <el-button data-testid="drawer-open-grant" :disabled="loading || !tenant" @click="openDialog">
          {{ t('grant.action.open') }}
        </el-button>
      </div>

      <el-alert
        v-if="listError"
        class="grant-alert"
        type="error"
        :title="listError"
        :closable="false"
        show-icon
      >
        <el-button v-if="listRetryable" data-testid="drawer-retry-list" @click="handleRetry">
          {{ t('grant.list.retry') }}
        </el-button>
      </el-alert>
      <el-alert
        v-if="operationError"
        class="grant-alert"
        type="error"
        :title="operationError"
        :closable="false"
        show-icon
      >
        <el-button
          v-if="operationRetryable"
          data-testid="drawer-retry-operation"
          @click="handleOperationRetry"
        >
          {{ t('grant.list.retry') }}
        </el-button>
      </el-alert>
      <div v-if="loading" class="grant-loading" role="status">
        {{ t('grant.list.loading') }}
      </div>

      <div class="grant-table-scroll">
        <table class="grant-table" data-testid="drawer-grant-table">
          <thead>
            <tr>
              <th>{{ t('grant.list.columnId') }}</th>
              <th>{{ t('grant.list.columnApp') }}</th>
              <th>{{ t('grant.list.columnStatus') }}</th>
              <th>{{ t('grant.list.columnCurrentEffective') }}</th>
              <th>{{ t('grant.list.columnCreatedAt') }}</th>
              <th>{{ t('grant.list.columnUpdatedAt') }}</th>
              <th>{{ t('grant.list.columnActions') }}</th>
            </tr>
          </thead>
          <tbody v-if="items.length">
            <tr v-for="grant in items" :key="grant.id">
              <td>{{ grant.id }}</td>
              <td>{{ grant.app.code }} · {{ grant.app.name }}</td>
              <td :data-testid="`drawer-grant-status-${grant.id}`">
                <el-tag :type="grant.status === 'enabled' ? 'success' : 'info'">
                  {{ t(grant.status === 'enabled' ? 'app.status.enabled' : 'app.status.disabled') }}
                </el-tag>
              </td>
              <td :data-testid="`drawer-grant-effective-${grant.id}`">
                {{
                  t(
                    grant.currentEffective
                      ? 'grant.current.effective'
                      : 'grant.current.ineffective'
                  )
                }}
              </td>
              <td>{{ formatTime(grant.createdAt) }}</td>
              <td>{{ formatTime(grant.updatedAt) }}</td>
              <td class="grant-actions">
                <el-button
                  v-if="grant.status === 'disabled'"
                  :data-testid="`drawer-restore-${grant.id}`"
                  link
                  type="primary"
                  :loading="pendingGrantId === grant.id"
                  :disabled="pendingGrantId !== null"
                  @click="handleRestore(grant)"
                >
                  {{ t('grant.action.restore') }}
                </el-button>
                <template v-else>
                  <span :data-testid="`drawer-enabled-hint-${grant.id}`" class="grant-enabled-hint">
                    {{ t('grant.action.enabled') }}
                  </span>
                  <el-button
                    :data-testid="`drawer-disable-${grant.id}`"
                    link
                    type="danger"
                    :loading="pendingGrantId === grant.id"
                    :disabled="pendingGrantId !== null"
                    @click="handleDisable(grant)"
                  >
                    {{ t('grant.action.disable') }}
                  </el-button>
                </template>
              </td>
            </tr>
          </tbody>
          <tbody v-else>
            <tr>
              <td colspan="7" class="grant-empty">
                <el-empty v-if="!loading && !listError" :description="emptyDescription" />
                <span v-else-if="listError">{{ t('grant.list.loadFailed') }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <el-pagination
        class="grant-pagination"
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
    </div>

    <AppGrantOpenDialog
      v-model:visible="dialogVisible"
      v-model:selected="dialogSelected"
      mode="tenant"
      :target-label="dialogTargetLabel"
      :options="dialogOptions"
      :option-loading="dialogLoading"
      :option-error="dialogError"
      :option-page="dialogPage"
      :option-page-size="OPTION_PAGE_SIZE"
      :option-total="dialogTotal"
      :submitting="dialogSubmitting"
      :error-message="dialogErrorMessage"
      :field-error="dialogFieldError"
      :retryable="dialogRetryable"
      @search="handleSearch"
      @page-change="handleOptionPage"
      @retry-options="handleOptionsRetry"
      @confirm="handleConfirm"
      @retry="handleDialogRetry"
    />
  </el-drawer>
</template>

<style scoped>
.grant-content {
  display: grid;
  gap: var(--spacing-md);
}

.grant-subtitle {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.grant-toolbar {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.grant-status-filter {
  width: 160px;
}

.grant-alert {
  margin-bottom: 0;
}

.grant-loading {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  text-align: center;
}

.grant-table-scroll {
  overflow-x: auto;
}

.grant-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-sm);
}

.grant-table th,
.grant-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.grant-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.grant-table tbody tr:hover {
  background: var(--border-color-light);
}

.grant-enabled-hint {
  margin-right: var(--spacing-sm);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.grant-empty {
  height: 160px;
  text-align: center !important;
}

.grant-pagination {
  justify-content: flex-end;
}
</style>
