import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import { getCurrentSession } from '../src/api/auth'
import { ApiRequestError, setUnauthorizedHandler } from '../src/api/http'
import { createAppI18n, messages, t } from '../src/i18n'
import type { MessageResources } from '../src/i18n'
import AdminLayout from '../src/layouts/AdminLayout.vue'
import { createAppRouter } from '../src/router'
import { useAuthStore } from '../src/stores/auth'
import { resolveSafeRedirect } from '../src/utils/redirect'

vi.mock('../src/api/auth', () => ({
  createSession: vi.fn(),
  getCurrentSession: vi.fn(),
  deleteCurrentSession: vi.fn()
}))

describe('集团导航与路由', () => {
  let pinia: Pinia
  let router: Router

  beforeEach(async () => {
    vi.mocked(getCurrentSession).mockReset()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createAppRouter()
    await router.push('/login')
    await router.isReady()
  })

  afterEach(() => {
    setUnauthorizedHandler(null)
  })

  function mountLayout() {
    return mount(AdminLayout, {
      global: {
        plugins: [pinia, router],
        stubs: { RouterView: { template: '<div />' } }
      }
    })
  }

  function tabKeys(wrapper: ReturnType<typeof mountLayout>): Array<string | undefined> {
    return wrapper
      .findAll('[data-testid="admin-tab"]')
      .map((tab) => tab.attributes('data-tab-key'))
  }

  async function enterProtected(path: string): Promise<void> {
    useAuthStore(pinia).admin = { id: '1', account: 'admin' }
    await router.push(path)
  }

  it('注册受保护的 /groups 懒加载路由，安全回跳后创建对应 Tab', async () => {
    const groupRoute = router.getRoutes().find((record) => record.name === 'group-list')
    expect(groupRoute?.path).toBe('/groups')
    expect(groupRoute?.components?.default).toBeTypeOf('function')

    vi.mocked(getCurrentSession).mockRejectedValue(new ApiRequestError('请先登录', 4010, 401))
    await router.push('/groups?keyword=acme&page=2')

    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/groups?keyword=acme&page=2')
    expect(resolveSafeRedirect(router, router.currentRoute.value.query.redirect)).toBe(
      '/groups?keyword=acme&page=2'
    )

    await enterProtected('/groups?keyword=acme&page=2')
    const wrapper = mountLayout()
    expect(tabKeys(wrapper)).toEqual(['group-list'])
    wrapper.unmount()
  })

  it('左侧集团一级菜单位于租户之后，当前路由高亮且点击菜单打开 Tab', async () => {
    await enterProtected('/groups')
    const wrapper = mountLayout()
    const links = wrapper.findAll('.admin-nav a')

    expect(wrapper.get('.admin-brand').text()).toBe('L1 租户平台')
    expect(links).toHaveLength(3)
    expect(links[0]?.text()).toBe('租户管理')
    expect(links[0]?.attributes('href')).toBe('/tenants')
    expect(links[1]?.text()).toBe('集团管理')
    expect(links[1]?.attributes('href')).toBe('/groups')
    expect(links[1]?.classes()).toContain('router-link-exact-active')
    expect(links[2]?.text()).toBe('应用管理')
    expect(links[2]?.attributes('href')).toBe('/apps')
    expect(tabKeys(wrapper)).toEqual(['group-list'])

    await links[0]?.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'))
    expect(wrapper.get('[data-testid="group-nav"]').classes()).not.toContain('is-active')
    expect(wrapper.get('[data-testid="tenant-nav"]').classes()).toContain('is-active')
    expect(tabKeys(wrapper)).toEqual(['group-list', 'tenant-list'])
    wrapper.unmount()
  })

  it('重复点击菜单不新增 Tab，点击 Tab 可切换路由与激活状态', async () => {
    await enterProtected('/tenants')
    const wrapper = mountLayout()

    await wrapper.get('[data-testid="group-nav"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))
    await wrapper.get('[data-testid="group-nav"]').trigger('click')
    await flushPromises()
    expect(tabKeys(wrapper)).toEqual(['tenant-list', 'group-list'])

    await wrapper.get('[data-tab-key="tenant-list"] [role="tab"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'))
    expect(wrapper.get('[data-tab-key="tenant-list"]').classes()).toContain('is-active')
    expect(wrapper.get('[data-tab-key="group-list"]').classes()).not.toContain('is-active')

    await wrapper.get('[data-tab-key="group-list"] [role="tab"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))
    expect(tabKeys(wrapper)).toEqual(['tenant-list', 'group-list'])
    wrapper.unmount()
  })

  it('默认路径与租户详情均归入租户管理 Tab，详情不单独占 Tab', async () => {
    await enterProtected('/')
    expect(router.currentRoute.value.fullPath).toBe('/tenants')
    const defaultWrapper = mountLayout()
    expect(tabKeys(defaultWrapper)).toEqual(['tenant-list'])
    expect(defaultWrapper.find('[data-testid="tab-close"]').exists()).toBe(false)
    defaultWrapper.unmount()

    await router.push('/tenants/42?from=list')
    const detailWrapper = mountLayout()
    expect(tabKeys(detailWrapper)).toEqual(['tenant-list'])
    expect(detailWrapper.get('[data-testid="tenant-nav"]').classes()).toContain('is-active')

    await detailWrapper.get('[data-tab-key="tenant-list"] [role="tab"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'))
    expect(router.currentRoute.value.fullPath).toBe('/tenants')
    detailWrapper.unmount()
  })

  it('关闭激活 Tab 后跳到最后一个剩余 Tab，最后一个 Tab 不可关闭', async () => {
    await enterProtected('/tenants')
    const wrapper = mountLayout()
    await wrapper.get('[data-testid="group-nav"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))

    await wrapper.get('[data-tab-key="group-list"] [data-testid="tab-close"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'))
    expect(tabKeys(wrapper)).toEqual(['tenant-list'])
    expect(wrapper.get('[data-tab-key="tenant-list"]').classes()).toContain('is-active')
    expect(wrapper.find('[data-testid="tab-close"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('关闭非激活 Tab 不跳转，剩余唯一 Tab 不显示关闭按钮', async () => {
    await enterProtected('/tenants')
    const wrapper = mountLayout()
    await wrapper.get('[data-testid="group-nav"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))

    await wrapper.get('[data-tab-key="tenant-list"] [data-testid="tab-close"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('group-list')
    expect(tabKeys(wrapper)).toEqual(['group-list'])
    expect(wrapper.find('[data-testid="tab-close"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('Tab 仅在布局实例内存中保留，重新挂载后只恢复当前页面', async () => {
    localStorage.clear()
    sessionStorage.clear()
    await enterProtected('/tenants')
    const firstWrapper = mountLayout()
    await firstWrapper.get('[data-testid="group-nav"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))
    expect(tabKeys(firstWrapper)).toEqual(['tenant-list', 'group-list'])
    firstWrapper.unmount()

    const refreshedWrapper = mountLayout()
    await flushPromises()
    expect(tabKeys(refreshedWrapper)).toEqual(['group-list'])
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    refreshedWrapper.unmount()
  })
})

describe('集团 i18n 资源', () => {
  it('三语键集合完全一致且占位文案相同，两种空态不复用', () => {
    const zhCN = messages['zh-CN']
    const zhKeys = Object.keys(zhCN).sort()
    for (const locale of ['zh-TW', 'en-US'] as const) {
      expect(Object.keys(messages[locale]).sort()).toEqual(zhKeys)
      expect(messages[locale]).toEqual(zhCN)
    }
    expect(t('group.list.emptyNoData')).not.toBe(t('group.list.emptyNoMatch'))
  })

  it('测试副本缺键时回退 zh-CN，正式资源不被修改', () => {
    const copy: MessageResources = {
      'zh-CN': { ...messages['zh-CN'] },
      'zh-TW': { ...messages['zh-TW'] },
      'en-US': { ...messages['en-US'] }
    }
    delete copy['en-US']['group.nav']

    const testI18n = createAppI18n(copy, 'en-US')
    expect(testI18n.global.t('group.nav')).toBe('集团管理')
    expect(messages['en-US']['group.nav']).toBe('集团管理')
  })
})
