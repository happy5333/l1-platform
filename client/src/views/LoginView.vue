<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElAlert, ElButton, ElForm, ElFormItem, ElInput } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/form/style/css'
import 'element-plus/es/components/form-item/style/css'
import 'element-plus/es/components/input/style/css'
import { normalizeApiError } from '../api/http'
import { useAuthStore } from '../stores/auth'
import { resolveSafeRedirect } from '../utils/redirect'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const formRef = ref<FormInstance>()
const submitting = ref(false)
const errorMessage = ref('')
const serverErrors = ref<Record<string, string[]>>({})
const form = reactive({
  account: '',
  password: ''
})

const rules: FormRules = {
  account: [
    {
      validator: (_rule, value, callback) => {
        const account = typeof value === 'string' ? value.trim().toLowerCase() : ''
        if (!account) {
          callback(new Error('请输入管理员账号'))
        } else if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(account)) {
          callback(new Error('账号格式不正确'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ],
  password: [
    {
      validator: (_rule, value, callback) => {
        if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
          callback(new Error('密码长度须为 8～128 个字符'))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

function clearServerError(field: 'account' | 'password'): void {
  if (!serverErrors.value[field]) return
  const next = { ...serverErrors.value }
  delete next[field]
  serverErrors.value = next
}

async function handleSubmit(): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  errorMessage.value = ''
  serverErrors.value = {}

  try {
    const valid = await formRef.value?.validate().catch(() => false)
    if (!valid) return

    await auth.login(form.account.trim().toLowerCase(), form.password)
    await router.replace(resolveSafeRedirect(router, route.query.redirect))
  } catch (error) {
    const apiError = normalizeApiError(error)
    serverErrors.value = apiError.fieldErrors
    errorMessage.value = apiError.message
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="login-page">
    <section class="login-card" aria-labelledby="login-title">
      <div class="product-mark" aria-hidden="true">L1</div>
      <h1 id="login-title">L1 租户平台</h1>
      <p class="login-subtitle">平台管理控制台</p>
      <el-alert
        v-if="errorMessage"
        class="login-error"
        type="error"
        :title="errorMessage"
        :closable="false"
        show-icon
      />
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        @submit.prevent="handleSubmit"
      >
        <el-form-item
          label="管理员账号"
          prop="account"
          :error="serverErrors.account?.[0]"
        >
          <el-input
            v-model="form.account"
            data-testid="account-input"
            autocomplete="username"
            placeholder="请输入管理员账号"
            :disabled="submitting"
            @input="clearServerError('account')"
          />
        </el-form-item>
        <el-form-item
          label="管理员密码"
          prop="password"
          :error="serverErrors.password?.[0]"
        >
          <el-input
            v-model="form.password"
            data-testid="password-input"
            type="password"
            autocomplete="current-password"
            placeholder="请输入管理员密码"
            show-password
            :disabled="submitting"
            @input="clearServerError('password')"
          />
        </el-form-item>
        <el-button
          class="login-button"
          data-testid="login-button"
          type="primary"
          native-type="submit"
          :loading="submitting"
          :disabled="submitting"
        >
          登录
        </el-button>
      </el-form>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: var(--spacing-lg);
  background: var(--bg-gray);
}

.login-card {
  width: min(var(--login-card-width), 100%);
  padding: var(--spacing-lg);
  border: 1px solid var(--border-color);
  border-radius: var(--login-card-radius);
  background: var(--surface-color);
  box-shadow: var(--login-card-shadow);
  text-align: center;
}

.product-mark {
  width: 48px;
  height: 48px;
  margin: 0 auto var(--spacing-md);
  display: grid;
  place-items: center;
  border-radius: var(--border-radius-base);
  background: var(--primary-color);
  color: var(--surface-color);
  font-size: var(--font-size-xl);
  font-weight: 700;
}

h1 {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--font-size-xl);
}

.login-subtitle {
  margin: var(--spacing-sm) 0 var(--spacing-lg);
  color: var(--text-secondary);
  font-size: var(--font-size-base);
}

.login-error {
  margin-bottom: var(--spacing-md);
  text-align: left;
}

.el-form {
  text-align: left;
}

.login-button {
  width: 100%;
  margin-top: var(--spacing-sm);
}
</style>
