import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { fetchTenant, replaceTenantGroups, setTenantStatus } from '../src/api/tenants'
import { fetchTenantAppGrants } from '../src/api/appGrants'
import { fetchApps } from '../src/api/apps'
import { fetchGroups } from '../src/api/groups'
import { ApiRequestError } from '../src/api/http'
import TenantDetailView from '../src/views/TenantDetailView.vue'
import type { Tenant, TenantGroup } from '../src/types/tenant'

vi.mock('../src/api/tenants', () => ({
  fetchTenants: vi.fn(),
  createTenant: vi.fn(),
  fetchTenant: vi.fn(),
  setTenantStatus: vi.fn(),
  replaceTenantGroups: vi.fn()
}))

vi.mock('../src/api/groups', () => ({
  fetchGroups: vi.fn()
}))

vi.mock('../src/api/apps', () => ({
  createApp: vi.fn(),
  fetchApp: vi.fn(),
  fetchApps: vi.fn(),
  setAppStatus: vi.fn()
}))

vi.mock('../src/api/appGrants', () => ({
  fetchTenantAppGrants: vi.fn(),
  fetchAppTenantGrants: vi.fn(),
  enableAppGrant: vi.fn(),
  disableAppGrant: vi.fn()
}))

const group: TenantGroup = {
  id: '10',
  code: 'grp-acme',
  name: 'ACME 集团',
  status: 'enabled'
}

const tenant: Tenant = {
  id: '18446744073709551615',
  code: 'acme',
  name: 'ACME',
  status: 'enabled',
  remark: '主租户',
  groups: [group],
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}

const SelectStub = defineComponent({
  name: 'ElSelect',
  props: {
    modelValue: { type: [String, Number, Array], default: 'all' },
    multiple: { type: Boolean, default: false }
  },
  emits: ['update:modelValue', 'change'],
  setup(props, { emit }) {
    function onChange(event: Event) {
      const rawValue = (event.target as HTMLSelectElement).value
      const value = typeof props.modelValue === 'number' ? Number(rawValue) : rawValue
      emit('update:modelValue', value)
      emit('change', value)
    }
    return { onChange }
  },
  template: '<select :value="modelValue" :multiple="multiple" @change="onChange"><slot /></select>'
})

const OptionStub = defineComponent({
  name: 'ElOption',
  props: {
    label: { type: [String, Number], required: true },
    value: { type: [String, Number], required: true },
    disabled: { type: Boolean, default: false }
  },
  template: '<option :value="value" :disabled="disabled">{{ label }}</option>'
})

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
    vi.mocked(replaceTenantGroups).mockReset().mockResolvedValue(tenant)
    vi.mocked(fetchGroups).mockReset().mockResolvedValue({
      items: [{ ...group, tenantCount: 1, createdAt: tenant.createdAt, updatedAt: tenant.updatedAt }],
      page: 1,
      pageSize: 20,
      total: 1
    })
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
        { path: '/tenants/:id', name: 'tenant-detail', component: TenantDetailView },
        { path: '/groups/:id', name: 'group-detail', component: { template: '<div />' } }
      ]
    })
    await router.push({ name: 'tenant-detail', params: { id: tenant.id }, query })
    await router.isReady()
    wrapper = mount(TenantDetailView, {
      global: {
        plugins: [router],
        stubs: { teleport: true, ElSelect: SelectStub, ElOption: OptionStub }
      }
    })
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

  it('展示完整集团编号名称状态，并可进入只读集团详情', async () => {
    await mountDetail()
    const link = wrapper.get('[data-testid="tenant-group-10"]')
    expect(link.text()).toContain('grp-acme')
    expect(link.text()).toContain('ACME 集团')
    expect(wrapper.text()).toContain('已启用')
    await link.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('group-detail')
    expect(router.currentRoute.value.params.id).toBe('10')
    wrapper.unmount()
  })

  it('详情无集团时显示未归属', async () => {
    vi.mocked(fetchTenant).mockResolvedValue({ ...tenant, groups: [] })
    await mountDetail()
    expect(wrapper.text()).toContain('未归属')
    expect(wrapper.find('[data-testid^="tenant-group-"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('从详情调整归属，成功后刷新详情且保留来源查询', async () => {
    const query = { keyword: 'acme', group: 'unassigned', page: '3' }
    await mountDetail(query)
    await wrapper.get('[data-testid="detail-membership-button"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()

    expect(replaceTenantGroups).toHaveBeenCalledWith(tenant.id, ['10'])
    expect(fetchTenant).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.query).toEqual(query)
    wrapper.unmount()
  })

  it('新增应用授权入口按租户加载授权清单', async () => {
    vi.mocked(fetchTenantAppGrants).mockResolvedValue({
      items: [
        {
          id: '9001',
          status: 'enabled',
          currentEffective: true,
          createdAt: tenant.createdAt,
          updatedAt: tenant.updatedAt,
          tenant: { id: tenant.id, code: tenant.code, name: tenant.name, status: tenant.status },
          app: { id: '30', code: 'suite-bpc', name: 'BPC 预算平台', status: 'enabled' }
        }
      ],
      page: 1,
      pageSize: 20,
      total: 1
    })
    await mountDetail()

    await wrapper.get('[data-testid="detail-grant-button"]').trigger('click')
    await flushPromises()

    expect(fetchTenantAppGrants).toHaveBeenCalledWith(tenant.id, {
      page: 1,
      pageSize: 20,
      status: 'all'
    })
    expect(wrapper.text()).toContain('suite-bpc')
    expect(wrapper.text()).toContain('BPC 预算平台')
    expect(wrapper.text()).toContain('当前有效')
    expect(fetchApps).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
