<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { ElAlert, ElButton } from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import { useAuthStore } from '../stores/auth'

const auth = useAuthStore()
const router = useRouter()
const logoutError = ref('')

async function handleLogout(): Promise<void> {
  if (auth.loggingOut) return
  logoutError.value = ''
  try {
    await auth.logout()
    await router.replace({ name: 'login' })
  } catch {
    logoutError.value = '退出请求失败，尚未确认服务端退出，请检查网络后重试。'
  }
}
</script>

<template>
  <div class="admin-layout">
    <header class="admin-topbar">
      <div class="admin-brand">
        <strong>L1 租户平台</strong>
        <nav aria-label="主导航">
          <RouterLink to="/tenants">租户管理</RouterLink>
        </nav>
      </div>
      <div class="admin-session">
        <span v-if="auth.admin" data-testid="admin-account">{{ auth.admin.account }}</span>
        <el-button
          data-testid="logout-button"
          :loading="auth.loggingOut"
          :disabled="auth.loggingOut"
          @click="handleLogout"
        >
          退出登录
        </el-button>
      </div>
    </header>
    <main class="admin-content">
      <el-alert
        v-if="logoutError"
        class="logout-error"
        type="error"
        :title="logoutError"
        :closable="false"
        show-icon
      />
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.admin-layout {
  min-height: 100vh;
  background: var(--bg-gray);
}

.admin-topbar {
  min-height: var(--topbar-height);
  padding: 0 var(--spacing-lg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  background: var(--surface-color);
  border-bottom: 1px solid var(--border-color);
  box-shadow: var(--shadow-base);
}

.admin-brand,
.admin-session {
  display: flex;
  align-items: center;
  gap: var(--spacing-lg);
}

.admin-brand strong {
  color: var(--primary-color);
  font-size: var(--font-size-lg);
}

.admin-brand a {
  font-size: var(--font-size-base);
}

.admin-session {
  color: var(--text-regular);
  font-size: var(--font-size-sm);
}

.admin-content {
  width: 100%;
  max-width: 1440px;
  margin: 0 auto;
  padding: var(--main-padding);
}

.logout-error {
  margin-bottom: var(--spacing-md);
}

@media (max-width: 640px) {
  .admin-topbar {
    align-items: flex-start;
    padding-top: var(--spacing-sm);
    padding-bottom: var(--spacing-sm);
  }

  .admin-brand,
  .admin-session {
    gap: var(--spacing-sm);
  }
}
</style>
