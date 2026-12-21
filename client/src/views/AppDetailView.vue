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
import { fetchApp, setAppStatus } from '../api/apps'
import { disableAppGrant, enableAppGrant, fetchAppTenantGrants } from '../api/appGrants'
import { fetchTenants } from '../api/tenants'
import { ApiRequestError } from '../api/http'
import AppGrantOpenDialog from '../components/AppGrantOpenDialog.vue'
import { currentLocale, t } from '../i18n'
import {
  getAppActionErrorMessage,
  getAppGrantActionErrorMessage,
  getAppGrantFieldError,
  getAppGrantListErrorMessage,
  getAppReadErrorMessage,
  isRetryableAppError
} from '../i18n/errors'
import type { App, AppStatus } from '../types/app'
import type {
  AppGrant,
  AppGrantListItem,
  GrantListQuery,
  GrantStatusFilter,
  GrantTargetOption
} from '../types/appGrant'

const OPTION_PAGE_SIZE = 20

const route = useRoute()
const app = ref<App | null>(null)
const detailLoading = ref(false)
const detailError = ref('')
const detailRetryable = ref(false)
const notFound = ref(false)
const grants = ref<AppGrantListItem[]>([])
const grantsLoading = ref(false)
const grantsError = ref('')
const grantsRetryable = ref(false)
const status = ref<GrantStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const currentQuery = ref<GrantListQuery>({ page: 1, pageSize: 20, status: 'all' })
const pendingStatus = ref(false)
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

