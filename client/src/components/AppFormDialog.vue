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
import type { AppFormField, CreateAppInput } from '../types/app'

interface Props {
  visible: boolean
  submitting: boolean
  errorMessage: string
  fieldErrors: Partial<Record<AppFormField, string>>
}

const props = withDefaults(defineProps<Props>(), {
  visible: false,
  submitting: false,
  errorMessage: '',
  fieldErrors: () => ({})
})

const emit = defineEmits<{
  'update:visible': [value: boolean]
  submit: [payload: CreateAppInput]
  'field-input': [field: AppFormField]
  closed: []
}>()

const formRef = ref<FormInstance>()
const form = reactive({ code: '', name: '', remark: '' })
const CODE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const dialogVisible = computed({
  get: () => props.visible,
  set: (value: boolean) => emit('update:visible', value)
})

const rules = computed<FormRules>(() => ({
  code: [
    {
      validator: (_rule, value: string, callback) => {
        if (!value) callback(new Error(t('app.validation.codeRequired')))
        else if (value.length >= 2 && value.length <= 32 && CODE_PATTERN.test(value)) callback()
        else callback(new Error(t('app.validation.codePattern')))
      },
      trigger: ['blur', 'change']
    }
  ],
  name: [
    {
      validator: (_rule, value: string, callback) => {
        if (!value.trim()) callback(new Error(t('app.validation.nameRequired')))
        else if (value.trim().length > 100) callback(new Error(t('app.validation.nameLength')))
        else callback()
      },
      trigger: ['blur', 'change']
    }
  ],
  remark: [
    {
      validator: (_rule, value: string, callback) => {
        if (value.trim().length > 500) callback(new Error(t('app.validation.remarkLength')))
        else callback()
      },
      trigger: ['blur', 'change']
    }
  ]
}))

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return
    form.code = ''
    form.name = ''
    form.remark = ''
    formRef.value?.clearValidate()
  },
  { immediate: true }
)

async function handleSubmit(): Promise<void> {
  if (props.submitting) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  emit('submit', { code: form.code, name: form.name.trim(), remark: form.remark.trim() })
}

function handleClosed(): void {
  formRef.value?.resetFields()
  emit('closed')
}
</script>

<template>
  <el-dialog
    v-model="dialogVisible"
    :title="t('app.form.title')"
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
      <el-form-item :label="t('app.form.code')" prop="code" :error="fieldErrors.code">
        <el-input
          v-model="form.code"
          data-testid="app-code"
          :placeholder="t('app.form.codePlaceholder')"
          :disabled="submitting"
          @input="emit('field-input', 'code')"
        />
      </el-form-item>
      <el-form-item :label="t('app.form.name')" prop="name" :error="fieldErrors.name">
        <el-input
          v-model="form.name"
          data-testid="app-name"
          :placeholder="t('app.form.namePlaceholder')"
          :disabled="submitting"
          @input="emit('field-input', 'name')"
        />
      </el-form-item>
      <el-form-item :label="t('app.form.remark')" prop="remark" :error="fieldErrors.remark">
        <el-input
          v-model="form.remark"
          data-testid="app-remark"
          type="textarea"
          :rows="3"
          :placeholder="t('app.form.remarkPlaceholder')"
          :disabled="submitting"
          @input="emit('field-input', 'remark')"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="submitting" @click="dialogVisible = false">
        {{ t('app.form.cancel') }}
      </el-button>
      <el-button
        data-testid="confirm-app"
        type="primary"
        :loading="submitting"
        :disabled="submitting"
        @click="handleSubmit"
      >
        {{ t('app.form.submit') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.form-alert {
  margin-bottom: var(--spacing-md);
}
</style>
