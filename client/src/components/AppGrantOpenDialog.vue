<script setup lang="ts">
import { computed } from 'vue'
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElOption,
  ElPagination,
  ElSelect
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/select/style/css'
import { t } from '../i18n'
import type { GrantTargetOption } from '../types/appGrant'

interface Props {
  visible: boolean
  mode: 'tenant' | 'app'
  targetLabel: string
  options: GrantTargetOption[]
  optionLoading: boolean
  optionError: string
  optionPage: number
  optionPageSize: number
  optionTotal: number
  submitting: boolean
  errorMessage: string
  fieldError: string
  retryable: boolean
  selected: string
}

const props = withDefaults(defineProps<Props>(), {
  visible: false,
  mode: 'tenant',
  targetLabel: '',
  options: () => [],
  optionLoading: false,
  optionError: '',
  optionPage: 1,
  optionPageSize: 20,
  optionTotal: 0,
  submitting: false,
  errorMessage: '',
  fieldError: '',
  retryable: false,
  selected: ''
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'update:selected': [value: string]
  search: [keyword: string]
  'page-change': [page: number]
  'retry-options': []
  confirm: [id: string]
  retry: []
}>()

const selectedId = computed({
  get: () => props.selected,
  set: (value: string) => emit('update:selected', value)
})

const dialogVisible = computed({
  get: () => props.visible,
  set: (value: boolean) => {
    if (!value && props.submitting) return
    emit('update:visible', value)
  }
})

const selectionLabel = computed(() =>
  t(props.mode === 'tenant' ? 'grant.form.appLabel' : 'grant.form.tenantLabel')
)
const emptyOptionText = computed(() =>
  t(props.mode === 'tenant' ? 'grant.form.optionEmpty' : 'grant.form.optionEmptyTenant')
)

function handleConfirm(): void {
  if (props.submitting || !selectedId.value) return
  emit('confirm', selectedId.value)
}
</script>

<template>
  <el-dialog
    v-model="dialogVisible"
    :title="t('grant.form.selectTitle')"
    width="520px"
    :close-on-click-modal="!submitting"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    data-testid="grant-open-dialog"
  >
    <el-alert
      v-if="errorMessage"
      class="dialog-alert"
      type="error"
      :title="errorMessage"
      :closable="false"
      show-icon
    >
      <el-button v-if="retryable" data-testid="retry-grant-open" @click="emit('retry')">
        {{ t('grant.list.retry') }}
      </el-button>
    </el-alert>

    <p class="dialog-target" data-testid="grant-open-target">{{ targetLabel }}</p>

    <label class="dialog-label" for="grant-open-select">{{ selectionLabel }}</label>
    <el-select
      id="grant-open-select"
      v-model="selectedId"
      data-testid="grant-open-select"
      filterable
      remote
      clearable
      :remote-method="(keyword: string) => emit('search', keyword)"
      :loading="optionLoading"
      :disabled="submitting"
      :placeholder="t('grant.form.selectPlaceholder')"
    >
      <el-option
        v-for="option in options"
        :key="option.id"
        :value="option.id"
        :label="`${option.code} · ${option.name}`"
      />
    </el-select>
    <p v-if="fieldError" class="dialog-error" role="alert">{{ fieldError }}</p>
    <p v-if="!optionLoading && !optionError && !options.length" class="dialog-empty">
      {{ emptyOptionText }}
    </p>
    <el-alert
      v-if="optionError"
      class="dialog-alert"
      type="error"
      :title="optionError"
      :closable="false"
      show-icon
    >
      <el-button data-testid="retry-grant-options" @click="emit('retry-options')">
        {{ t('grant.list.retry') }}
      </el-button>
    </el-alert>
    <el-pagination
      class="dialog-pagination"
      small
      background
      layout="prev, pager, next"
      :current-page="optionPage"
      :page-size="optionPageSize"
      :total="optionTotal"
      :disabled="optionLoading || submitting"
      :aria-label="t('grant.form.pageAria')"
      @current-change="(page: number) => emit('page-change', page)"
    />

    <template #footer>
      <el-button :disabled="submitting" @click="dialogVisible = false">
        {{ t('grant.form.cancel') }}
      </el-button>
      <el-button
        data-testid="confirm-grant-open"
        type="primary"
        :loading="submitting"
        :disabled="submitting || !selectedId"
        @click="handleConfirm"
      >
        {{ t('grant.form.submit') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-alert {
  margin-bottom: var(--spacing-md);
}

.dialog-target {
  margin: 0 0 var(--spacing-md);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.dialog-label {
  display: block;
  margin-bottom: var(--spacing-sm);
  color: var(--text-primary);
  font-weight: 600;
}

.dialog-error {
  margin: var(--spacing-sm) 0 0;
  color: var(--danger-color);
  font-size: var(--font-size-sm);
}

.dialog-empty {
  margin: var(--spacing-sm) 0 0;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.dialog-pagination {
  margin-top: var(--spacing-md);
  justify-content: flex-start;
}
</style>
