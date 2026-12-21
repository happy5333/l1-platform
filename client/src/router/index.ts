import { createRouter, createWebHistory } from 'vue-router'
import type { Router } from 'vue-router'
import { setUnauthorizedHandler } from '../api/http'
import { useAuthStore } from '../stores/auth'

export function createAppRouter(): Router {
  const appRouter = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes: [
      {
        path: '/login',
        name: 'login',
        component: () => import('../views/LoginView.vue')
      },
      {
        path: '/session-error',
        name: 'session-error',
        component: () => import('../views/SessionErrorView.vue')
      },
      {
        path: '/',
        component: () => import('../layouts/AdminLayout.vue'),
        meta: { requiresAuth: true },
        children: [
          {
            path: '',
            redirect: '/tenants'
          },
          {
            path: 'tenants',
            name: 'tenant-list',
            component: () => import('../views/TenantListView.vue')
          },
          {
            path: 'groups',
            name: 'group-list',
            component: () => import('../views/GroupListView.vue')
          },
          {
            path: 'groups/:id',
            name: 'group-detail',
            component: () => import('../views/GroupDetailView.vue')
          },
          {
            path: 'tenants/:id',
            name: 'tenant-detail',
            component: () => import('../views/TenantDetailView.vue')
          },
          {
            path: 'apps',
            name: 'app-list',
            component: () => import('../views/AppListView.vue')
          },
          {
            path: 'apps/:id',
            name: 'app-detail',
            component: () => import('../views/AppDetailView.vue')
          }
        ]
      },
      {
        path: '/:pathMatch(.*)*',
        redirect: '/tenants'
      }
    ]
  })

  appRouter.beforeEach(async (to) => {
    if (!to.matched.some((record) => record.meta.requiresAuth)) return true

    const auth = useAuthStore()
    if (auth.isAuthenticated) return true

    try {
      if (await auth.restoreSession()) return true
    } catch {
      return {
        name: 'session-error',
        query: { redirect: to.fullPath }
      }
    }

    return {
      name: 'login',
      query: { redirect: to.fullPath }
    }
  })

  setUnauthorizedHandler(async () => {
    const auth = useAuthStore()
    auth.clearSession()
    const current = appRouter.currentRoute.value
    if (current.name === 'login') return
    await appRouter.replace({
      name: 'login',
      query: { redirect: current.fullPath }
    })
  })

  return appRouter
}

export const router = createAppRouter()
