<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElButton, ElResult } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/result/style/css'
import { resolveSafeRedirect } from '../utils/redirect'

const route = useRoute()
const router = useRouter()
const retrying = ref(false)

async function retrySession(): Promise<void> {
  if (retrying.value) return
  retrying.value = true
  try {
    await router.replace(resolveSafeRedirect(router, route.query.redirect))
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <main class="session-error-page">
    <el-result
      icon="warning"
      title="暂时无法验证登录状态"
      sub-title="网络或服务异常，当前不会清除或改写登录状态，请稍后重试。"
    >
      <template #extra>
        <el-button
          data-testid="retry-session"
          type="primary"
          :loading="retrying"
          :disabled="retrying"
          @click="retrySession"
        >
          重新验证会话
        </el-button>
      </template>
    </el-result>
  </main>
</template>

<style scoped>
.session-error-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: var(--spacing-lg);
  background: var(--bg-gray);
}
</style>
