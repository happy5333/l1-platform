<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElAlert, ElButton, ElDialog, ElForm, ElFormItem, ElInput } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/form/style/css'
import 'element-plus/es/components/form-item/style/css'
import 'element-plus/es/components/input/style/css'
import { t } from '../i18n'
import type {
  CreateGroupInput,
  Group,
  GroupFormField,
  UpdateGroupInput
} from '../types/group'

interface Props {
  visible: boolean
  mode: 'create' | 'edit'
  group: Group | null
  submitting: boolean
  errorMessage: string
  fieldErrors: Partial<Record<GroupFormField, string>>
}

const props = withDefaults(defineProps<Props>(), {
  visible: false,
  mode: 'create',
  group: null,
  submitting: false,
  errorMessage: '',
  fieldErrors: () => ({})
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
  submit: [payload: CreateGroupInput | UpdateGroupInput]
  'field-input': [field: GroupFormField]
  closed: []
}>()

const formRef = ref<FormInstance>()
const form = reactive({ code: '', name: '', remark: '' })
const CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const dialogVisible = computed({
  get: () => props.visible,
  set: (value: boolean) => emit('update:visible', value)
})
const title = computed(() => t(props.mode === 'create' ? 'group.form.createTitle' : 'group.form.editTitle'))
const confirmText = computed(() =>
  t(props.mode === 'create' ? 'group.form.confirmCreate' : 'group.form.confirmEdit')
)
const rules = computed<FormRules>(() => ({
  code: [
    {
      validator: (_rule, value: string, callback) => {
        if (!value) callback(new Error(t('group.validation.codeRequired')))
        else if (value.length >= 2 && value.length <= 32 && CODE_PATTERN.test(value)) callback()
        else callback(new Error(t('group.validation.codePattern')))
      },
      trigger: ['blur', 'change']
    }
  ],
  name: [
    {
      validator: (_rule, value: string, callback) => {
        if (!value.trim()) callback(new Error(t('group.validation.nameRequired')))
        else if (value.trim().length > 100) callback(new Error(t('group.validation.nameLength')))
        else callback()
      },
      trigger: ['blur', 'change']
    }
  ],
  remark: [
    {
      validator: (_rule, value: string, callback) => {
        if (value.trim().length > 500) callback(new Error(t('group.validation.remarkLength')))
        else callback()
      },
      trigger: ['blur', 'change']
    }
  ]
}))

watch(
  () => [props.visible, props.mode, props.group] as const,
  ([visible]) => {
    if (!visible) return
    form.code = props.group?.code || ''
    form.name = props.group?.name || ''
    form.remark = props.group?.remark || ''
    formRef.value?.clearValidate()
  },
  { immediate: true }
)

async function handleSubmit(): Promise<void> {
  if (props.submitting) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  if (props.mode === 'create') {
    emit('submit', { code: form.code, name: form.name.trim(), remark: form.remark.trim() })
  } else {
    emit('submit', { name: form.name.trim(), remark: form.remark.trim() })
  }
}

function handleClosed(): void {
  formRef.value?.resetFields()
  emit('closed')
}
</script>

<template>
  <el-dialog
    v-model="dialogVisible"
    :title="title"
    width="520px"
    :close-on-click-modal="!submitting"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    @closed="handleClosed"
  >
    <el-alert
      v-if="errorMessage"
      class="form-alert"
      type="error"
      :title="errorMessage"
      :closable="false"
      show-icon
    />
    <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <el-form-item :label="t('group.form.code')" prop="code" :error="fieldErrors.code">
        <el-input
          v-model="form.code"
          data-testid="group-code"
          :placeholder="t('group.form.codePlaceholder')"
          :disabled="mode === 'edit' || submitting"
          @input="emit('field-input', 'code')"
        />
      </el-form-item>
      <el-form-item :label="t('group.form.name')" prop="name" :error="fieldErrors.name">
        <el-input
          v-model="form.name"
          data-testid="group-name"
          :placeholder="t('group.form.namePlaceholder')"
          :disabled="submitting"
          @input="emit('field-input', 'name')"
        />
      </el-form-item>
      <el-form-item :label="t('group.form.remark')" prop="remark" :error="fieldErrors.remark">
        <el-input
          v-model="form.remark"
          data-testid="group-remark"
          type="textarea"
          :rows="3"
          :placeholder="t('group.form.remarkPlaceholder')"
          :disabled="submitting"
          @input="emit('field-input', 'remark')"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="dialogVisible = false">
        {{ t('group.form.cancel') }}
      </el-button>
      <el-button
        data-testid="confirm-group"
        type="primary"
        :loading="submitting"
        :disabled="submitting"
        @click="handleSubmit"
      >
        {{ confirmText }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-alert {
  margin-bottom: var(--spacing-md);
}
</style>
