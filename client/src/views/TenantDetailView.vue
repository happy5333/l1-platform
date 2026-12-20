<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import {
  ElAlert,
  ElButton,
  ElDescriptions,
  ElDescriptionsItem,
  ElMessage,
  ElMessageBox,
  ElResult,
  ElTag
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/descriptions/style/css'
import 'element-plus/es/components/descriptions-item/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/result/style/css'
import 'element-plus/es/components/tag/style/css'
import { fetchTenant, setTenantStatus } from '../api/tenants'
import { ApiRequestError, getErrorMessage } from '../api/http'
import type { Tenant } from '../types/tenant'

const route = useRoute()
const tenant = ref<Tenant | null>(null)
const loading = ref(false)
const loadError = ref('')
const notFound = ref(false)
const statusError = ref('')
const statusPending = ref(false)
let requestSerial = 0

const tenantId = computed(() => (Array.isArray(route.params.id) ? route.params.id[0] : route.params.id))
const backQuery = computed(() => ({ ...route.query }))

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

async function loadTenant(id: string): Promise<void> {
  const serial = ++requestSerial
  loading.value = true
  loadError.value = ''
  statusError.value = ''
  notFound.value = false

  try {
    const result = await fetchTenant(id)
    if (serial === requestSerial) tenant.value = result
  } catch (error) {
    if (serial !== requestSerial) return
    if (error instanceof ApiRequestError && error.code === 4041) {
      tenant.value = null
      notFound.value = true
    } else if (!(error instanceof ApiRequestError && error.code === 4010)) {
      tenant.value = null
      loadError.value = getErrorMessage(error)
    }
  } finally {
    if (serial === requestSerial) loading.value = false
  }
}

watch(
  tenantId,
  (id) => {
    if (id) void loadTenant(id)
  },
  { immediate: true }
)

async function handleStatusChange(): Promise<void> {
  if (!tenant.value || statusPending.value) return
  const target = tenant.value.status === 'enabled' ? 'disabled' : 'enabled'
  const action = target === 'enabled' ? '启用' : '停用'

  try {
    await ElMessageBox.confirm(`确定${action}租户“${tenant.value.name}”吗？`, `${action}租户`, {
      confirmButtonText: `确定${action}`,
      cancelButtonText: '取消',
      type: 'warning'
    })
  } catch {
    return
  }

  statusPending.value = true
  statusError.value = ''
  try {
    tenant.value = await setTenantStatus(tenant.value.id, target)
    ElMessage.success(`租户已${action}`)
  } catch (error) {
    if (!(error instanceof ApiRequestError && error.code === 4010)) {
      statusError.value = getErrorMessage(error)
    }
  } finally {
    statusPending.value = false
  }
}
</script>

<template>
  <section class="tenant-detail" aria-labelledby="tenant-detail-title">
    <div class="detail-toolbar">
      <RouterLink data-testid="back-to-list" :to="{ name: 'tenant-list', query: backQuery }">
        返回租户列表
      </RouterLink>
    </div>

    <div v-if="loading" class="detail-loading" role="status">正在加载租户详情...</div>

    <el-result v-else-if="notFound" icon="warning" title="租户不存在" sub-title="该租户可能不存在，请返回列表重新选择。" />

    <el-alert
      v-else-if="loadError"
      type="error"
      :title="loadError"
      :closable="false"
      show-icon
    >
      <el-button data-testid="retry-detail" @click="loadTenant(tenantId)">重试</el-button>
    </el-alert>

    <template v-else-if="tenant">
      <div class="detail-heading">
        <div>
          <h1 id="tenant-detail-title">{{ tenant.name }}</h1>
          <p>{{ tenant.code }}</p>
        </div>
        <el-button
          data-testid="detail-status-button"
          :type="tenant.status === 'enabled' ? 'danger' : 'primary'"
          :loading="statusPending"
          :disabled="statusPending"
          @click="handleStatusChange"
        >
          {{ tenant.status === 'enabled' ? '停用租户' : '启用租户' }}
        </el-button>
      </div>
      <el-alert
        v-if="statusError"
        class="status-error"
        type="error"
        :title="statusError"
        :closable="false"
        show-icon
      />
      <el-descriptions :column="1" border data-testid="tenant-descriptions">
        <el-descriptions-item label="内部标识">{{ tenant.id }}</el-descriptions-item>
        <el-descriptions-item label="租户编码">{{ tenant.code }}</el-descriptions-item>
        <el-descriptions-item label="租户名称">{{ tenant.name }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="tenant.status === 'enabled' ? 'success' : 'info'">
            {{ tenant.status === 'enabled' ? '已启用' : '已停用' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="备注">{{ tenant.remark || '—' }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ formatTime(tenant.createdAt) }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{ formatTime(tenant.updatedAt) }}</el-descriptions-item>
      </el-descriptions>
    </template>
  </section>
</template>

<style scoped>
.tenant-detail {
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
  align-items: center;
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
}

.detail-loading {
  padding: var(--spacing-lg);
  color: var(--text-secondary);
  text-align: center;
}

.status-error {
  margin-bottom: var(--spacing-md);
}
</style>
