<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { LocationQueryRaw, LocationQueryValue } from 'vue-router'
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElEmpty,
  ElForm,
  ElFormItem,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElSelect,
  ElTag
} from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/form/style/css'
import 'element-plus/es/components/form-item/style/css'
import 'element-plus/es/components/input/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import { createTenant, fetchTenants, setTenantStatus } from '../api/tenants'
import { ApiRequestError, getErrorMessage } from '../api/http'
import type {
  TenantListItem,
  TenantListQuery,
  TenantStatusFilter,
  TenantStatus
} from '../types/tenant'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
const status = ref<TenantStatusFilter>('all')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const items = ref<TenantListItem[]>([])
const loading = ref(false)
const listError = ref('')
const operationError = ref('')
const pendingStatusId = ref<string | null>(null)
const currentQuery = ref<TenantListQuery>({ page: 1, pageSize: 20, status: 'all' })
let requestSerial = 0

const createDialogVisible = ref(false)
const creating = ref(false)
const createError = ref('')
const createFormRef = ref<FormInstance>()
const serverErrors = ref<Record<string, string[]>>({})
const createForm = reactive({
  code: '',
  name: '',
  remark: ''
})

const createRules: FormRules = {
  code: [
    {
      validator: (_rule, value, callback) => {
        if (typeof value !== 'string' || value.length < 2 || value.length > 32) {
          callback(new Error('租户编码长度须为 2～32 个字符'))
        } else if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)) {
          callback(new Error('编码须以小写字母开头，仅含小写字母、数字和短横线分段'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ],
  name: [
    {
      validator: (_rule, value, callback) => {
        const name = typeof value === 'string' ? value.trim() : ''
        if (!name) {
          callback(new Error('请输入租户名称'))
        } else if (name.length > 100) {
          callback(new Error('租户名称不能超过 100 个字符'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ],
  remark: [
    {
      validator: (_rule, value, callback) => {
        if (typeof value === 'string' && value.trim().length > 500) {
          callback(new Error('备注不能超过 500 个字符'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

function firstQueryValue(value: LocationQueryValue | LocationQueryValue[]): string | null {
  return Array.isArray(value) ? value[0] : value
}

function parsePositiveInteger(value: string | null, fallback: number, maximum?: number): number {
  if (!value || !/^[1-9][0-9]*$/.test(value)) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || (maximum !== undefined && parsed > maximum)) return fallback
  return parsed
}

function parseListQuery(query: typeof route.query): TenantListQuery {
  const queryStatus = firstQueryValue(query.status)
  return {
    page: parsePositiveInteger(firstQueryValue(query.page), 1),
    pageSize: parsePositiveInteger(firstQueryValue(query.pageSize), 20, 100),
    keyword: firstQueryValue(query.keyword) || '',
    status: queryStatus === 'enabled' || queryStatus === 'disabled' ? queryStatus : 'all'
  }
}

function buildRouteQuery(query: TenantListQuery): LocationQueryRaw {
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
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function detailLocation(tenant: TenantListItem) {
  return {
    name: 'tenant-detail',
    params: { id: tenant.id },
    query: buildRouteQuery(currentQuery.value)
  }
}

async function loadTenants(query: TenantListQuery = currentQuery.value): Promise<void> {
  const serial = ++requestSerial
  currentQuery.value = query
  loading.value = true
  listError.value = ''

  try {
    const result = await fetchTenants({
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
    if (error instanceof ApiRequestError && error.code === 4010) return
    items.value = []
    total.value = 0
    listError.value = getErrorMessage(error)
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
    void loadTenants(parsed)
  },
  { immediate: true, deep: true }
)

async function updateQuery(nextPage: number, nextPageSize = pageSize.value): Promise<void> {
  const query: TenantListQuery = {
    page: nextPage,
    pageSize: nextPageSize,
    keyword: keyword.value.trim(),
    status: status.value
  }
  const target = router.resolve({ name: 'tenant-list', query: buildRouteQuery(query) })
  if (target.fullPath === route.fullPath) {
    await loadTenants(query)
  } else {
    await router.push(target)
  }
}

async function handleSearch(): Promise<void> {
  await updateQuery(1)
}

async function handleReset(): Promise<void> {
  keyword.value = ''
  status.value = 'all'
  await updateQuery(1)
}

async function handlePageChange(nextPage: number): Promise<void> {
  await updateQuery(nextPage)
}

async function handlePageSizeChange(nextPageSize: number): Promise<void> {
  await updateQuery(1, nextPageSize)
}

function resetCreateForm(): void {
  createForm.code = ''
  createForm.name = ''
  createForm.remark = ''
  createError.value = ''
  serverErrors.value = {}
  createFormRef.value?.clearValidate()
}

function openCreateDialog(): void {
  resetCreateForm()
  createDialogVisible.value = true
}

function clearServerError(field: 'code' | 'name' | 'remark'): void {
  if (!serverErrors.value[field]) return
  const next = { ...serverErrors.value }
  delete next[field]
  serverErrors.value = next
}

async function handleCreate(): Promise<void> {
  if (creating.value) return
  creating.value = true
  createError.value = ''
  serverErrors.value = {}

  try {
    const valid = await createFormRef.value?.validate().catch(() => false)
    if (!valid) return

    await createTenant({
      code: createForm.code,
      name: createForm.name.trim(),
      remark: createForm.remark.trim()
    })
    createDialogVisible.value = false
    ElMessage.success('租户创建成功')
    if (currentQuery.value.page === 1) {
      await loadTenants()
    } else {
      await updateQuery(1)
    }
  } catch (error) {
    if (error instanceof ApiRequestError) {
      serverErrors.value = error.fieldErrors
      createError.value = error.message
    } else {
      createError.value = getErrorMessage(error)
    }
  } finally {
    creating.value = false
  }
}

async function handleStatusChange(tenant: TenantListItem): Promise<void> {
  if (pendingStatusId.value) return
  const target: TenantStatus = tenant.status === 'enabled' ? 'disabled' : 'enabled'
  const action = target === 'enabled' ? '启用' : '停用'

  try {
    await ElMessageBox.confirm(`确定${action}租户“${tenant.name}”吗？`, `${action}租户`, {
      confirmButtonText: `确定${action}`,
      cancelButtonText: '取消',
      type: 'warning'
    })
  } catch {
    return
  }

  pendingStatusId.value = tenant.id
  operationError.value = ''
  try {
    await setTenantStatus(tenant.id, target)
    ElMessage.success(`租户已${action}`)
    await loadTenants()
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.code === 4010)) {
      operationError.value = getErrorMessage(error)
    }
  } finally {
    pendingStatusId.value = null
  }
}
</script>

<template>
  <section class="tenant-list-page" aria-labelledby="tenant-list-title">
    <div class="page-heading">
      <div>
        <h1 id="tenant-list-title">租户管理</h1>
        <p>查看并维护平台租户主数据</p>
      </div>
      <el-button data-testid="open-create" type="primary" @click="openCreateDialog">
        新建租户
      </el-button>
    </div>

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        data-testid="keyword-input"
        clearable
        placeholder="搜索租户编码或名称"
        aria-label="租户关键字"
        @keyup.enter="handleSearch"
      />
      <el-select v-model="status" data-testid="status-filter" aria-label="租户状态">
        <el-option label="全部状态" value="all" />
        <el-option label="已启用" value="enabled" />
        <el-option label="已停用" value="disabled" />
      </el-select>
      <el-button data-testid="search-button" type="primary" @click="handleSearch">查询</el-button>
      <el-button data-testid="reset-button" @click="handleReset">重置</el-button>
    </div>

    <el-alert
      v-if="listError"
      class="list-alert"
      type="error"
      :title="listError"
      :closable="false"
      show-icon
    >
      <el-button data-testid="retry-list" @click="loadTenants()">重试</el-button>
    </el-alert>
    <el-alert
      v-if="operationError"
      class="list-alert"
      type="error"
      :title="operationError"
      :closable="false"
      show-icon
    />
    <div v-if="loading" class="list-loading" role="status">正在加载租户列表...</div>

    <div class="tenant-table-scroll">
      <table class="tenant-table" data-testid="tenant-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>租户编码</th>
            <th>租户名称</th>
            <th>状态</th>
            <th>创建时间</th>
            <th>更新时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody v-if="items.length">
          <tr v-for="tenant in items" :key="tenant.id">
            <td><RouterLink :to="detailLocation(tenant)">{{ tenant.id }}</RouterLink></td>
            <td>{{ tenant.code }}</td>
            <td>{{ tenant.name }}</td>
            <td>
              <el-tag :type="tenant.status === 'enabled' ? 'success' : 'info'">
                {{ tenant.status === 'enabled' ? '已启用' : '已停用' }}
              </el-tag>
            </td>
            <td>{{ formatTime(tenant.createdAt) }}</td>
            <td>{{ formatTime(tenant.updatedAt) }}</td>
            <td class="tenant-actions">
              <RouterLink class="detail-link" :to="detailLocation(tenant)">详情</RouterLink>
              <el-button
                :data-testid="`status-${tenant.id}`"
                :type="tenant.status === 'enabled' ? 'danger' : 'primary'"
                link
                :loading="pendingStatusId === tenant.id"
                :disabled="pendingStatusId !== null"
                @click="handleStatusChange(tenant)"
              >
                {{ tenant.status === 'enabled' ? '停用' : '启用' }}
              </el-button>
            </td>
          </tr>
        </tbody>
        <tbody v-else>
          <tr>
            <td colspan="7" class="tenant-empty">
              <el-empty v-if="!loading && !listError" description="暂无租户" />
              <span v-else-if="listError">租户列表加载失败</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <el-pagination
      class="tenant-pagination"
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

    <el-dialog
      v-model="createDialogVisible"
      title="新建租户"
      width="520px"
      :close-on-click-modal="!creating"
      :close-on-press-escape="!creating"
      :show-close="!creating"
      @closed="resetCreateForm"
    >
      <el-alert
        v-if="createError"
        class="create-error"
        type="error"
        :title="createError"
        :closable="false"
        show-icon
      />
      <el-form ref="createFormRef" :model="createForm" :rules="createRules" label-position="top">
        <el-form-item label="租户编码" prop="code" :error="serverErrors.code?.[0]">
          <el-input
            v-model="createForm.code"
            data-testid="create-code"
            placeholder="例如 acme-01"
            :disabled="creating"
            @input="clearServerError('code')"
          />
        </el-form-item>
        <el-form-item label="租户名称" prop="name" :error="serverErrors.name?.[0]">
          <el-input
            v-model="createForm.name"
            data-testid="create-name"
            placeholder="请输入租户名称"
            :disabled="creating"
            @input="clearServerError('name')"
          />
        </el-form-item>
        <el-form-item label="备注（可选）" prop="remark" :error="serverErrors.remark?.[0]">
          <el-input
            v-model="createForm.remark"
            data-testid="create-remark"
            type="textarea"
            :rows="3"
            placeholder="请输入备注"
            :disabled="creating"
            @input="clearServerError('remark')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button data-testid="cancel-create" :disabled="creating" @click="createDialogVisible = false">
          取消
        </el-button>
        <el-button
          data-testid="confirm-create"
          type="primary"
          :loading="creating"
          :disabled="creating"
          @click="handleCreate"
        >
          确认创建
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.tenant-list-page {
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

.list-alert,
.create-error {
  margin-bottom: var(--spacing-md);
}

.list-loading {
  padding: var(--spacing-sm);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  text-align: center;
}

.tenant-table-scroll {
  overflow-x: auto;
}

.tenant-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text-regular);
  font-size: var(--font-size-base);
}

.tenant-table th,
.tenant-table td {
  padding: var(--spacing-sm) var(--spacing-md);
  border-bottom: 1px solid var(--border-color-light);
  text-align: left;
  white-space: nowrap;
}

.tenant-table th {
  background: var(--bg-gray);
  color: var(--text-primary);
  font-weight: 600;
}

.tenant-table tbody tr:hover {
  background: var(--border-color-light);
}

.tenant-empty {
  height: 180px;
  text-align: center !important;
}

.tenant-actions {
  display: flex;
  align-items: center;
}

.detail-link {
  margin-right: var(--spacing-sm);
}

.tenant-pagination {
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