const appId = computed(() => (Array.isArray(route.params.id) ? route.params.id[0] : route.params.id))
const backQuery = computed(() => ({ ...route.query }))
const isBusy = computed(() => detailLoading.value || grantsLoading.value)
const emptyDescription = computed(() => {
  if (total.value > 0) return t('grant.list.emptyPage')
  return status.value === 'all' ? t('grant.list.emptyNoData') : t('grant.list.emptyNoMatch')
})
const dialogTargetLabel = computed(() => {
  const target = app.value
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

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 4043
}

function clearOperationFeedback(): void {
  operationError.value = ''
  operationRetryable.value = false
  retryOperation = null
}

function clearSensitiveData(): void {
  app.value = null
  grants.value = []
  total.value = 0
  detailError.value = ''
  grantsError.value = ''
  notFound.value = false
  pendingStatus.value = false
  pendingGrantId.value = null
  dialogVisible.value = false
  dialogOptions.value = []
  clearOperationFeedback()
}

async function loadContent(id: string, query: GrantListQuery): Promise<void> {
  const serial = ++requestSerial
  currentQuery.value = { ...query }
  detailLoading.value = true
  grantsLoading.value = true
  detailError.value = ''
  detailRetryable.value = false
  grantsError.value = ''
  grantsRetryable.value = false
  notFound.value = false
  grants.value = []

  const [detailResult, grantsResult] = await Promise.allSettled([
    fetchApp(id),
    fetchAppTenantGrants(id, query)
  ])
  if (serial !== requestSerial) return
  detailLoading.value = false
  grantsLoading.value = false

  const detailFailure = detailResult.status === 'rejected' ? detailResult.reason : null
  const grantsFailure = grantsResult.status === 'rejected' ? grantsResult.reason : null
  if (isUnauthorized(detailFailure) || isUnauthorized(grantsFailure)) {
    clearSensitiveData()
    return
  }
  if (isForbidden(detailFailure) || isForbidden(grantsFailure)) {
    const error = isForbidden(detailFailure) ? detailFailure : grantsFailure
    clearSensitiveData()
    detailError.value = getAppReadErrorMessage(error)
    return
  }
  if (isNotFound(detailFailure) || isNotFound(grantsFailure)) {
    clearSensitiveData()
    notFound.value = true
    return
  }

  if (detailResult.status === 'rejected') {
    clearSensitiveData()
    detailError.value = getAppReadErrorMessage(detailResult.reason)
    detailRetryable.value = isRetryableAppError(detailResult.reason)
    return
  }
  app.value = detailResult.value

  if (grantsResult.status === 'rejected') {
    grants.value = []
    total.value = 0
    grantsError.value = getAppGrantListErrorMessage(grantsResult.reason)
    grantsRetryable.value = isRetryableAppError(grantsResult.reason)
    return
  }

  grants.value = grantsResult.value.items
  page.value = grantsResult.value.page
  pageSize.value = grantsResult.value.pageSize
  total.value = grantsResult.value.total
}

watch(
  appId,
  (id) => {
    requestSerial += 1
    clearSensitiveData()
    detailLoading.value = false
    grantsLoading.value = false
    status.value = 'all'
    page.value = 1
    pageSize.value = 20
    const query: GrantListQuery = { page: 1, pageSize: 20, status: 'all' }
    currentQuery.value = query
    if (id) void loadContent(id, query)
  },
  { immediate: true }
)

async function handleGrantStatusChange(): Promise<void> {
  if (isBusy.value || !appId.value) return
  page.value = 1
  await loadContent(appId.value, { page: 1, pageSize: pageSize.value, status: status.value })
}

async function handlePageChange(nextPage: number): Promise<void> {
  if (isBusy.value || !appId.value) return
  await loadContent(appId.value, { ...currentQuery.value, page: nextPage })
}

async function handlePageSizeChange(nextPageSize: number): Promise<void> {
  if (isBusy.value || !appId.value) return
  page.value = 1
  await loadContent(appId.value, { page: 1, pageSize: nextPageSize, status: status.value })
}

async function handleRetry(): Promise<void> {
  if (isBusy.value || !appId.value) return
  await loadContent(appId.value, currentQuery.value)
}

async function handleStatusToggle(): Promise<void> {
  const target = app.value
  if (!target || pendingStatus.value || pendingGrantId.value) return
  const targetStatus: AppStatus = target.status === 'enabled' ? 'disabled' : 'enabled'
  clearOperationFeedback()

  if (targetStatus === 'disabled') {
    try {
      await ElMessageBox.confirm(
        t('app.status.disableConfirm', { name: target.name }),
        t('app.status.confirmTitle'),
        {
          type: 'warning',
          confirmButtonText: t('app.status.confirm'),
          cancelButtonText: t('app.status.cancel')
        }
      )
    } catch {
      return
    }
  }

  pendingStatus.value = true
  try {
    const updated = await setAppStatus(target.id, targetStatus)
    if (appId.value === target.id) app.value = updated
    ElMessage.success(
      t(targetStatus === 'enabled' ? 'app.status.enabledSuccess' : 'app.status.disabledSuccess')
    )
    if (appId.value === target.id) await loadContent(target.id, currentQuery.value)
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getAppActionErrorMessage(error)
      return
    }
    operationError.value = getAppActionErrorMessage(error)
    operationRetryable.value = isRetryableAppError(error)
    if (operationRetryable.value) retryOperation = handleStatusToggle
  } finally {
    pendingStatus.value = false
  }
}

function outcomeMessage(result: AppGrant): string {
  if (result.outcome === 'restored') return t('grant.outcome.restored')
  if (result.outcome === 'unchanged') return t('grant.outcome.unchanged')
  return t('grant.outcome.created')
}

function refreshAfterGrant(): Promise<void> {
  return appId.value ? loadContent(appId.value, currentQuery.value) : Promise.resolve()
}

async function handleGrantRestore(grant: AppGrantListItem): Promise<void> {
  if (pendingGrantId.value || pendingStatus.value) return
  clearOperationFeedback()
  pendingGrantId.value = grant.id
  try {
    const result = await enableAppGrant(grant.tenant.id, grant.app.id)
    ElMessage.success(outcomeMessage(result))
    await refreshAfterGrant()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getAppGrantActionErrorMessage(error)
      return
    }
    operationError.value = getAppGrantActionErrorMessage(error)
    operationRetryable.value = isRetryableAppError(error)
    if (operationRetryable.value) retryOperation = () => handleGrantRestore(grant)
    if (error instanceof ApiRequestError && error.code === 4044) await refreshAfterGrant()
  } finally {
    pendingGrantId.value = null
  }
}

