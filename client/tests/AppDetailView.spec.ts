import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { fetchApp, setAppStatus } from '../src/api/apps'
import {
  disableAppGrant,
  enableAppGrant,
  fetchAppTenantGrants
} from '../src/api/appGrants'
import { ApiRequestError } from '../src/api/http'
import { fetchTenants } from '../src/api/tenants'
import AppDetailView from '../src/views/AppDetailView.vue'
import type { App, AppListItem } from '../src/types/app'
import type { AppGrant, AppGrantListItem, GrantListData } from '../src/types/appGrant'
import type { TenantListData } from '../src/types/tenant'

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

vi.mock('../src/api/tenants', () => ({
  fetchTenants: vi.fn()
}))

const appListItem: AppListItem = {
  id: '18446744073709551615',
  code: 'suite-bpc',
  name: 'BPC 预算平台',
  status: 'enabled',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T09:30:00.000Z'
}

const appDetail: App = { ...appListItem, remark: '集团预算应用' }

const enabledGrant: AppGrantListItem = {
  id: '9001',
  status: 'enabled',
  currentEffective: true,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z',
  tenant: { id: '20', code: 'acme', name: 'ACME', status: 'enabled' },
  app: {
    id: appListItem.id,
    code: appListItem.code,
    name: appListItem.name,
    status: 'enabled'
  }
}

const disabledGrant: AppGrantListItem = {
  ...enabledGrant,
  id: '9002',
  status: 'disabled',
  currentEffective: false,
  tenant: { id: '21', code: 'beta', name: 'BETA', status: 'enabled' }
}

const pendingGrant: AppGrant = {
  ...disabledGrant,
  status: 'enabled',
  currentEffective: true,
  outcome: 'restored'
}

const SelectStub = defineComponent({
  name: 'ElSelect',
  props: { modelValue: { type: [String, Number], default: 'all' } },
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
  template: '<select :value="modelValue" @change="onChange"><slot /></select>'
})

const OptionStub = defineComponent({
  name: 'ElOption',
  props: {
    label: { type: [String, Number], required: true },
    value: { type: [String, Number], required: true }
  },
  template: '<option :value="value">{{ label }}</option>'
})

