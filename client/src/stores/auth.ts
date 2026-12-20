import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createSession, deleteCurrentSession, getCurrentSession } from '../api/auth'
import { ApiRequestError } from '../api/http'
import type { AuthSession, PlatformAdmin } from '../types/auth'

export const useAuthStore = defineStore('auth', () => {
  const admin = ref<PlatformAdmin | null>(null)
  const absoluteExpiresAt = ref<string | null>(null)
  const hasRestored = ref(false)
  const loggingOut = ref(false)
  let restorePromise: Promise<PlatformAdmin | null> | null = null
  let logoutPromise: Promise<void> | null = null

  const isAuthenticated = computed(() => admin.value !== null)

  function applySession(session: AuthSession): void {
    admin.value = session.admin
    absoluteExpiresAt.value = session.absoluteExpiresAt
    hasRestored.value = true
  }

  function clearSession(): void {
    admin.value = null
    absoluteExpiresAt.value = null
    hasRestored.value = true
  }

  async function login(account: string, password: string): Promise<void> {
    applySession(await createSession(account, password))
  }

  async function restoreSession(): Promise<PlatformAdmin | null> {
    if (admin.value) return admin.value
    if (hasRestored.value) return null
    if (restorePromise) return restorePromise

    restorePromise = (async () => {
      try {
        const session = await getCurrentSession()
        applySession(session)
        return session.admin
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 4010) {
          clearSession()
          return null
        }
        throw error
      } finally {
        restorePromise = null
      }
    })()

    return restorePromise
  }

  async function logout(): Promise<void> {
    if (logoutPromise) return logoutPromise
    loggingOut.value = true
    logoutPromise = (async () => {
      await deleteCurrentSession()
      clearSession()
    })()

    try {
      await logoutPromise
    } finally {
      loggingOut.value = false
      logoutPromise = null
    }
  }

  return {
    admin,
    absoluteExpiresAt,
    hasRestored,
    loggingOut,
    isAuthenticated,
    login,
    restoreSession,
    logout,
    clearSession
  }
})