async function handleGrantDisable(grant: AppGrantListItem): Promise<void> {
  if (pendingGrantId.value || pendingStatus.value) return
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
    await refreshAfterGrant()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      detailError.value = getAppGrantActionErrorMessage(error)
      return
    }
    operationError.value = getAppGrantActionErrorMessage(error)
    operationRetryable.value = isRetryableAppError(error)
    if (operationRetryable.value) retryOperation = () => handleGrantDisable(grant)
    if (error instanceof ApiRequestError && error.code === 4044) await refreshAfterGrant()
  } finally {
    pendingGrantId.value = null
  }
}

async function handleOperationRetry(): Promise<void> {
  const retry = retryOperation
  if (!retry || pendingStatus.value || pendingGrantId.value) return
  clearOperationFeedback()
  await retry()
}

async function loadTenantOptions(nextPage: number, keyword: string): Promise<void> {
  const serial = ++dialogSerial
  dialogLoading.value = true
  dialogError.value = ''
  dialogRetryable.value = false
  try {
    const result = await fetchTenants({
      page: nextPage,
      pageSize: OPTION_PAGE_SIZE,
      keyword: keyword.trim() || undefined,
      status: 'enabled'
    })
    if (serial !== dialogSerial) return
    dialogOptions.value = result.items.map((tenant) => ({
      id: tenant.id,
      code: tenant.code,
      name: tenant.name,
      status: tenant.status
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

function openGrantDialog(): void {
  if (dialogSubmitting.value) return
  clearOperationFeedback()
  dialogVisible.value = true
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  dialogSelected.value = ''
  dialogOptions.value = []
  dialogPage.value = 1
  dialogTotal.value = 0
  void loadTenantOptions(1, '')
}

async function handleGrantSearch(keyword: string): Promise<void> {
  await loadTenantOptions(1, keyword)
}

async function handleGrantOptionPage(nextPage: number): Promise<void> {
  await loadTenantOptions(nextPage, dialogKeyword.value)
}

async function handleGrantOptionsRetry(): Promise<void> {
  await loadTenantOptions(dialogPage.value, dialogKeyword.value)
}

async function handleGrantConfirm(tenantId: string): Promise<void> {
  const target = app.value
  if (!target || !tenantId || dialogSubmitting.value) return
  dialogSubmitting.value = true
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  try {
    const result = await enableAppGrant(tenantId, target.id)
    dialogVisible.value = false
    ElMessage.success(outcomeMessage(result))
    await refreshAfterGrant()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    dialogFieldError.value = getAppGrantFieldError(error, 'tenantId')
    dialogErrorMessage.value = getAppGrantActionErrorMessage(error)
    dialogRetryable.value = isRetryableAppError(error)
  } finally {
    dialogSubmitting.value = false
  }
}

async function handleGrantDialogRetry(): Promise<void> {
  if (!dialogRetryable.value) return
  dialogErrorMessage.value = ''
  dialogFieldError.value = ''
  await loadTenantOptions(dialogPage.value, dialogKeyword.value)
}
</script>

<template>
  <section class="app-detail-page" aria-labelledby="app-detail-title">
    <div class="detail-toolbar">
      <RouterLink data-testid="back-to-list" :to="{ name: 'app-list', query: backQuery }">
        {{ t('app.detail.back') }}
      </RouterLink>
    </div>

    <div v-if="detailLoading && !app" class="detail-loading" role="status">
      {{ t('app.detail.loading') }}
    </div>

    <el-result
      v-else-if="notFound"
      icon="warning"
      :title="t('app.detail.notFoundTitle')"
      :sub-title="t('app.detail.notFoundSubtitle')"
    >
      <template #extra>
        <RouterLink data-testid="back-from-not-found" :to="{ name: 'app-list', query: backQuery }">
          {{ t('app.detail.back') }}
        </RouterLink>
      </template>
    </el-result>

    <el-alert v-else-if="detailError" type="error" :title="detailError" :closable="false" show-icon>
      <el-button
        v-if="detailRetryable"
        data-testid="retry-detail"
        :disabled="isBusy"
        @click="handleRetry"
      >
        {{ t('app.list.retry') }}
      </el-button>
    </el-alert>

    <template v-else-if="app">
      <div class="detail-heading">
        <div>
          <h1 id="app-detail-title">{{ app.name }}</h1>
          <p>{{ t('app.detail.title') }}</p>
        </div>
        <el-button
          data-testid="toggle-app-status"
          :type="app.status === 'enabled' ? 'danger' : 'primary'"
          :loading="pendingStatus"
          :disabled="pendingGrantId !== null"
          @click="handleStatusToggle"
        >
          {{ t(app.status === 'enabled' ? 'app.status.disable' : 'app.status.enable') }}
        </el-button>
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
          :disabled="pendingStatus || pendingGrantId !== null"
          @click="handleOperationRetry"
        >
          {{ t('app.list.retry') }}
        </el-button>
      </el-alert>

      <el-descriptions :column="1" border data-testid="app-descriptions">
        <el-descriptions-item :label="t('app.list.columnId')">{{ app.id }}</el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.code')">{{ app.code }}</el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.name')">{{ app.name }}</el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.status')">
          <el-tag :type="app.status === 'enabled' ? 'success' : 'info'">
            {{ t(app.status === 'enabled' ? 'app.status.enabled' : 'app.status.disabled') }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.remark')">
          {{ app.remark || t('app.detail.noRemark') }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.createdAt')">
          {{ formatTime(app.createdAt) }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('app.detail.updatedAt')">
          {{ formatTime(app.updatedAt) }}
        </el-descriptions-item>
      </el-descriptions>

      <section class="app-grants" aria-labelledby="app-grants-title">
        <div class="grants-heading">
          <div>
            <h2 id="app-grants-title">{{ t('grant.list.title') }}</h2>
            <p class="grants-subtitle">{{ t('grant.list.appSubtitle') }}</p>
          </div>
          <div class="grant-tools">
            <el-select
              v-model="status"
              class="grant-status-filter"
              data-testid="grant-status-filter"
              :aria-label="t('grant.list.statusAria')"
              :disabled="isBusy"
              @change="handleGrantStatusChange"
            >
              <el-option :label="t('grant.list.statusAll')" value="all" />
              <el-option :label="t('app.status.enabled')" value="enabled" />
              <el-option :label="t('app.status.disabled')" value="disabled" />
            </el-select>
            <el-button data-testid="open-grant" :disabled="isBusy" @click="openGrantDialog">
              {{ t('grant.action.open') }}
            </el-button>
          </div>
        </div>

        <el-alert
          v-if="grantsError"
          class="grants-alert"
          type="error"
          :title="grantsError"
          :closable="false"
          show-icon
        >
          <el-button
            v-if="grantsRetryable"
            data-testid="retry-grants"
            :disabled="isBusy"
            @click="handleRetry"
          >
            {{ t('grant.list.retry') }}
          </el-button>
        </el-alert>
        <div v-if="grantsLoading" class="grants-loading" role="status">
          {{ t('grant.list.loading') }}
        </div>

        <div class="app-grants-table-scroll">
          <table class="app-grants-table" data-testid="app-grants-table">
            <thead>
              <tr>
                <th>{{ t('grant.list.columnId') }}</th>
                <th>{{ t('grant.list.columnTenant') }}</th>
                <th>{{ t('grant.list.columnStatus') }}</th>
                <th>{{ t('grant.list.columnCurrentEffective') }}</th>
                <th>{{ t('grant.list.columnCreatedAt') }}</th>
                <th>{{ t('grant.list.columnUpdatedAt') }}</th>
                <th>{{ t('grant.list.columnActions') }}</th>
              </tr>
            </thead>
            <tbody v-if="grants.length">
              <tr v-for="grant in grants" :key="grant.id">
                <td>{{ grant.id }}</td>
                <td>{{ grant.tenant.code }} · {{ grant.tenant.name }}</td>
                <td :data-testid="`grant-status-${grant.id}`">
                  <el-tag :type="grant.status === 'enabled' ? 'success' : 'info'">
                    {{ t(grant.status === 'enabled' ? 'app.status.enabled' : 'app.status.disabled') }}
                  </el-tag>
                </td>
                <td :data-testid="`grant-effective-${grant.id}`">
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
                    :data-testid="`restore-${grant.id}`"
                    link
                    type="primary"
                    :loading="pendingGrantId === grant.id"
                    :disabled="pendingGrantId !== null || pendingStatus"
                    @click="handleGrantRestore(grant)"
                  >
                    {{ t('grant.action.restore') }}
                  </el-button>
                  <template v-else>
                    <span :data-testid="`enabled-hint-${grant.id}`" class="grant-enabled-hint">
                      {{ t('grant.action.enabled') }}
                    </span>
                    <el-button
                      :data-testid="`disable-${grant.id}`"
                      link
                      type="danger"
                      :loading="pendingGrantId === grant.id"
                      :disabled="pendingGrantId !== null || pendingStatus"
                      @click="handleGrantDisable(grant)"
                    >
                      {{ t('grant.action.disable') }}
                    </el-button>
                  </template>
                </td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr>
                <td colspan="7" class="app-grants-empty">
                  <el-empty v-if="!grantsLoading && !grantsError" :description="emptyDescription" />
                  <span v-else-if="grantsError">{{ t('grant.list.loadFailed') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <el-pagination
          class="app-grants-pagination"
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

    <AppGrantOpenDialog
      v-model:visible="dialogVisible"
      v-model:selected="dialogSelected"
      mode="app"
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
      @search="handleGrantSearch"
      @page-change="handleGrantOptionPage"
      @retry-options="handleGrantOptionsRetry"
      @confirm="handleGrantConfirm"
      @retry="handleGrantDialogRetry"
    />
  </section>
</template>

<style scoped>
.app-detail-page {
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

.detail-heading h1 {
  margin: 0 0 var(--spacing-xs);
  font-size: var(--font-size-xl);
}

.detail-heading p {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.operation-alert {
  margin-bottom: var(--spacing-lg);
}

.detail-loading,
.grants-loading {
  padding: var(--spacing-lg);
  color: var(--text-secondary);
  text-align: center;
}

.app-grants {
  margin-top: var(--spacing-lg);
  padding-top: var(--spacing-lg);
  border-top: 1px solid var(--border-color);
}

.grants-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  margin-bottom: var(--spacing-md);
}

.grants-heading h2 {
  margin: 0;
  font-size: var(--font-size-lg);
}

.grants-subtitle {
  margin: var(--spacing-xs) 0 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.grant-tools {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.grant-status-filter {
  width: 160px;
}

.grants-alert {
  margin-bottom: var(--spacing-md);
}

.app-grants-table-scroll {
  overflow-x: auto;
}

.app-grants-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-base);
}

.app-grants-table th,
.app-grants-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.app-grants-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.app-grants-table tbody tr:hover {
  background: var(--border-color-light);
}

.grant-enabled-hint {
  margin-right: var(--spacing-sm);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.app-grants-empty {
  height: 160px;
  text-align: center !important;
}

.app-grants-pagination {
  margin-top: var(--spacing-lg);
  justify-content: flex-end;
}
</style>
