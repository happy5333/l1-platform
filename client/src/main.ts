import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import 'element-plus/es/components/card/style/css'
import './assets/styles/main.css'

createApp(App).use(createPinia()).use(router).mount('#app')
