import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: 5181,
    proxy: {
      '/api': 'http://localhost:3101'
    }
  },
  build: {
    sourcemap: false
  },
  test: {
    environment: 'jsdom',
    pool: 'vmThreads',
    include: ['tests/**/*.spec.ts'],
    setupFiles: ['tests/setup.ts'],
    server: {
      deps: {
        inline: ['element-plus']
      }
    }
  }
})
