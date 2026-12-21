<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw, LocationQueryValue } from 'vue-router'
import {
  ElAlert,
  ElButton,
  ElEmpty,
  ElInput,
  ElMessage,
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
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import { createApp, fetchApps } from '../api/apps'
import { ApiRequestError } from '../api/http'
import AppFormDialog from '../components/AppFormDialog.vue'
import { currentLocale, t } from '../i18n'
import {
  getAppActionErrorMessage,
  getAppFormFieldErrors,
  getAppListErrorMessage
} from '../i18n/errors'
import type {
  AppFormField,
  AppListItem,
  AppListQuery,
  AppStatusFilter,
  CreateAppInput
} from '../types/app'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
const status = ref<AppStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const items = ref<AppListItem[]>([])
const loading = ref(false)
const listError = ref('')
const retryable = ref(false)
const currentQuery = ref<AppListQuery>({ page: 1, pageSize: 20, status: 'all' })
let requestSerial = 0
const formVisible = ref(false)
const formSubmitting = ref(false)
const formError = ref('')
const formFieldErrors = ref<Partial<Record<AppFormField, string>>>({})

const hasEffectiveFilter = computed(
  () => Boolean(currentQuery.value.keyword?.trim()) || currentQuery.value.status !== 'all'
)
const emptyDescription = computed(() => {
  if (total.value > 0) return t('app.list.emptyPage')
  return hasEffectiveFilter.value ? t('app.list.emptyNoMatch') : t('app.list.emptyNoData')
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

function parseListQuery(query: typeof route.query): AppListQuery {
  const queryStatus = firstQueryValue(query.status)
  return {
    page: parsePositiveInteger(firstQueryValue(query.page), 1),
    pageSize: parsePositiveInteger(firstQueryValue(query.pageSize), 20, 100),
    keyword: firstQueryValue(query.keyword) || '',
    status: queryStatus === 'enabled' || queryStatus === 'disabled' ? queryStatus : 'all'
  }
}

function buildRouteQuery(query: AppListQuery): LocationQueryRaw {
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

async function loadApps(query: AppListQuery = currentQuery.value): Promise<void> {
  const serial = ++requestSerial
  currentQuery.value = query
  loading.value = true
  listError.value = ''
  retryable.value = false

  try {
    const result = await fetchApps({ ...query, keyword: query.keyword?.trim() || undefined })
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
    listError.value = getAppListErrorMessage(error)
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
    void loadApps(parsed)
  },
  { immediate: true, deep: true }
)

async function updateQuery(nextPage: number, nextPageSize = pageSize.value): Promise<void> {
  const query: AppListQuery = {
    page: nextPage,
    pageSize: nextPageSize,
    keyword: keyword.value.trim(),
    status: status.value
  }
  const target = router.resolve({ name: 'app-list', query: buildRouteQuery(query) })
  if (target.fullPath === route.fullPath) {
    await loadApps(query)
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
  await loadApps()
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
  formVisible.value = false
}

function resetFormFeedback(): void {
  formError.value = ''
  formFieldErrors.value = {}
}

function openCreateDialog(): void {
  if (formSubmitting.value) return
  listError.value = ''
  resetFormFeedback()
  formVisible.value = true
}

function handleFormFieldInput(field: AppFormField): void {
  delete formFieldErrors.value[field]
}

function handleFormClosed(): void {
  resetFormFeedback()
}

async function handleFormSubmit(payload: CreateAppInput): Promise<void> {
  if (formSubmitting.value) return
  formSubmitting.value = true
  resetFormFeedback()

  try {
    await createApp(payload)
    formVisible.value = false
    ElMessage.success(t('app.list.created'))
    await loadApps()
  } catch (error) {
    if (isUnauthorized(error)) {
      clearSensitiveData()
      return
    }
    if (isForbidden(error)) {
      clearSensitiveData()
      listError.value = getAppActionErrorMessage(error)
      return
    }
    formFieldErrors.value = getAppFormFieldErrors(error)
    formError.value = getAppActionErrorMessage(error)
  } finally {
    formSubmitting.value = false
  }
}
</script>

<template>
  <section class="app-list-page" aria-labelledby="app-list-title">
    <div class="page-heading">
      <div>
        <h1 id="app-list-title">{{ t('app.list.title') }}</h1>
        <p>{{ t('app.list.subtitle') }}</p>
      </div>
      <el-button data-testid="open-create" type="primary" @click="openCreateDialog">
        {{ t('app.list.create') }}
      </el-button>
    </div>

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        data-testid="keyword-input"
        clearable
        :placeholder="t('app.list.keywordPlaceholder')"
        :aria-label="t('app.list.keywordAria')"
        @keyup.enter="handleSearch"
      />
      <el-select
        v-model="status"
        data-testid="status-filter"
        :aria-label="t('app.list.statusAria')"
        @change="handleStatusChange"
      >
        <el-option :label="t('app.list.statusAll')" value="all" />
        <el-option :label="t('app.status.enabled')" value="enabled" />
        <el-option :label="t('app.status.disabled')" value="disabled" />
      </el-select>
      <el-button data-testid="search-button" type="primary" :disabled="loading" @click="handleSearch">
        {{ t('app.list.search') }}
      </el-button>
      <el-button data-testid="reset-button" :disabled="loading" @click="handleReset">
        {{ t('app.list.reset') }}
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
        {{ t('app.list.retry') }}
      </el-button>
    </el-alert>
    <div v-if="loading" class="list-loading" role="status">
      {{ t('app.list.loading') }}
    </div>

    <div class="app-table-scroll">
      <table class="app-table" data-testid="app-table">
        <thead>
          <tr>
            <th>{{ t('app.list.columnId') }}</th>
            <th>{{ t('app.list.columnCode') }}</th>
            <th>{{ t('app.list.columnName') }}</th>
            <th>{{ t('app.list.columnStatus') }}</th>
            <th>{{ t('app.list.columnCreatedAt') }}</th>
            <th>{{ t('app.list.columnUpdatedAt') }}</th>
          </tr>
        </thead>
        <tbody v-if="items.length">
          <tr v-for="app in items" :key="app.id">
            <td>{{ app.id }}</td>
            <td>
              <RouterLink
                :data-testid="`app-detail-${app.id}`"
                :to="{ name: 'app-detail', params: { id: app.id }, query: { ...route.query } }"
              >
                {{ app.code }}
              </RouterLink>
            </td>
            <td>{{ app.name }}</td>
            <td>
              <el-tag :type="app.status === 'enabled' ? 'success' : 'info'">
                {{ t(app.status === 'enabled' ? 'app.status.enabled' : 'app.status.disabled') }}
              </el-tag>
            </td>
            <td>{{ formatTime(app.createdAt) }}</td>
            <td>{{ formatTime(app.updatedAt) }}</td>
          </tr>
        </tbody>
        <tbody v-else>
          <tr>
            <td colspan="6" class="app-empty">
              <el-empty v-if="!loading && !listError" :description="emptyDescription" />
              <span v-else-if="listError">{{ t('app.list.loadFailed') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <el-pagination
      class="app-pagination"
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

    <AppFormDialog
      v-model:visible="formVisible"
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
.app-list-page {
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

.app-table-scroll {
  overflow-x: auto;
}

.app-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-base);
}

.app-table th,
.app-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.app-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.app-table tbody tr:hover {
  background: var(--border-color-light);
}

.app-empty {
  height: 180px;
  text-align: center !important;
}

.app-pagination {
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