function grantData(items: AppGrantListItem[] = [enabledGrant], page = 1, total = 2): GrantListData {
  return { items, page, pageSize: 20, total }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function tenantOptions(total = 1): TenantListData {
  return {
    items: [
      {
        id: '20',
        code: 'acme',
        name: 'ACME',
        status: 'enabled',
        groupCount: 0,
        createdAt: appListItem.createdAt,
        updatedAt: appListItem.updatedAt
      }
    ],
    page: 1,
    pageSize: 20,
    total
  }
}

describe('AppDetailView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchApp).mockReset().mockResolvedValue(appDetail)
    vi.mocked(fetchAppTenantGrants).mockReset().mockResolvedValue(grantData())
    vi.mocked(fetchTenants).mockReset().mockResolvedValue(tenantOptions())
    vi.mocked(setAppStatus).mockReset()
    vi.mocked(enableAppGrant).mockReset()
    vi.mocked(disableAppGrant).mockReset()
    vi.spyOn(ElMessageBox, 'confirm').mockReset().mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success').mockReset().mockImplementation(() => ({ close: vi.fn() }) as never)
  })

  async function mountDetail(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/apps', name: 'app-list', component: { template: '<div />' } },
        { path: '/apps/:id', name: 'app-detail', component: AppDetailView }
      ]
    })
    await router.push({ name: 'app-detail', params: { id: appListItem.id }, query })
    await router.isReady()
    wrapper = mount(AppDetailView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    await flushPromises()
    return wrapper
  }

  it('渲染应用完整信息与授权清单，返回保留列表查询', async () => {
    const backQuery = { page: '2', pageSize: '20', status: 'enabled', keyword: 'bpc' }
    await mountDetail(backQuery)

    expect(fetchApp).toHaveBeenCalledWith(appListItem.id)
    expect(fetchAppTenantGrants).toHaveBeenCalledWith(appListItem.id, {
      page: 1,
      pageSize: 20,
      status: 'all'
    })
    expect(wrapper.text()).toContain('suite-bpc')
    expect(wrapper.text()).toContain('BPC 预算平台')
    expect(wrapper.text()).toContain('集团预算应用')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.text()).toContain(
      new Date(appListItem.updatedAt).toLocaleString('zh-CN', { hour12: false })
    )

    expect(wrapper.findAll('th').map((heading) => heading.text())).toEqual([
      '授权 ID',
      '租户',
      '授权记录状态',
      '当前有效',
      '创建时间',
      '更新时间',
      '操作'
    ])
    expect(wrapper.get(`[data-testid="grant-status-${enabledGrant.id}"]`).text()).toContain('已启用')
    expect(wrapper.get(`[data-testid="grant-effective-${enabledGrant.id}"]`).text()).toContain(
      '有效'
    )
    expect(
      wrapper.get(`[data-testid="grant-effective-${enabledGrant.id}"]`).text()
    ).not.toContain('无效')
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(2)
    expect(wrapper.findComponent(RouterLink).props('to')).toEqual({
      name: 'app-list',
      query: backQuery
    })
    wrapper.unmount()
  })

  it('授权记录状态与当前有效两列分别表达记录状态和生效结果', async () => {
    vi.mocked(fetchAppTenantGrants).mockResolvedValue(
      grantData([disabledGrant, { ...enabledGrant, id: '9003', currentEffective: false }], 1, 2)
    )
    await mountDetail()

    expect(wrapper.get(`[data-testid="grant-status-${disabledGrant.id}"]`).text()).toContain(
      '已停用'
    )
    expect(wrapper.get(`[data-testid="grant-effective-${disabledGrant.id}"]`).text()).toContain(
      '无效'
    )
    expect(wrapper.get('[data-testid="grant-effective-9003"]').text()).toContain('无效')
    expect(wrapper.get('[data-testid="grant-status-9003"]').text()).toContain('已启用')
    wrapper.unmount()
  })

  it('停用应用需二次确认，成功提示固定文案并刷新数据', async () => {
    vi.mocked(setAppStatus).mockResolvedValue({ ...appDetail, status: 'disabled' })
    await mountDetail()

    await wrapper.get('[data-testid="toggle-app-status"]').trigger('click')
    await flushPromises()

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('BPC 预算平台')
    expect(setAppStatus).toHaveBeenCalledWith(appListItem.id, 'disabled')
    expect(ElMessage.success).toHaveBeenCalledWith('应用已停用')
    expect(fetchApp).toHaveBeenCalledTimes(2)
    expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('启用应用无需二次确认，在途期间防重复点击', async () => {
    vi.mocked(fetchApp).mockResolvedValue({ ...appDetail, status: 'disabled' })
    const pending = deferred<App>()
    vi.mocked(setAppStatus).mockReturnValue(pending.promise)
    await mountDetail()

    await wrapper.get('[data-testid="toggle-app-status"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="toggle-app-status"]').trigger('click')
    await flushPromises()

    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(setAppStatus).toHaveBeenCalledTimes(1)
    expect(setAppStatus).toHaveBeenCalledWith(appListItem.id, 'enabled')

    pending.resolve({ ...appDetail, status: 'enabled' })
    await flushPromises()
    expect(ElMessage.success).toHaveBeenCalledWith('应用已启用')
    wrapper.unmount()
  })

  it('4043 只展示应用不存在与返回入口，不渲染其他应用数据', async () => {
    const error = new ApiRequestError('服务端原始不存在信息', 4043, 404)
    vi.mocked(fetchApp).mockRejectedValue(error)
    vi.mocked(fetchAppTenantGrants).mockRejectedValue(error)
    await mountDetail({ page: '3' })

    expect(wrapper.text()).toContain('应用不存在')
    expect(wrapper.text()).not.toContain('服务端原始不存在信息')
    expect(wrapper.text()).not.toContain('suite-bpc')
    expect(wrapper.find('[data-testid="app-descriptions"]').exists()).toBe(false)
    await wrapper.get('[data-testid="back-from-not-found"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('app-list'))
    expect(router.currentRoute.value.query).toEqual({ page: '3' })
    wrapper.unmount()
  })

  it('授权列表筛选与翻页携带状态与分页参数', async () => {
    await mountDetail()

    await wrapper.get('[data-testid="grant-status-filter"]').setValue('disabled')
    await flushPromises()
    expect(fetchAppTenantGrants).toHaveBeenLastCalledWith(appListItem.id, {
      page: 1,
      pageSize: 20,
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    expect(fetchAppTenantGrants).toHaveBeenLastCalledWith(appListItem.id, {
      page: 2,
      pageSize: 20,
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('size-change', 50)
    await flushPromises()
    expect(fetchAppTenantGrants).toHaveBeenLastCalledWith(appListItem.id, {
      page: 1,
      pageSize: 50,
      status: 'disabled'
    })
    wrapper.unmount()
  })

  it('开通授权选择启用租户后提交，失败按业务码提示并保留选择', async () => {
    await mountDetail()
    await wrapper.get('[data-testid="open-grant"]').trigger('click')
    await flushPromises()
    expect(fetchTenants).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'enabled'
    })

    await wrapper.get('[data-testid="grant-open-select"]').setValue('20')
    vi.mocked(enableAppGrant).mockRejectedValueOnce(
      new ApiRequestError('服务端原始停用信息', 4096, 409)
    )
    await wrapper.get('[data-testid="confirm-grant-open"]').trigger('click')
    await flushPromises()

    expect(enableAppGrant).toHaveBeenCalledWith('20', appListItem.id)
    expect(wrapper.text()).toContain('租户已停用，无法开通或恢复授权，请刷新后重试')
    expect(wrapper.text()).not.toContain('服务端原始停用信息')

    vi.mocked(enableAppGrant).mockResolvedValueOnce({
      ...enabledGrant,
      outcome: 'created'
    })
    await wrapper.get('[data-testid="confirm-grant-open"]').trigger('click')
    await flushPromises()
    expect(ElMessage.success).toHaveBeenCalledWith('授权已开通')
    expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('恢复停用授权按幂等结果提示，4097 应用停用时给出可行动文案', async () => {
    vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant], 1, 1))
    await mountDetail()

    vi.mocked(enableAppGrant).mockResolvedValueOnce(pendingGrant)
    await wrapper.get(`[data-testid="restore-${disabledGrant.id}"]`).trigger('click')
    await flushPromises()
    expect(enableAppGrant).toHaveBeenCalledWith(disabledGrant.tenant.id, appListItem.id)
    expect(ElMessage.success).toHaveBeenCalledWith('授权已恢复')

    vi.mocked(enableAppGrant).mockResolvedValueOnce({ ...pendingGrant, outcome: 'unchanged' })
    await wrapper.get(`[data-testid="restore-${disabledGrant.id}"]`).trigger('click')
    await flushPromises()
    expect(ElMessage.success).toHaveBeenLastCalledWith('已启用，无需变更')

    vi.mocked(enableAppGrant).mockRejectedValueOnce(
      new ApiRequestError('服务端原始停用信息', 4097, 409)
    )
    await wrapper.get(`[data-testid="restore-${disabledGrant.id}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('应用已停用，无法开通或恢复授权，请刷新后重试')
    expect(wrapper.text()).not.toContain('服务端原始停用信息')
    wrapper.unmount()
  })

  it('停用授权需二次确认，4044 提示并刷新列表', async () => {
    await mountDetail()

    vi.mocked(disableAppGrant).mockRejectedValueOnce(
      new ApiRequestError('服务端原始不存在信息', 4044, 404)
    )
    await wrapper.get(`[data-testid="disable-${enabledGrant.id}"]`).trigger('click')
    await flushPromises()

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(disableAppGrant).toHaveBeenCalledWith(enabledGrant.tenant.id, appListItem.id)
    expect(wrapper.text()).toContain('授权不存在，请刷新列表后重试')
    expect(wrapper.text()).not.toContain('服务端原始不存在信息')
    expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('详情网络错误隐藏原始内容并可重试恢复', async () => {
    vi.mocked(fetchApp)
      .mockRejectedValueOnce(new ApiRequestError('SQL 与内部路径', -1))
      .mockResolvedValueOnce(appDetail)
    await mountDetail()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.text()).not.toContain('SQL 与内部路径')
    expect(wrapper.text()).not.toContain('suite-bpc')
    await wrapper.get('[data-testid="retry-detail"]').trigger('click')
    await flushPromises()
    expect(fetchApp).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('suite-bpc')
    wrapper.unmount()
  })
})
