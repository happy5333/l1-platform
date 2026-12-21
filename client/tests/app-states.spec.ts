import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { createApp, fetchApp, fetchApps, setAppStatus } from '../src/api/apps'
import {
  disableAppGrant,
  enableAppGrant,
  fetchAppTenantGrants,
  fetchTenantAppGrants
} from '../src/api/appGrants'
import { ApiRequestError } from '../src/api/http'
import { fetchTenants } from '../src/api/tenants'
import AppFormDialog from '../src/components/AppFormDialog.vue'
import AppGrantOpenDialog from '../src/components/AppGrantOpenDialog.vue'
import TenantAppGrantDrawer from '../src/components/TenantAppGrantDrawer.vue'
import { t } from '../src/i18n'
import AppDetailView from '../src/views/AppDetailView.vue'
import AppListView from '../src/views/AppListView.vue'
import type { App, AppListData, AppListItem } from '../src/types/app'
import type {
  AppGrant,
  AppGrantListItem,
  GrantListData,
  GrantTenantSummary
} from '../src/types/appGrant'
import type { TenantListItem, TenantListData } from '../src/types/tenant'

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

const appItem: AppListItem = {
  id: '18446744073709551615',
  code: 'suite-bpc',
  name: 'BPC 预算平台',
  status: 'enabled',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T09:30:00.000Z'
}

const appDetail: App = { ...appItem, remark: '集团预算应用' }

const otherApp: AppListItem = {
  ...appItem,
  id: '30',
  code: 'suite-oa',
  name: '协同办公'
}

const tenant: GrantTenantSummary = { id: '20', code: 'acme', name: 'ACME 集团', status: 'enabled' }

const tenantOption: TenantListItem = {
  id: '20',
  code: 'acme',
  name: 'ACME 集团',
  status: 'enabled',
  groupCount: 0,
  createdAt: appItem.createdAt,
  updatedAt: appItem.updatedAt
}

const enabledGrant: AppGrantListItem = {
  id: '9001',
  status: 'enabled',
  currentEffective: true,
  createdAt: appItem.createdAt,
  updatedAt: appItem.updatedAt,
  tenant,
  app: { id: appItem.id, code: appItem.code, name: appItem.name, status: 'enabled' }
}

