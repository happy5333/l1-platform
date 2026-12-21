<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { ElAlert, ElButton } from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/button/style/css'
import { useAuthStore } from '../stores/auth'
import { t } from '../i18n'

type TabKey = 'tenant-list' | 'group-list' | 'app-list'

interface AdminTab {
  key: TabKey
  path: string
  labelKey: 'tenant.nav' | 'group.nav' | 'app.nav'
}

const tenantTab: AdminTab = { key: 'tenant-list', path: '/tenants', labelKey: 'tenant.nav' }
const groupTab: AdminTab = { key: 'group-list', path: '/groups', labelKey: 'group.nav' }
const appTab: AdminTab = { key: 'app-list', path: '/apps', labelKey: 'app.nav' }

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const logoutError = ref('')
const tabs = ref<AdminTab[]>([])
const activeTab = computed<AdminTab | null>(() => {
  if (route.name === 'tenant-list' || route.name === 'tenant-detail') return tenantTab
  if (route.name === 'group-list' || route.name === 'group-detail') return groupTab
  if (route.name === 'app-list' || route.name === 'app-detail') return appTab
  return null
})

watch(
  activeTab,
  (tab) => {
    if (tab && !tabs.value.some((item) => item.key === tab.key)) tabs.value.push(tab)
  },
  { immediate: true }
)

async function handleTabClick(tab: AdminTab): Promise<void> {
  if (route.name === tab.key) return
  await router.push(tab.path)
}

async function handleTabClose(tab: AdminTab): Promise<void> {
  if (tabs.value.length <= 1) return
  const index = tabs.value.findIndex((item) => item.key === tab.key)
  if (index < 0) return
  const wasActive = activeTab.value?.key === tab.key
  tabs.value.splice(index, 1)
  if (!wasActive) return

  const lastTab = tabs.value[tabs.value.length - 1]
  if (lastTab) await router.push(lastTab.path)
}

async function handleLogout(): Promise<void> {
  if (auth.loggingOut) return
  logoutError.value = ''
  try {
    await auth.logout()
    tabs.value = []
    await router.replace({ name: 'login' })
  } catch {
    logoutError.value = '退出请求失败，尚未确认服务端退出，请检查网络后重试。'
  }
}
</script>

<template>
  <div class="admin-layout">
    <aside class="admin-sidebar">
      <div class="admin-brand">
        <strong>L1 租户平台</strong>
      </div>
      <nav class="admin-nav" aria-label="主导航">
        <RouterLink
          data-testid="tenant-nav"
          :class="{ 'is-active': activeTab?.key === 'tenant-list' }"
          to="/tenants"
        >
          {{ t('tenant.nav') }}
        </RouterLink>
        <RouterLink
          data-testid="group-nav"
          :class="{ 'is-active': activeTab?.key === 'group-list' }"
          to="/groups"
        >
          {{ t('group.nav') }}
        </RouterLink>
        <RouterLink
          data-testid="app-nav"
          :class="{ 'is-active': activeTab?.key === 'app-list' }"
          to="/apps"
        >
          {{ t('app.nav') }}
        </RouterLink>
      </nav>
    </aside>

    <div class="admin-workspace">
      <header class="admin-topbar">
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

      <div class="admin-tabs" role="tablist" aria-label="页面标签">
        <div
          v-for="tab in tabs"
          :key="tab.key"
          class="admin-tab"
          :class="{ 'is-active': activeTab?.key === tab.key }"
          data-testid="admin-tab"
          :data-tab-key="tab.key"
        >
          <button
            type="button"
            class="admin-tab-button"
            role="tab"
            :aria-selected="activeTab?.key === tab.key"
            @click="handleTabClick(tab)"
          >
            {{ t(tab.labelKey) }}
          </button>
          <button
            v-if="tabs.length > 1"
            type="button"
            class="admin-tab-close"
            data-testid="tab-close"
            :aria-label="t('layout.tab.close', { title: t(tab.labelKey) })"
            @click.stop="handleTabClose(tab)"
          >
            ×
          </button>
        </div>
      </div>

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
  </div>
</template>

<style scoped>
.admin-layout {
  min-height: 100vh;
  display: flex;
  background: var(--bg-gray);
}

.admin-sidebar {
  width: 200px;
  flex: 0 0 200px;
  background: var(--surface-color);
  border-right: 1px solid var(--border-color);
  box-shadow: var(--shadow-base);
}

.admin-brand {
  min-height: var(--topbar-height);
  padding: 0 var(--spacing-lg);
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--border-color);
}

.admin-brand strong {
  color: var(--primary-color);
  font-size: var(--font-size-lg);
}

.admin-nav {
  padding: var(--spacing-md) var(--spacing-sm);
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}

.admin-nav a {
  padding: var(--spacing-sm) var(--spacing-md);
  color: var(--text-regular);
  font-size: var(--font-size-base);
  border-radius: 4px;
}

.admin-nav a:hover,
.admin-nav a.is-active {
  color: var(--primary-color);
  background: var(--bg-gray);
}

.admin-nav a:focus-visible,
.admin-tab-button:focus-visible,
.admin-tab-close:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: -2px;
}

.admin-workspace {
  min-width: 0;
  flex: 1;
}

.admin-topbar {
  min-height: var(--topbar-height);
  padding: 0 var(--spacing-lg);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  background: var(--surface-color);
  border-bottom: 1px solid var(--border-color);
}

.admin-session {
  display: flex;
  align-items: center;
  gap: var(--spacing-lg);
  color: var(--text-regular);
  font-size: var(--font-size-sm);
}

.admin-tabs {
  min-height: 48px;
  padding: 0 var(--spacing-lg);
  display: flex;
  align-items: stretch;
  gap: var(--spacing-sm);
  overflow-x: auto;
  background: var(--surface-color);
  border-bottom: 1px solid var(--border-color);
}

.admin-tab {
  display: flex;
  align-items: center;
  color: var(--text-regular);
  border-bottom: 2px solid transparent;
}

.admin-tab.is-active {
  color: var(--primary-color);
  background: var(--bg-gray);
  border-bottom-color: var(--primary-color);
}

.admin-tab-button,
.admin-tab-close {
  padding: var(--spacing-sm);
  color: inherit;
  font: inherit;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.admin-tab-button {
  padding-left: var(--spacing-md);
  white-space: nowrap;
}

.admin-tab-close {
  padding-right: var(--spacing-md);
  font-size: var(--font-size-lg);
  line-height: 1;
}

.admin-tab-close:hover {
  color: var(--primary-color);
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
</style>
