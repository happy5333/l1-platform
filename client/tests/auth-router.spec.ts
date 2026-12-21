import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import { createSession, deleteCurrentSession, getCurrentSession } from '../src/api/auth'
import { ApiRequestError } from '../src/api/http'
import AdminLayout from '../src/layouts/AdminLayout.vue'
import SessionErrorView from '../src/views/SessionErrorView.vue'
import { createAppRouter } from '../src/router'
import { useAuthStore } from '../src/stores/auth'
import type { AuthSession } from '../src/types/auth'

vi.mock('../src/api/auth', () => ({
  createSession: vi.fn(),
  getCurrentSession: vi.fn(),
  deleteCurrentSession: vi.fn()
}))

const session: AuthSession = {
  admin: { id: '1', account: 'admin' },
  absoluteExpiresAt: '2026-12-20T16:00:00.000Z'
}

describe('认证路由与会话', () => {
  let pinia: Pinia
  let router: Router

  beforeEach(async () => {
    vi.mocked(createSession).mockReset()
    vi.mocked(getCurrentSession).mockReset()
    vi.mocked(deleteCurrentSession).mockReset()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createAppRouter()
    localStorage.clear()
    sessionStorage.clear()
    await router.push('/login')
    await router.isReady()
  })

  it('首次进入受保护路由时恢复会话，后续导航不重复恢复', async () => {
    vi.mocked(getCurrentSession).mockResolvedValue(session)

    await router.push('/tenants/42?from=list')
    expect(router.currentRoute.value.name).toBe('tenant-detail')
    expect(useAuthStore(pinia).admin).toEqual(session.admin)

    await router.push('/tenants')
    expect(getCurrentSession).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.name).toBe('tenant-list')
  })

  it('4010 清空内存身份，安全回跳原完整路径且不写共享存储', async () => {
    vi.mocked(getCurrentSession).mockRejectedValue(new ApiRequestError('请先登录', 4010, 401))

    await router.push('/tenants/42?from=list')
    const auth = useAuthStore(pinia)

    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/tenants/42?from=list')
    expect(auth.admin).toBeNull()
    expect(auth.absoluteExpiresAt).toBeNull()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it.each([-1, 5000])('恢复故障 code=%s 不误判为未登录，并可主动重试原路径', async (code) => {
    vi.mocked(getCurrentSession).mockRejectedValueOnce(new ApiRequestError('会话服务不可用', code))

    await router.push('/tenants/42?from=list')
    const auth = useAuthStore(pinia)
    expect(router.currentRoute.value.name).toBe('session-error')
    expect(router.currentRoute.value.query.redirect).toBe('/tenants/42?from=list')
    expect(auth.hasRestored).toBe(false)

    vi.mocked(getCurrentSession).mockResolvedValueOnce(session)
    const wrapper = mount(SessionErrorView, { global: { plugins: [pinia, router] } })
    await wrapper.get('[data-testid="retry-session"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('tenant-detail')
    expect(auth.admin).toEqual(session.admin)
    expect(getCurrentSession).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('注册 /apps 与 /apps/:id 懒加载路由，进入后保留查询参数', async () => {
    const listRoute = router.getRoutes().find((record) => record.name === 'app-list')
    const detailRoute = router.getRoutes().find((record) => record.name === 'app-detail')
    expect(listRoute?.path).toBe('/apps')
    expect(detailRoute?.path).toBe('/apps/:id')
    expect(listRoute?.components?.default).toBeTypeOf('function')
    expect(detailRoute?.components?.default).toBeTypeOf('function')

    vi.mocked(getCurrentSession).mockResolvedValue(session)
    await router.push('/apps?status=enabled&page=2&keyword=bpc')
    expect(router.currentRoute.value.name).toBe('app-list')
    expect(router.currentRoute.value.query).toEqual({
      status: 'enabled',
      page: '2',
      keyword: 'bpc'
    })

    await router.push('/apps/18446744073709551615')
    expect(router.currentRoute.value.name).toBe('app-detail')
    expect(router.currentRoute.value.params.id).toBe('18446744073709551615')
  })

  it('应用列表纳入安全回跳白名单，未登录时保留完整路径', async () => {
    vi.mocked(getCurrentSession).mockRejectedValue(
      new ApiRequestError('请先登录', 4010, 401)
    )

    await router.push('/apps?status=enabled&page=2&keyword=bpc')

    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe(
      '/apps?status=enabled&page=2&keyword=bpc'
    )
    expect(useAuthStore(pinia).admin).toBeNull()
  })

  it('退出失败保留当前页面和重试入口，接口成功后才清理并进入登录页', async () => {
    vi.mocked(getCurrentSession).mockResolvedValue(session)
    await router.push('/tenants')
    const auth = useAuthStore(pinia)
    const wrapper = mount(AdminLayout, {
      global: {
        plugins: [pinia, router],
        stubs: { RouterView: { template: '<div data-testid="protected-content" />' } }
      }
    })

    vi.mocked(deleteCurrentSession).mockRejectedValueOnce(
      new ApiRequestError('网络连接失败，请检查网络后重试', -1)
    )
    await wrapper.get('[data-testid="logout-button"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('tenant-list')
    expect(auth.admin).toEqual(session.admin)
    expect(wrapper.findAll('[data-testid="admin-tab"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('尚未确认服务端退出')
    expect(wrapper.get('[data-testid="logout-button"]').attributes('disabled')).toBeUndefined()

    vi.mocked(deleteCurrentSession).mockResolvedValueOnce()
    await wrapper.get('[data-testid="logout-button"]').trigger('click')
    await flushPromises()

    expect(deleteCurrentSession).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.name).toBe('login')
    expect(auth.admin).toBeNull()
    expect(wrapper.findAll('[data-testid="admin-tab"]')).toHaveLength(0)
    wrapper.unmount()
  })
})
