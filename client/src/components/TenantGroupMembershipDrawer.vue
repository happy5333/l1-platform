<script setup lang="ts">
import { computed } from 'vue'
import {
  ElAlert,
  ElButton,
  ElDrawer,
  ElOption,
  ElPagination,
  ElSelect,
  ElTag
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/drawer/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import 'element-plus/es/components/tag/style/css'
import { t } from '../i18n'
import type { Tenant, TenantGroup, TenantListItem } from '../types/tenant'

interface Props {
  visible: boolean
  tenant: Tenant | TenantListItem | null
  selectedGroupIds: string[]
  selectedGroups: TenantGroup[]
  options: TenantGroup[]
  optionLoading: boolean
  optionError: string
  optionPage: number
  optionPageSize: number
  optionTotal: number
  initialLoading: boolean
  submitting: boolean
  errorMessage: string
  fieldError: string
  selectionError: string
  retryable: boolean
}

const props = withDefaults(defineProps<Props>(), {
  visible: false,
  tenant: null,
  selectedGroupIds: () => [],
  selectedGroups: () => [],
  options: () => [],
  optionLoading: false,
  optionError: '',
  optionPage: 1,
  optionPageSize: 20,
  optionTotal: 0,
  initialLoading: false,
  submitting: false,
  errorMessage: '',
  fieldError: '',
  selectionError: '',
  retryable: false
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'update:groupIds': [value: string[]]
  search: [keyword: string]
  'page-change': [page: number]
  'retry-options': []
  'remove-group': [id: string]
  submit: []
  retry: []
}>()

const drawerVisible = computed({
  get: () => props.visible,
  set: (value: boolean) => {
    if (!value && props.submitting) return
    emit('update:visible', value)
  }
})

const selectableOptions = computed(() => {
  const result = new Map<string, TenantGroup>()
  for (const group of props.options) result.set(group.id, group)
  for (const group of props.selectedGroups) {
    if (!result.has(group.id)) result.set(group.id, group)
  }
  return [...result.values()]
})

const title = computed(() =>
  props.tenant ? `${t('group.membership.title')} - ${props.tenant.name}` : t('group.membership.title')
)

function handleSelection(value: string[]): void {
  emit('update:groupIds', value)
}
</script>

<template>
  <el-drawer
    v-model="drawerVisible"
    :title="title"
    size="480px"
    :close-on-click-modal="!submitting"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    data-testid="membership-drawer"
  >
    <div class="membership-content">
      <el-alert
        v-if="errorMessage"
        class="membership-alert"
        type="error"
        :title="errorMessage"
        :closable="false"
        show-icon
      >
        <el-button v-if="retryable" data-testid="retry-membership" @click="emit('retry')">
          {{ t('group.membership.retry') }}
        </el-button>
      </el-alert>

      <div v-if="initialLoading" class="membership-loading" role="status">
        {{ t('group.membership.loading') }}
      </div>

      <section class="current-groups" aria-labelledby="current-groups-title">
        <h2 id="current-groups-title">{{ t('group.membership.current') }}</h2>
        <p v-if="!selectedGroups.length && !initialLoading" class="unassigned">
          {{ t('group.membership.unassigned') }}
        </p>
        <ul v-else class="selected-group-list">
          <li v-for="group in selectedGroups" :key="group.id">
            <span>{{ group.code }} · {{ group.name }}</span>
            <el-tag :type="group.status === 'enabled' ? 'success' : 'info'">
              {{ t(group.status === 'enabled' ? 'group.status.enabled' : 'group.status.disabled') }}
            </el-tag>
            <el-button
              :data-testid="`remove-membership-${group.id}`"
              link
              type="danger"
              :disabled="submitting"
              :aria-label="`${t('group.membership.remove')} ${group.name}`"
              @click="emit('remove-group', group.id)"
            >
              {{ t('group.membership.remove') }}
            </el-button>
          </li>
        </ul>
      </section>

      <section class="group-selector" aria-labelledby="group-selector-title">
        <label id="group-selector-title" for="membership-group-select">
          {{ t('group.membership.selectLabel') }}
        </label>
        <el-select
          id="membership-group-select"
          :model-value="selectedGroupIds"
          data-testid="membership-group-select"
          multiple
          filterable
          remote
          clearable
          :remote-method="(keyword: string) => emit('search', keyword)"
          :loading="optionLoading"
          :disabled="submitting || initialLoading || !tenant"
          :placeholder="t('group.membership.selectPlaceholder')"
          @update:model-value="handleSelection"
        >
          <el-option
            v-for="group in selectableOptions"
            :key="group.id"
            :value="group.id"
            :label="`${group.code} · ${group.name}`"
            :disabled="group.status === 'disabled' && !selectedGroupIds.includes(group.id)"
          >
            <span>{{ group.code }} · {{ group.name }}</span>
            <span v-if="group.status === 'disabled'" class="disabled-option">
              （{{ t('group.membership.optionDisabled') }}）
            </span>
          </el-option>
        </el-select>
        <p v-if="selectionError || fieldError" class="selection-error" role="alert">
          {{ selectionError || fieldError }}
        </p>
        <p v-else class="selection-hint">{{ t('group.membership.initialHint') }}</p>
        <p
          v-if="!optionLoading && !optionError && !selectableOptions.length"
          class="option-empty"
        >
          {{ t('group.membership.emptyOptions') }}
        </p>
        <el-alert
          v-if="optionError"
          class="membership-alert"
          type="error"
          :title="optionError"
          :closable="false"
          show-icon
        >
          <el-button data-testid="retry-membership-options" @click="emit('retry-options')">
            {{ t('group.membership.retry') }}
          </el-button>
        </el-alert>
        <el-pagination
          class="option-pagination"
          small
          background
          layout="prev, pager, next"
          :current-page="optionPage"
          :page-size="optionPageSize"
          :total="optionTotal"
          :disabled="optionLoading || submitting"
          :aria-label="t('group.membership.pageAria')"
          @current-change="(page: number) => emit('page-change', page)"
        />
      </section>
    </div>

    <template #footer>
      <el-button :disabled="submitting" @click="drawerVisible = false">
        {{ t('group.membership.cancel') }}
      </el-button>
      <el-button
        data-testid="confirm-membership"
        type="primary"
        :loading="submitting"
        :disabled="submitting || initialLoading || optionLoading || !tenant || Boolean(selectionError)"
        @click="emit('submit')"
      >
        {{ t('group.membership.confirm') }}
      </el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
.membership-content {
  display: grid;
  gap: var(--spacing-lg);
}

.membership-alert {
  margin-bottom: var(--spacing-md);
}

.membership-loading,
.unassigned,
.option-empty,
.selection-hint {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.current-groups h2 {
  margin: 0 0 var(--spacing-sm);
  font-size: var(--font-size-base);
}

.selected-group-list {
  display: grid;
  gap: var(--spacing-sm);
  margin: 0;
  padding: 0;
  list-style: none;
}

.selected-group-list li {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
}

.selected-group-list li > span:first-child {
  flex: 1;
}

.group-selector {
  display: grid;
  gap: var(--spacing-sm);
}

.group-selector label {
  color: var(--text-primary);
  font-weight: 600;
}

.selection-hint,
.selection-error,
.option-empty,
.unassigned {
  margin: 0;
}

.selection-error {
  color: var(--danger-color);
  font-size: var(--font-size-sm);
}

.disabled-option {
  color: var(--text-secondary);
}

.option-pagination {
  justify-content: flex-start;
}
</style>
