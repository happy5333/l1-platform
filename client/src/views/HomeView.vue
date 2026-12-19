<script setup lang="ts">
import { ElCard } from 'element-plus'

defineProps<{
  appName: string
}>()
</script>

<template>
  <el-card class="welcome-card">
    <template #header>
      <span>{{ appName }}</span>
    </template>
    <p>前端基础工程已初始化。</p>
  </el-card>
</template>

<style scoped>
.welcome-card {
  width: min(560px, 100%);
}
</style>
