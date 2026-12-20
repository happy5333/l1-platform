import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { fetchTenant, setTenantStatus } from '../src/api/tenants'
import { ApiRequestError } from '../src/api/http'
import TenantDetailView from '../src/views/TenantDetailView.vue'
import type { Tenant } from '../src/types/tenant'

vi.mock('../src/api/tenants', () => ({
  fetchTenants: vi.fn(),
  createTenant: vi.fn(),
  fetchTenant: vi.fn(),
  setTenantStatus: vi.fn()
}))

const tenant: Tenant = {
  id: '18446744073709551615',
  code: 'acme',
  name: 'ACME',
  status: 'enabled',
  remark: '主租户',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('TenantDetailView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchTenant).mockReset().mockResolvedValue(tenant)
    vi.mocked(setTenantStatus).mockReset()
    setActivePinia(createPinia())
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }) as never)
  })

  async function mountDetail(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/tenants', name: 'tenant-list', component: { template: '<div />' } },
        { path: '/tenants/:id', name: 'tenant-detail', component: TenantDetailView }
      ]
    })
    await router.push({ name: 'tenant-detail', params: { id: tenant.id }, query })
    await router.isReady()
    wrapper = mount(TenantDetailView, { global: { plugins: [router] } })
    await flushPromises()
    return wrapper
  }

  it('以大整数字符串加载完整只读详情，并保留返回列表查询', async () => {
    await mountDetail({ keyword: 'acme', page: '2', pageSize: '20', status: 'enabled' })

    expect(fetchTenant).toHaveBeenCalledWith('18446744073709551615')
    expect(wrapper.text()).toContain('主租户')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.find('textarea').exists()).toBe(false)
    expect(wrapper.getComponent(RouterLink).props('to')).toEqual({
      name: 'tenant-list',
      query: { keyword: 'acme', page: '2', pageSize: '20', status: 'enabled' }
    })
    wrapper.unmount()
  })

  it('明确显示不存在状态和返回入口', async () => {
    vi.mocked(fetchTenant).mockRejectedValue(new ApiRequestError('租户不存在', 4041, 404))
    await mountDetail()

    expect(wrapper.text()).toContain('租户不存在')
    expect(wrapper.get('[data-testid="back-to-list"]').text()).toContain('返回租户列表')
    wrapper.unmount()
  })

  it('详情加载失败显示错误并可重试', async () => {
    vi.mocked(fetchTenant)
      .mockRejectedValueOnce(new ApiRequestError('网络连接失败，请检查网络后重试', -1))
      .mockResolvedValueOnce(tenant)
    await mountDetail()
    expect(wrapper.text()).toContain('网络连接失败')

    await wrapper.get('[data-testid="retry-detail"]').trigger('click')
    await flushPromises()
    expect(fetchTenant).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('ACME')
    wrapper.unmount()
  })

  it('启停确认后在途请求防重复，成功使用服务端最新对象', async () => {
    const pending = deferred<Tenant>()
    vi.mocked(setTenantStatus).mockReturnValue(pending.promise)
    await mountDetail()

    await wrapper.get('[data-testid="detail-status-button"]').trigger('click')
    await vi.waitFor(() => expect(setTenantStatus).toHaveBeenCalledTimes(1))
    await wrapper.get('[data-testid="detail-status-button"]').trigger('click')
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(setTenantStatus).toHaveBeenCalledWith(tenant.id, 'disabled')

    pending.resolve({ ...tenant, status: 'disabled', updatedAt: '2026-12-20T09:00:00.000Z' })
    await flushPromises()
    expect(wrapper.text()).toContain('已停用')
    expect(wrapper.text()).toContain('启用租户')
    wrapper.unmount()
  })

  it('启停失败保留当前详情并显示错误', async () => {
    vi.mocked(setTenantStatus).mockRejectedValue(new ApiRequestError('服务器内部错误', 5000, 500))
    await mountDetail()

    await wrapper.get('[data-testid="detail-status-button"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('服务器内部错误')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.get('[data-testid="detail-status-button"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})