const disabledGrant: AppGrantListItem = {
  ...enabledGrant,
  id: '9002',
  status: 'disabled',
  currentEffective: false,
  tenant: { id: '21', code: 'beta', name: 'BETA 集团', status: 'enabled' }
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

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function appListData(items: AppListItem[] = [appItem]): AppListData {
  return { items, page: 1, pageSize: 20, total: items.length }
}

function grantData(
  items: AppGrantListItem[] = [enabledGrant],
  page = 1,
  total = items.length
): GrantListData {
  return { items, page, pageSize: 20, total }
}

function tenantData(): TenantListData {
  return { items: [tenantOption], page: 1, pageSize: 20, total: 1 }
}

function apiError(
  code: number,
  status?: number,
  message = `request failed with code ${code}`,
  fieldErrors: Record<string, string[]> = {}
): ApiRequestError {
  return new ApiRequestError(message, code, status, fieldErrors)
}

function inputValue(wrapper: VueWrapper, testId: string): string {
  return (wrapper.get(`[data-testid="${testId}"]`).element as HTMLInputElement).value
}

function successMessages(): string[] {
  return vi.mocked(ElMessage.success).mock.calls.map((call) => String(call[0]))
}

describe('应用与授权界面状态矩阵（SPEC §12.4）', () => {
  let wrapper: VueWrapper | null = null
  let router: Router

  function cleanup() {
    wrapper?.unmount()
    wrapper = null
  }

  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    vi.mocked(fetchApps).mockReset().mockResolvedValue(appListData())
    vi.mocked(createApp).mockReset().mockResolvedValue(appDetail)
    vi.mocked(fetchApp).mockReset().mockResolvedValue(appDetail)
    vi.mocked(setAppStatus).mockReset().mockResolvedValue({ ...appDetail, status: 'disabled' })
    vi.mocked(fetchAppTenantGrants).mockReset().mockResolvedValue(grantData())
    vi.mocked(fetchTenantAppGrants).mockReset().mockResolvedValue(grantData())
    vi.mocked(enableAppGrant).mockReset().mockResolvedValue({ ...enabledGrant, outcome: 'restored' })
    vi.mocked(disableAppGrant)
      .mockReset()
      .mockResolvedValue({ ...enabledGrant, status: 'disabled', currentEffective: false })
    vi.mocked(fetchTenants).mockReset().mockResolvedValue(tenantData())
    vi.spyOn(ElMessageBox, 'confirm').mockReset().mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success')
      .mockReset()
      .mockImplementation(() => ({ close: vi.fn() }) as never)
  })

  function clearCalls() {
    for (const fn of [
      createApp,
      fetchApp,
      fetchApps,
      setAppStatus,
      fetchTenantAppGrants,
      fetchAppTenantGrants,
      enableAppGrant,
      disableAppGrant,
      fetchTenants
    ]) {
      vi.mocked(fn).mockClear()
    }
    vi.mocked(ElMessage.success).mockClear()
  }

  async function mountList(query: LocationQueryRaw = {}): Promise<VueWrapper> {
    cleanup()
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/apps', name: 'app-list', component: AppListView },
        { path: '/apps/:id', name: 'app-detail', component: { template: '<div />' } }
      ]
    })
    await router.push({ name: 'app-list', query })
    await router.isReady()
    const mounted = mount(AppListView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    wrapper = mounted
    await flushPromises()
    return mounted
  }

  async function mountDetail(): Promise<VueWrapper> {
    cleanup()
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/apps', name: 'app-list', component: { template: '<div />' } },
        { path: '/apps/:id', name: 'app-detail', component: AppDetailView }
      ]
    })
    await router.push({ name: 'app-detail', params: { id: appItem.id } })
    await router.isReady()
    const mounted = mount(AppDetailView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    wrapper = mounted
    await flushPromises()
    return mounted
  }

  async function mountDrawer(): Promise<VueWrapper> {
    cleanup()
    const mounted = mount(TenantAppGrantDrawer, {
      props: { visible: false, tenant },
      global: {
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    wrapper = mounted
    await mounted.setProps({ visible: true })
    await flushPromises()
    return mounted
  }

  async function openDetailGrantDialog(target: VueWrapper) {
    await target.get('[data-testid="open-grant"]').trigger('click')
    await flushPromises()
  }

  async function openDrawerGrantDialog(target: VueWrapper) {
    await target.get('[data-testid="drawer-open-grant"]').trigger('click')
    await flushPromises()
  }

  async function selectGrantOption(target: VueWrapper, value: string) {
    await target.get('[data-testid="grant-open-select"]').setValue(value)
    await flushPromises()
  }

  async function confirmGrantOpen(target: VueWrapper) {
    await target.get('[data-testid="confirm-grant-open"]').trigger('click')
    await flushPromises()
  }

  async function fillAppForm(target: VueWrapper, code: string, name: string, remark = '') {
    await target.get('[data-testid="app-code"]').setValue(code)
    await target.get('[data-testid="app-name"]').setValue(name)
    await target.get('[data-testid="app-remark"]').setValue(remark)
  }

  describe('加载中与空态', () => {
    it('加载中：列表、详情与抽屉显示加载态并禁止重复请求', async () => {
      const listPending = deferred<AppListData>()
      vi.mocked(fetchApps).mockReturnValue(listPending.promise)
      let view = await mountList()
      expect(view.get('[role="status"]').text()).toContain(t('app.list.loading'))
      expect(view.get('[data-testid="search-button"]').attributes('disabled')).toBeDefined()
      expect(view.get('[data-testid="reset-button"]').attributes('disabled')).toBeDefined()
      await view.get('[data-testid="search-button"]').trigger('click')
      await view.get('[data-testid="reset-button"]').trigger('click')
      expect(fetchApps).toHaveBeenCalledTimes(1)
      expect(view.findComponent(ElPagination).props('disabled')).toBe(true)
      listPending.resolve(appListData())
      await flushPromises()
      expect(view.text()).toContain('suite-bpc')

      const detailPending = deferred<App>()
      const grantsPending = deferred<GrantListData>()
      vi.mocked(fetchApp).mockReturnValue(detailPending.promise)
      vi.mocked(fetchAppTenantGrants).mockReturnValue(grantsPending.promise)
      view = await mountDetail()
      expect(view.get('[role="status"]').text()).toContain(t('app.detail.loading'))
      detailPending.resolve(appDetail)
      await flushPromises()
      expect(view.get('[role="status"]').text()).toContain(t('app.detail.loading'))
      grantsPending.resolve(grantData())
      await flushPromises()
      expect(view.text()).toContain('9001')

      const nextGrants = deferred<GrantListData>()
      vi.mocked(fetchAppTenantGrants).mockReturnValue(nextGrants.promise)
      await view.get('[data-testid="grant-status-filter"]').setValue('disabled')
      await flushPromises()
      expect(view.get('[role="status"]').text()).toContain(t('grant.list.loading'))
      expect(view.get('[data-testid="open-grant"]').attributes('disabled')).toBeDefined()
      expect(view.get('[data-testid="grant-status-filter"]').attributes('disabled')).toBeDefined()
      nextGrants.resolve(grantData([disabledGrant]))
      await flushPromises()
      expect(view.text()).toContain('beta')

      const drawerPending = deferred<GrantListData>()
      vi.mocked(fetchTenantAppGrants).mockReturnValue(drawerPending.promise)
      view = await mountDrawer()
      expect(view.get('[role="status"]').text()).toContain(t('grant.list.loading'))
      expect(view.get('[data-testid="drawer-open-grant"]').attributes('disabled')).toBeDefined()
      expect(
        view.get('[data-testid="drawer-grant-status-filter"]').attributes('disabled')
      ).toBeDefined()
      expect(view.find('[data-testid="drawer-retry-list"]').exists()).toBe(false)
      drawerPending.resolve(grantData())
      await flushPromises()
      expect(view.text()).toContain('9001')
    })

    it('加载中：开通对话框选项加载时禁用确认与分页，加载完成后可选择', async () => {
      const optionsPending = deferred<TenantListData>()
      vi.mocked(fetchTenants).mockReturnValue(optionsPending.promise)
      const view = await mountDetail()
      await openDetailGrantDialog(view)

      expect(view.get('[data-testid="confirm-grant-open"]').attributes('disabled')).toBeDefined()
      const paginations = view.findAllComponents(ElPagination)
      expect(paginations[paginations.length - 1].props('disabled')).toBe(true)
      expect(view.get('[data-testid="grant-open-select"]').findAll('option')).toHaveLength(0)

      optionsPending.resolve(tenantData())
      await flushPromises()
      expect(view.get('[data-testid="grant-open-select"]').findAll('option')).toHaveLength(1)
      await selectGrantOption(view, '20')
      expect(view.get('[data-testid="confirm-grant-open"]').attributes('disabled')).toBeUndefined()
    })

    it('空态与筛选无结果：授权列表与抽屉区分空数据、无匹配与空页', async () => {
      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([], 1, 0))
      let view = await mountDetail()
      expect(view.text()).toContain(t('grant.list.emptyNoData'))
      expect(view.text()).not.toContain(t('grant.list.emptyNoMatch'))

      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([], 1, 0))
      await view.get('[data-testid="grant-status-filter"]').setValue('disabled')
      await flushPromises()
      expect(view.text()).toContain(t('grant.list.emptyNoMatch'))
      expect(view.text()).not.toContain(t('grant.list.emptyNoData'))

      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([], 1, 0))
      view = await mountDrawer()
      expect(view.text()).toContain(t('grant.list.emptyNoData'))

      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([], 1, 0))
      await view.get('[data-testid="drawer-grant-status-filter"]').setValue('enabled')
      await flushPromises()
      expect(view.text()).toContain(t('grant.list.emptyNoMatch'))

      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([], 2, 5))
      view.findAllComponents(ElPagination)[0].vm.$emit('current-change', 2)
      await flushPromises()
      expect(view.text()).toContain(t('grant.list.emptyPage'))
    })
  })

  describe('4010 未认证与 4030 无权限', () => {
    it('4010：页面、抽屉与提交均不渲染业务数据与原始错误，交由全局安全回跳', async () => {
      vi.mocked(fetchApps).mockRejectedValue(apiError(4010, 401, '服务端未认证原始信息'))
      let view = await mountList()
      expect(view.find('.list-alert').exists()).toBe(false)
      expect(view.find('[data-testid="retry-list"]').exists()).toBe(false)
      expect(view.text()).not.toContain('服务端未认证原始信息')
      expect(view.text()).not.toContain('suite-bpc')

      vi.mocked(fetchApp).mockRejectedValue(apiError(4010, 401, '服务端未认证原始信息'))
      vi.mocked(fetchAppTenantGrants).mockRejectedValue(apiError(4010, 401, '服务端未认证原始信息'))
      view = await mountDetail()
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)
      expect(view.find('[data-testid="app-grants-table"]').exists()).toBe(false)
      expect(view.find('.el-result').exists()).toBe(false)
      expect(view.text()).not.toContain('服务端未认证原始信息')

      vi.mocked(fetchTenantAppGrants).mockRejectedValue(apiError(4010, 401, '服务端未认证原始信息'))
      view = await mountDrawer()
      expect(view.find('[data-testid="drawer-retry-list"]').exists()).toBe(false)
      expect(view.text()).not.toContain('服务端未认证原始信息')
      expect(view.text()).not.toContain('9001')

      vi.mocked(createApp).mockRejectedValue(apiError(4010, 401))
      view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      expect(view.findComponent(AppFormDialog).props('visible')).toBe(false)
      expect(view.find('.list-alert').exists()).toBe(false)
      expect(view.text()).not.toContain('suite-bpc')

      vi.mocked(fetchApp).mockResolvedValue(appDetail)
      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData())
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4010, 401))
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)
      expect(view.find('[data-testid="app-grants-table"]').exists()).toBe(false)
      expect(successMessages()).toHaveLength(0)

      vi.mocked(fetchApps).mockResolvedValue(appListData([otherApp]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4010, 401, '服务端未认证原始信息'))
      view = await mountDrawer()
      await openDrawerGrantDialog(view)
      await selectGrantOption(view, '30')
      await confirmGrantOpen(view)
      expect(view.text()).not.toContain('服务端未认证原始信息')
      expect(successMessages()).toHaveLength(0)
    })

    it('4030：列表、详情、抽屉与写操作提示无权限且不渲染业务数据', async () => {
      vi.mocked(fetchApps).mockRejectedValue(apiError(4030, 403, '无权原始信息'))
      let view = await mountList()
      expect(view.text()).toContain(t('app.errors.forbidden'))
      expect(view.text()).not.toContain('无权原始信息')
      expect(view.text()).not.toContain('suite-bpc')
      expect(view.find('[data-testid="retry-list"]').exists()).toBe(false)

      vi.mocked(fetchApp).mockResolvedValue(appDetail)
      vi.mocked(fetchAppTenantGrants).mockRejectedValue(apiError(4030, 403, '无权原始信息'))
      view = await mountDetail()
      expect(view.text()).toContain(t('app.errors.readForbidden'))
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)
      expect(view.find('[data-testid="retry-detail"]').exists()).toBe(false)
      expect(view.text()).not.toContain('无权原始信息')

      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4030, 403, '无权原始信息'))
      view = await mountDetail()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('app.errors.forbiddenOperation'))
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)
      expect(view.find('[data-testid="retry-detail"]').exists()).toBe(false)
      expect(view.text()).not.toContain('无权原始信息')

      vi.mocked(fetchTenantAppGrants).mockRejectedValue(apiError(4030, 403, '无权原始信息'))
      view = await mountDrawer()
      expect(view.text()).toContain(t('grant.errors.forbidden'))
      expect(view.find('[data-testid="drawer-retry-list"]').exists()).toBe(false)
      expect(view.text()).not.toContain('无权原始信息')

      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData())
      vi.mocked(disableAppGrant).mockRejectedValue(apiError(4030, 403))
      view = await mountDrawer()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.forbiddenOperation'))
      expect(view.text()).not.toContain('9001')
      expect(successMessages()).toHaveLength(0)

      vi.mocked(createApp).mockRejectedValue(apiError(4030, 403))
      view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      expect(view.findComponent(AppFormDialog).props('visible')).toBe(false)
      expect(view.text()).toContain(t('app.errors.forbiddenOperation'))
      expect(view.find('[data-testid="retry-list"]').exists()).toBe(false)
      expect(view.text()).not.toContain('suite-bpc')
    })
  })

  describe('4043 应用不存在与 4044 授权不存在', () => {
    it('4043：详情、应用侧授权列表与开通提交均停留当前页并显示稳定提示与返回入口', async () => {
      vi.mocked(fetchApp).mockRejectedValue(apiError(4043, 404, '服务端原始不存在信息'))
      vi.mocked(fetchAppTenantGrants).mockRejectedValue(apiError(4043, 404))
      let view = await mountDetail()
      expect(view.text()).toContain(t('app.errors.notFound'))
      expect(view.text()).toContain(t('app.detail.notFoundTitle'))
      expect(view.find('[data-testid="back-from-not-found"]').exists()).toBe(true)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)
      expect(view.text()).not.toContain('服务端原始不存在信息')

      vi.mocked(fetchApp).mockResolvedValue(appDetail)
      vi.mocked(fetchAppTenantGrants).mockRejectedValue(apiError(4043, 404))
      view = await mountDetail()
      expect(view.text()).toContain(t('app.detail.notFoundTitle'))
      expect(view.find('[data-testid="back-from-not-found"]').exists()).toBe(true)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(false)

      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData())
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4043, 404))
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      const dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.appNotFound'))
      expect(view.text()).toContain(t('grant.errors.appNotFound'))
      expect(view.find('[data-testid="back-to-list"]').exists()).toBe(true)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(true)
      expect(successMessages()).toHaveLength(0)
    })

    it('4044：停用授权提示授权不存在、不伪显示成功并刷新列表', async () => {
      vi.mocked(disableAppGrant).mockRejectedValue(apiError(4044, 404, '服务端原始不存在信息'))
      let view = await mountDetail()
      await view.get('[data-testid="disable-9001"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.grantNotFound'))
      expect(view.text()).not.toContain('服务端原始不存在信息')
      expect(successMessages()).toHaveLength(0)
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
      expect(view.find('[data-testid="disable-9001"]').exists()).toBe(true)

      vi.mocked(disableAppGrant).mockRejectedValue(apiError(4044, 404))
      view = await mountDrawer()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.grantNotFound'))
      expect(successMessages()).toHaveLength(0)
      expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)
      expect(view.find('[data-testid="drawer-disable-9001"]').exists()).toBe(true)
    })
  })

  describe('4095 编码冲突与 4096/4097 主数据停用', () => {
    it('4095：新建应用保留原输入且不自动改名', async () => {
      vi.mocked(createApp).mockRejectedValue(apiError(4095, 409))
      const view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台', '集团预算应用')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()

      const dialog = view.findComponent(AppFormDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('app.errors.codeConflict'))
      expect(dialog.props('fieldErrors')).toEqual({ code: t('app.errors.codeConflict') })
      expect(view.text()).toContain(t('app.errors.codeConflict'))
      expect(inputValue(view, 'app-code')).toBe('suite-bpc')
      expect(inputValue(view, 'app-name')).toBe('BPC 预算平台')
      expect(inputValue(view, 'app-remark')).toBe('集团预算应用')
      expect(createApp).toHaveBeenCalledTimes(1)
      expect(createApp).toHaveBeenCalledWith({
        code: 'suite-bpc',
        name: 'BPC 预算平台',
        remark: '集团预算应用'
      })
    })

    it('4096 与 4097 文案不同：开通与恢复分别提示租户已停用、应用已停用并保留已选对象', async () => {
      expect(t('grant.errors.tenantDisabled')).not.toBe(t('grant.errors.appDisabled'))

      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4096, 409))
      let view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      let dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.tenantDisabled'))
      expect(view.text()).toContain(t('grant.errors.tenantDisabled'))
      expect(view.text()).not.toContain(t('grant.errors.appDisabled'))
      expect(inputValue(view, 'grant-open-select')).toBe('20')
      expect(successMessages()).toHaveLength(0)

      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant)
        .mockRejectedValueOnce(apiError(4096, 409))
        .mockRejectedValueOnce(apiError(4097, 409))
      view = await mountDetail()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.tenantDisabled'))
      expect(view.text()).not.toContain(t('grant.errors.appDisabled'))
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.appDisabled'))
      expect(view.text()).not.toContain(t('grant.errors.tenantDisabled'))
      expect(successMessages()).toHaveLength(0)

      vi.mocked(fetchApps).mockResolvedValue(appListData([otherApp]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4097, 409))
      view = await mountDrawer()
      await openDrawerGrantDialog(view)
      await selectGrantOption(view, '30')
      await confirmGrantOpen(view)
      dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.appDisabled'))
      expect(view.text()).toContain(t('grant.errors.appDisabled'))
      expect(view.text()).not.toContain(t('grant.errors.tenantDisabled'))
      expect(inputValue(view, 'grant-open-select')).toBe('30')
      expect(successMessages()).toHaveLength(0)

      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4096, 409))
      view = await mountDrawer()
      await view.get('[data-testid="drawer-restore-9002"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.tenantDisabled'))
      expect(view.text()).not.toContain(t('grant.errors.appDisabled'))
      expect(successMessages()).toHaveLength(0)
    })
  })

  describe('幂等 outcome=unchanged', () => {
    it('unchanged：提示已启用无需变更，不声称开通或恢复', async () => {
      vi.mocked(enableAppGrant).mockResolvedValue({ ...enabledGrant, outcome: 'unchanged' })
      let view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      expect(view.findComponent(AppGrantOpenDialog).props('visible')).toBe(false)
      expect(successMessages()).toEqual([t('grant.outcome.unchanged')])
      expect(successMessages()).not.toContain(t('grant.outcome.created'))
      expect(successMessages()).not.toContain(t('grant.outcome.restored'))
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)

      clearCalls()
      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant).mockResolvedValue({
        ...disabledGrant,
        status: 'enabled',
        outcome: 'unchanged'
      })
      view = await mountDetail()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(successMessages()).toEqual([t('grant.outcome.unchanged')])
      expect(successMessages()).not.toContain(t('grant.outcome.restored'))
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)

      clearCalls()
      vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant).mockResolvedValue({
        ...disabledGrant,
        status: 'enabled',
        outcome: 'unchanged'
      })
      view = await mountDrawer()
      await view.get('[data-testid="drawer-restore-9002"]').trigger('click')
      await flushPromises()
      expect(successMessages()).toEqual([t('grant.outcome.unchanged')])
      expect(successMessages()).not.toContain(t('grant.outcome.restored'))
      expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)
    })
  })

  describe('4000 字段错误与 4290 限流', () => {
    it('4000：新建应用与两侧开通授权定位字段、保留输入且不关闭表单或对话框', async () => {
      vi.mocked(createApp).mockRejectedValue(
        apiError(4000, 400, 'bad request', { code: ['invalid'], remark: ['too long'] })
      )
      let view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台', '集团预算应用')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      let formDialog = view.findComponent(AppFormDialog)
      expect(formDialog.props('visible')).toBe(true)
      expect(formDialog.props('errorMessage')).toBe(t('app.errors.invalidRequest'))
      expect(formDialog.props('fieldErrors')).toEqual({
        code: t('app.validation.codePattern'),
        remark: t('app.validation.remarkLength')
      })
      expect(inputValue(view, 'app-code')).toBe('suite-bpc')
      expect(inputValue(view, 'app-remark')).toBe('集团预算应用')

      vi.mocked(enableAppGrant).mockRejectedValue(
        apiError(4000, 400, 'bad request', { tenantId: ['invalid'] })
      )
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      let grantDialog = view.findComponent(AppGrantOpenDialog)
      expect(grantDialog.props('visible')).toBe(true)
      expect(grantDialog.props('errorMessage')).toBe(t('grant.errors.invalidRequest'))
      expect(grantDialog.props('fieldError')).toBe(t('grant.validation.tenantRequired'))
      expect(view.text()).toContain(t('grant.validation.tenantRequired'))
      expect(inputValue(view, 'grant-open-select')).toBe('20')
      expect(successMessages()).toHaveLength(0)

      vi.mocked(fetchApps).mockResolvedValue(appListData([otherApp]))
      vi.mocked(enableAppGrant).mockRejectedValue(
        apiError(4000, 400, 'bad request', { appId: ['invalid'] })
      )
      view = await mountDrawer()
      await openDrawerGrantDialog(view)
      await selectGrantOption(view, '30')
      await confirmGrantOpen(view)
      grantDialog = view.findComponent(AppGrantOpenDialog)
      expect(grantDialog.props('visible')).toBe(true)
      expect(grantDialog.props('errorMessage')).toBe(t('grant.errors.invalidRequest'))
      expect(grantDialog.props('fieldError')).toBe(t('grant.validation.appRequired'))
      expect(view.text()).toContain(t('grant.validation.appRequired'))
      expect(inputValue(view, 'grant-open-select')).toBe('30')
      expect(successMessages()).toHaveLength(0)
    })

    it('4290：新建应用提示限流、保留输入且不自动重试', async () => {
      vi.mocked(createApp).mockRejectedValue(apiError(4290, 429, '服务端原始限流信息'))
      const view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台', '集团预算应用')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()

      const dialog = view.findComponent(AppFormDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('app.errors.rateLimited'))
      expect(dialog.props('fieldErrors')).toEqual({})
      expect(inputValue(view, 'app-code')).toBe('suite-bpc')
      expect(inputValue(view, 'app-name')).toBe('BPC 预算平台')
      expect(inputValue(view, 'app-remark')).toBe('集团预算应用')
      expect(view.text()).not.toContain('服务端原始限流信息')
      expect(createApp).toHaveBeenCalledTimes(1)
    })

    it('4290：应用启停、开通、恢复与停用提示限流、不自动重试且保留已选对象', async () => {
      vi.mocked(setAppStatus).mockRejectedValue(apiError(4290, 429))
      let view = await mountDetail()
      await view.get('[data-testid="toggle-app-status"]').trigger('click')
      await flushPromises()
      expect(setAppStatus).toHaveBeenCalledTimes(1)
      expect(view.text()).toContain(t('app.errors.rateLimited'))
      expect(view.find('[data-testid="retry-operation"]').exists()).toBe(false)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(true)
      expect(view.get('[data-testid="toggle-app-status"]').attributes('disabled')).toBeUndefined()

      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4290, 429))
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      let dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.rateLimited'))
      expect(dialog.props('retryable')).toBe(false)
      expect(inputValue(view, 'grant-open-select')).toBe('20')
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      expect(successMessages()).toHaveLength(0)

      clearCalls()
      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(4290, 429))
      view = await mountDetail()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      expect(view.text()).toContain(t('grant.errors.rateLimited'))
      expect(view.find('[data-testid="retry-operation"]').exists()).toBe(false)
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(1)

      clearCalls()
      vi.mocked(disableAppGrant).mockRejectedValue(apiError(4290, 429))
      view = await mountDrawer()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()
      expect(disableAppGrant).toHaveBeenCalledTimes(1)
      expect(view.text()).toContain(t('grant.errors.rateLimited'))
      expect(view.find('[data-testid="drawer-retry-operation"]').exists()).toBe(false)
      expect(fetchTenantAppGrants).toHaveBeenCalledTimes(1)
      expect(successMessages()).toHaveLength(0)
    })
  })

  describe('网络异常与未知错误（含 5000）', () => {
    it('网络异常：读取失败可重试恢复，写入失败保留输入与已选对象且不自动重试', async () => {
      vi.mocked(fetchApp).mockRejectedValueOnce(apiError(-1)).mockResolvedValueOnce(appDetail)
      let view = await mountDetail()
      expect(view.text()).toContain(t('app.errors.network'))
      expect(view.find('[data-testid="retry-detail"]').exists()).toBe(true)
      await view.get('[data-testid="retry-detail"]').trigger('click')
      await flushPromises()
      expect(fetchApp).toHaveBeenCalledTimes(2)
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(true)

      vi.mocked(fetchAppTenantGrants)
        .mockRejectedValueOnce(apiError(-1))
        .mockResolvedValueOnce(grantData())
      view = await mountDetail()
      expect(view.find('[data-testid="app-descriptions"]').exists()).toBe(true)
      expect(view.text()).toContain(t('grant.errors.network'))
      expect(view.find('[data-testid="retry-grants"]').exists()).toBe(true)
      await view.get('[data-testid="retry-grants"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain('9001')

      vi.mocked(enableAppGrant).mockRejectedValue(apiError(-1))
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      let dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('visible')).toBe(true)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.network'))
      expect(dialog.props('retryable')).toBe(true)
      expect(inputValue(view, 'grant-open-select')).toBe('20')
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      await view.get('[data-testid="retry-grant-open"]').trigger('click')
      await flushPromises()
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      expect(fetchTenants).toHaveBeenCalledTimes(2)

      clearCalls()
      vi.mocked(fetchTenantAppGrants)
        .mockRejectedValueOnce(apiError(-1))
        .mockResolvedValueOnce(grantData())
      view = await mountDrawer()
      expect(view.text()).toContain(t('grant.errors.network'))
      expect(view.find('[data-testid="drawer-retry-list"]').exists()).toBe(true)
      await view.get('[data-testid="drawer-retry-list"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain('9001')

      vi.mocked(fetchApps).mockResolvedValue(appListData([otherApp]))
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(-1))
      view = await mountDrawer()
      await openDrawerGrantDialog(view)
      await selectGrantOption(view, '30')
      await confirmGrantOpen(view)
      dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('errorMessage')).toBe(t('grant.errors.network'))
      expect(dialog.props('retryable')).toBe(true)
      expect(inputValue(view, 'grant-open-select')).toBe('30')
      expect(enableAppGrant).toHaveBeenCalledTimes(1)

      vi.mocked(createApp).mockRejectedValue(apiError(-1))
      view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      const formDialog = view.findComponent(AppFormDialog)
      expect(formDialog.props('visible')).toBe(true)
      expect(formDialog.props('errorMessage')).toBe(t('app.errors.network'))
      expect(inputValue(view, 'app-code')).toBe('suite-bpc')
      expect(inputValue(view, 'app-name')).toBe('BPC 预算平台')
      expect(createApp).toHaveBeenCalledTimes(1)
    })

    it('未知错误含 5000：通用可重试提示，不展示原始错误与内部细节，不自动重试', async () => {
      vi.mocked(fetchApps).mockRejectedValueOnce(
        apiError(5000, 500, 'SQL syntax error at /src/server/app.js stack')
      )
      let view = await mountList()
      expect(view.text()).toContain(t('app.errors.unknown'))
      expect(view.text()).not.toContain('SQL syntax error')
      expect(view.text()).not.toContain('/src/server/app.js')
      expect(view.find('[data-testid="retry-list"]').exists()).toBe(true)
      expect(fetchApps).toHaveBeenCalledTimes(1)
      await view.get('[data-testid="retry-list"]').trigger('click')
      await flushPromises()
      expect(fetchApps).toHaveBeenCalledTimes(2)
      expect(view.text()).toContain('suite-bpc')

      vi.mocked(fetchApp).mockRejectedValue(apiError(5000, 500, 'SQL detail error'))
      view = await mountDetail()
      expect(view.text()).toContain(t('app.errors.readUnknown'))
      expect(view.text()).not.toContain('SQL detail error')
      expect(view.find('[data-testid="retry-detail"]').exists()).toBe(true)

      vi.mocked(createApp).mockRejectedValue(apiError(5000, 500, 'SQL create error'))
      view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      let formDialog = view.findComponent(AppFormDialog)
      expect(formDialog.props('visible')).toBe(true)
      expect(formDialog.props('errorMessage')).toBe(t('app.errors.operationUnknown'))
      expect(inputValue(view, 'app-code')).toBe('suite-bpc')
      expect(view.text()).not.toContain('SQL create error')
      expect(createApp).toHaveBeenCalledTimes(1)

      vi.mocked(disableAppGrant).mockRejectedValue(apiError(5000, 500, 'SQL disable error'))
      view = await mountDrawer()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()
      expect(view.text()).toContain(t('grant.errors.operationUnknown'))
      expect(view.text()).not.toContain('SQL disable error')
      expect(view.find('[data-testid="drawer-retry-operation"]').exists()).toBe(true)
      expect(disableAppGrant).toHaveBeenCalledTimes(1)
      await view.get('[data-testid="drawer-retry-operation"]').trigger('click')
      await flushPromises()
      expect(disableAppGrant).toHaveBeenCalledTimes(2)

      vi.mocked(fetchApp).mockResolvedValue(appDetail)
      vi.mocked(enableAppGrant).mockRejectedValue(apiError(5000, 500, 'SQL enable error'))
      view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await confirmGrantOpen(view)
      const grantDialog = view.findComponent(AppGrantOpenDialog)
      expect(grantDialog.props('visible')).toBe(true)
      expect(grantDialog.props('errorMessage')).toBe(t('grant.errors.operationUnknown'))
      expect(grantDialog.props('retryable')).toBe(true)
      expect(inputValue(view, 'grant-open-select')).toBe('20')
      expect(view.text()).not.toContain('SQL enable error')
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
    })
  })

  describe('提交中', () => {
    it('新建应用提交中：loading 且禁用重复提交与关闭，成功后提示并刷新列表', async () => {
      const pending = deferred<App>()
      vi.mocked(createApp).mockReturnValue(pending.promise)
      const view = await mountList()
      await view.get('[data-testid="open-create"]').trigger('click')
      await flushPromises()
      await fillAppForm(view, 'suite-bpc', 'BPC 预算平台')
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()

      const dialog = view.findComponent(AppFormDialog)
      expect(dialog.props('submitting')).toBe(true)
      expect(createApp).toHaveBeenCalledTimes(1)
      expect(view.get('[data-testid="confirm-app"]').attributes('disabled')).toBeDefined()
      await view.get('[data-testid="confirm-app"]').trigger('click')
      await flushPromises()
      expect(createApp).toHaveBeenCalledTimes(1)

      pending.resolve(appDetail)
      await flushPromises()
      expect(dialog.props('visible')).toBe(false)
      expect(successMessages()).toEqual([t('app.list.created')])
      expect(fetchApps).toHaveBeenCalledTimes(2)
    })

    it('开通授权提交中：loading 且禁用确认、选择与关闭，成功后提示并刷新授权列表', async () => {
      const pending = deferred<AppGrant>()
      vi.mocked(enableAppGrant).mockReturnValue(pending.promise)
      const view = await mountDetail()
      await openDetailGrantDialog(view)
      await selectGrantOption(view, '20')
      await view.get('[data-testid="confirm-grant-open"]').trigger('click')
      await flushPromises()

      const dialog = view.findComponent(AppGrantOpenDialog)
      expect(dialog.props('submitting')).toBe(true)
      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      expect(view.get('[data-testid="confirm-grant-open"]').attributes('disabled')).toBeDefined()
      expect(view.get('[data-testid="grant-open-select"]').attributes('disabled')).toBeDefined()
      await view.get('[data-testid="confirm-grant-open"]').trigger('click')
      await flushPromises()
      expect(enableAppGrant).toHaveBeenCalledTimes(1)

      pending.resolve({ ...enabledGrant, outcome: 'created' })
      await flushPromises()
      expect(dialog.props('visible')).toBe(false)
      expect(successMessages()).toEqual([t('grant.outcome.created')])
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
    })

    it('恢复授权提交中：loading 且防重复点击、禁用其他写操作，成功后提示并刷新', async () => {
      vi.mocked(fetchAppTenantGrants).mockResolvedValue(grantData([disabledGrant]))
      const pending = deferred<AppGrant>()
      vi.mocked(enableAppGrant).mockReturnValue(pending.promise)
      const view = await mountDetail()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()

      expect(enableAppGrant).toHaveBeenCalledTimes(1)
      expect(view.get('[data-testid="restore-9002"]').attributes('disabled')).toBeDefined()
      expect(view.get('[data-testid="toggle-app-status"]').attributes('disabled')).toBeDefined()
      await view.get('[data-testid="restore-9002"]').trigger('click')
      await flushPromises()
      expect(enableAppGrant).toHaveBeenCalledTimes(1)

      pending.resolve({ ...disabledGrant, status: 'enabled', outcome: 'restored' })
      await flushPromises()
      expect(successMessages()).toEqual([t('grant.outcome.restored')])
      expect(fetchAppTenantGrants).toHaveBeenCalledTimes(2)
    })

    it('停用授权提交中：loading 且防重复点击，成功后提示并刷新', async () => {
      const pending = deferred<AppGrant>()
      vi.mocked(disableAppGrant).mockReturnValue(pending.promise)
      const view = await mountDrawer()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()

      expect(disableAppGrant).toHaveBeenCalledTimes(1)
      expect(view.get('[data-testid="drawer-disable-9001"]').attributes('disabled')).toBeDefined()
      await view.get('[data-testid="drawer-disable-9001"]').trigger('click')
      await flushPromises()
      expect(disableAppGrant).toHaveBeenCalledTimes(1)

      pending.resolve({ ...enabledGrant, status: 'disabled', currentEffective: false })
      await flushPromises()
      expect(successMessages()).toEqual([t('grant.action.disableSuccess')])
      expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)
    })
  })
})
