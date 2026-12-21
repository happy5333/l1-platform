import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { getCurrentSession } from '../src/api/auth'
import {
  fetchGroup,
  fetchGroups,
  fetchGroupTenants,
  setGroupStatus,
  updateGroup
} from '../src/api/groups'
import { ApiRequestError, setUnauthorizedHandler } from '../src/api/http'
import { t } from '../src/i18n'
import AdminLayout from '../src/layouts/AdminLayout.vue'
import { createAppRouter } from '../src/router'
import { useAuthStore } from '../src/stores/auth'
import type {
  Group,
  GroupListItem,
  GroupTenantItem,
  GroupTenantListData,
  GroupTenantListQuery
} from '../src/types/group'
import { resolveSafeRedirect } from '../src/utils/redirect'
import GroupDetailView from '../src/views/GroupDetailView.vue'
import GroupListView from '../src/views/GroupListView.vue'

vi.mock('../src/api/auth', () => ({
  createSession: vi.fn(),
  getCurrentSession: vi.fn(),
  deleteCurrentSession: vi.fn()
}))

vi.mock('../src/api/groups', () => ({
  createGroup: vi.fn(),
  fetchGroup: vi.fn(),
  fetchGroups: vi.fn(),
  fetchGroupTenants: vi.fn(),
  setGroupStatus: vi.fn(),
  updateGroup: vi.fn()
}))

const group: Group = {
  id: '10',
  code: 'grp-acme',
  name: 'ACME 集团',
  status: 'enabled',
  remark: '集团备注',
  tenantCount: 2,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T09:30:00.000Z'
}

const groupListItem: GroupListItem = {
  id: group.id,
  code: group.code,
  name: group.name,
  status: group.status,
  tenantCount: group.tenantCount,
  createdAt: group.createdAt,
  updatedAt: group.updatedAt
}

const tenants: GroupTenantItem[] = [
  {
    id: '20',
    code: 'acme',
    name: 'ACME',
    status: 'enabled'
  },
  {
    id: '21',
    code: 'disabled-tenant',
    name: '停用租户',
    status: 'disabled'
  }
]

const pageComponent = { template: '<div />' }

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

function tenantData(
  items: GroupTenantItem[] = tenants,
  page = 1,
  total = 2,
  pageSize = 20
): GroupTenantListData {
  return { items, page, pageSize, total }
}

describe('GroupDetailView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(getCurrentSession).mockReset()
    vi.mocked(fetchGroup).mockReset().mockResolvedValue(group)
    vi.mocked(setGroupStatus).mockReset()
    vi.mocked(updateGroup).mockReset()
    vi.mocked(fetchGroups).mockReset().mockResolvedValue({
      items: [groupListItem],
      page: 1,
      pageSize: 20,
      total: 1
    })
    vi.mocked(fetchGroupTenants).mockReset().mockImplementation(async (_id: string, query: GroupTenantListQuery) =>
      tenantData(tenants, query.page, 2, query.pageSize)
    )
    vi.spyOn(ElMessageBox, 'confirm').mockReset().mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success').mockReset().mockImplementation(() => ({ close: vi.fn() }) as never)
    setActivePinia(createPinia())
  })

  afterEach(() => {
    setUnauthorizedHandler(null)
  })

  async function mountDetail(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/groups', name: 'group-list', component: pageComponent },
        { path: '/groups/:id', name: 'group-detail', component: GroupDetailView },
        { path: '/tenants', name: 'tenant-list', component: pageComponent },
        { path: '/tenants/:id', name: 'tenant-detail', component: pageComponent }
      ]
    })
    await router.push({ name: 'group-detail', params: { id: group.id }, query })
    await router.isReady()
    wrapper = mount(GroupDetailView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub }
      }
    })
    await flushPromises()
    return wrapper
  }

  it('渲染详情、管理入口和只读清单，并保留集团列表返回查询', async () => {
    const backQuery = { keyword: 'grp', page: '2', pageSize: '20', status: 'enabled' }
    await mountDetail(backQuery)

    expect(fetchGroup).toHaveBeenCalledWith(group.id)
    expect(fetchGroupTenants).toHaveBeenCalledWith(group.id, {
      page: 1,
      pageSize: 20,
      status: 'all'
    })
    expect(wrapper.text()).toContain(group.code)
    expect(wrapper.text()).toContain(group.name)
    expect(wrapper.text()).toContain(group.remark)
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.get('[data-testid="group-tenant-count"]').text()).toBe('2')
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(group.tenantCount)
    expect(wrapper.text()).toContain(
      new Date(group.createdAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.text()).toContain(
      new Date(group.updatedAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.findAll('th').map((heading) => heading.text())).toEqual([
      'ID',
      '租户编码',
      '租户名称',
      '状态',
      '操作'
    ])
    expect(wrapper.text()).toContain('acme')
    expect(wrapper.find('[data-testid="edit-group"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="toggle-group-status"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="view-group-tenants"]').attributes('href')).toBe(
      '/tenants?group=10'
    )
    expect(wrapper.findComponent(RouterLink).props('to')).toEqual({
      name: 'group-list',
      query: backQuery
    })
    wrapper.unmount()
  })

  it('翻页后切换状态重置第 1 页，筛选 total 不改写详情 tenantCount', async () => {
    vi.mocked(fetchGroupTenants).mockImplementation(async (_id: string, query: GroupTenantListQuery) => {
      const filtered = query.status === 'all' ? tenants : tenants.slice(0, 1)
      return tenantData(
        query.page === 1 ? filtered : [],
        query.page,
        query.status === 'all' ? 2 : 1,
        query.pageSize
      )
    })
    await mountDetail()

    wrapper.getComponent(ElPagination).vm.$emit('current-change', 3)
    await flushPromises()
    expect(fetchGroupTenants).toHaveBeenLastCalledWith(group.id, {
      page: 3,
      pageSize: 20,
      status: 'all'
    })

    await wrapper.get('[data-testid="tenant-status-filter"]').setValue('enabled')
    await flushPromises()
    expect(fetchGroupTenants).toHaveBeenLastCalledWith(group.id, {
      page: 1,
      pageSize: 20,
      status: 'enabled'
    })
    expect(wrapper.getComponent(ElPagination).props('currentPage')).toBe(1)
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(1)
    expect(wrapper.get('[data-testid="group-tenant-count"]').text()).toBe('2')

    wrapper.getComponent(ElPagination).vm.$emit('size-change', 50)
    await flushPromises()
    expect(fetchGroupTenants).toHaveBeenLastCalledWith(group.id, {
      page: 1,
      pageSize: 50,
      status: 'enabled'
    })
    wrapper.unmount()
  })

  it('无归属与筛选无匹配使用不同空态文案', async () => {
    vi.mocked(fetchGroup).mockResolvedValue({ ...group, tenantCount: 0 })
    vi.mocked(fetchGroupTenants).mockResolvedValue(tenantData([], 1, 0))
    await mountDetail()
    expect(wrapper.get('.group-tenants-empty').text()).toContain('该集团当前无归属租户')
    expect(wrapper.get('.group-tenants-empty').text()).not.toContain('当前筛选条件下无匹配租户')

    vi.mocked(fetchGroup).mockResolvedValue(group)
    await wrapper.get('[data-testid="tenant-status-filter"]').setValue('enabled')
    await flushPromises()
    expect(wrapper.get('.group-tenants-empty').text()).toContain('当前筛选条件下无匹配租户')
    expect(wrapper.get('.group-tenants-empty').text()).not.toContain('该集团当前无归属租户')
    expect(t('group.tenants.emptyNoData')).not.toBe(t('group.tenants.emptyNoMatch'))
    wrapper.unmount()
  })

  it('4042 只展示集团不存在与返回入口，不渲染其他集团数据', async () => {
    const error = new ApiRequestError('服务端原始不存在信息', 4042, 404)
    vi.mocked(fetchGroup).mockRejectedValue(error)
    vi.mocked(fetchGroupTenants).mockRejectedValue(error)
    await mountDetail({ keyword: 'grp', page: '2' })

    expect(wrapper.text()).toContain('集团不存在')
    expect(wrapper.text()).not.toContain(group.code)
    expect(wrapper.find('[data-testid="group-descriptions"]').exists()).toBe(false)
    await wrapper.get('[data-testid="back-to-list"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-list'))
    expect(router.currentRoute.value.query).toEqual({ keyword: 'grp', page: '2' })
    wrapper.unmount()
  })

  it('旗下租户行跳转到对应租户详情', async () => {
    await mountDetail()
    const link = wrapper.get('[data-testid="tenant-detail-20"]')
    expect(link.attributes('href')).toBe('/tenants/20')

    await link.trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tenants/20'))
    wrapper.unmount()
  })

  it('查看该集团租户跳转到带集团筛选的租户列表', async () => {
    await mountDetail()
    await wrapper.get('[data-testid="view-group-tenants"]').trigger('click')

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'))
    expect(router.currentRoute.value.query).toEqual({ group: group.id })
    wrapper.unmount()
  })

  it('详情网络错误隐藏原始内容并可重试恢复', async () => {
    vi.mocked(fetchGroup)
      .mockRejectedValueOnce(new ApiRequestError('SQL 与内部路径', -1))
      .mockResolvedValueOnce(group)
    await mountDetail()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.text()).not.toContain('SQL 与内部路径')
    expect(wrapper.text()).not.toContain(group.code)
    await wrapper.get('[data-testid="retry-detail"]').trigger('click')
    await flushPromises()
    expect(fetchGroup).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain(group.code)
    wrapper.unmount()
  })

  it('旗下清单失败保留集团详情，重试后恢复清单', async () => {
    vi.mocked(fetchGroupTenants)
      .mockRejectedValueOnce(new ApiRequestError('网络连接失败', -1))
      .mockResolvedValueOnce(tenantData())
    await mountDetail()

    expect(wrapper.text()).toContain(group.code)
    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    await wrapper.get('[data-testid="retry-tenants"]').trigger('click')
    await flushPromises()
    expect(fetchGroupTenants).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('acme')
    wrapper.unmount()
  })

  it.each([
    { code: 4010, status: 401, message: '' },
    { code: 4030, status: 403, message: '无权访问集团数据' }
  ])('code=$code 清空已渲染集团及租户数据', async ({ code, status, message }) => {
    vi.mocked(fetchGroup)
      .mockResolvedValueOnce(group)
      .mockRejectedValueOnce(new ApiRequestError('原始权限错误', code, status))
    await mountDetail()
    expect(wrapper.text()).toContain(group.code)

    await wrapper.get('[data-testid="tenant-status-filter"]').setValue('disabled')
    await flushPromises()
    expect(wrapper.text()).not.toContain(group.code)
    expect(wrapper.find('[data-testid="group-tenants-table"]').exists()).toBe(false)
    if (message) expect(wrapper.text()).toContain(message)
    expect(wrapper.find('[data-testid="retry-detail"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('编辑成功后同步刷新集团详情与旗下清单', async () => {
    const updated = { ...group, name: '更新后的集团', tenantCount: 3 }
    vi.mocked(fetchGroup)
      .mockResolvedValueOnce(group)
      .mockResolvedValueOnce(group)
      .mockResolvedValueOnce(updated)
    vi.mocked(fetchGroupTenants)
      .mockResolvedValueOnce(tenantData())
      .mockResolvedValueOnce(tenantData(tenants, 1, 3))
    vi.mocked(updateGroup).mockResolvedValue(updated)
    await mountDetail()

    await wrapper.get('[data-testid="edit-group"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="group-name"]').setValue(updated.name)
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(updateGroup).toHaveBeenCalledWith(group.id, { name: updated.name, remark: group.remark })
    expect(fetchGroup).toHaveBeenCalledTimes(3)
    expect(fetchGroupTenants).toHaveBeenCalledTimes(2)
    expect(wrapper.get('h1').text()).toBe(updated.name)
    expect(wrapper.get('[data-testid="group-tenant-count"]').text()).toBe('3')
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(3)
    wrapper.unmount()
  })

  it('停用确认使用详情权威数量，成功后同步刷新详情与清单', async () => {
    const authoritative = { ...group, tenantCount: 4 }
    const disabled = { ...authoritative, status: 'disabled' as const }
    vi.mocked(fetchGroup)
      .mockResolvedValueOnce(group)
      .mockResolvedValueOnce(authoritative)
      .mockResolvedValueOnce(disabled)
    vi.mocked(fetchGroupTenants)
      .mockResolvedValueOnce(tenantData())
      .mockResolvedValueOnce(tenantData(tenants, 1, 4))
    vi.mocked(setGroupStatus).mockResolvedValue(disabled)
    await mountDetail()

    await wrapper.get('[data-testid="toggle-group-status"]').trigger('click')
    await flushPromises()

    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('当前所属租户数量：4')
    expect(setGroupStatus).toHaveBeenCalledWith(group.id, 'disabled')
    expect(fetchGroupTenants).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="group-tenant-count"]').text()).toBe('4')
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(4)
    expect(wrapper.get('[data-testid="toggle-group-status"]').text()).toContain('启用')
    wrapper.unmount()
  })

  it('启用成功后同样刷新详情与清单', async () => {
    const disabled = { ...group, status: 'disabled' as const }
    vi.mocked(fetchGroup).mockResolvedValue(disabled)
    vi.mocked(setGroupStatus).mockResolvedValue(group)
    await mountDetail()

    await wrapper.get('[data-testid="toggle-group-status"]').trigger('click')
    await flushPromises()

    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(setGroupStatus).toHaveBeenCalledWith(group.id, 'enabled')
    expect(fetchGroupTenants).toHaveBeenCalledTimes(2)
    expect(ElMessage.success).toHaveBeenCalledWith('集团已启用')
    wrapper.unmount()
  })

  it('4093 回读最新详情数量并保持集团启用状态', async () => {
    vi.mocked(fetchGroup)
      .mockResolvedValueOnce(group)
      .mockResolvedValueOnce({ ...group, tenantCount: 5 })
      .mockResolvedValueOnce({ ...group, tenantCount: 6 })
    vi.mocked(setGroupStatus).mockRejectedValue(
      new ApiRequestError('服务端原始冲突', 4093, 409)
    )
    await mountDetail()

    await wrapper.get('[data-testid="toggle-group-status"]').trigger('click')
    await flushPromises()

    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('当前所属租户数量：5')
    expect(wrapper.get('[data-testid="group-tenant-count"]').text()).toBe('6')
    expect(wrapper.text()).toContain('集团下仍有租户，请先解除归属')
    expect(wrapper.text()).toContain('当前所属租户数量：6')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('列表行、详情、停用确认与清单 total 在归属增删同轮刷新后保持一致', async () => {
    const memberIds = ['20', '21']
    vi.mocked(fetchGroups).mockImplementation(async (query) => ({
      items: [{ ...groupListItem, tenantCount: memberIds.length }],
      page: query.page,
      pageSize: query.pageSize,
      total: 1
    }))
    vi.mocked(fetchGroup).mockImplementation(async () => ({
      ...group,
      tenantCount: memberIds.length
    }))
    vi.mocked(fetchGroupTenants).mockImplementation(
      async (_id: string, query: GroupTenantListQuery) => {
        const items: GroupTenantItem[] = memberIds.map((id) => ({
          id,
          code: `tenant-${id}`,
          name: `租户 ${id}`,
          status: 'enabled'
        }))
        return tenantData(items, query.page, memberIds.length, query.pageSize)
      }
    )
    vi.mocked(ElMessageBox.confirm).mockRejectedValue(new Error('取消停用'))

    const listRouter = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/groups', name: 'group-list', component: GroupListView }]
    })
    await listRouter.push({ name: 'group-list' })
    await listRouter.isReady()
    const listWrapper = mount(GroupListView, {
      global: {
        plugins: [listRouter],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })

    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/groups', name: 'group-list', component: pageComponent },
        { path: '/groups/:id', name: 'group-detail', component: GroupDetailView },
        { path: '/tenants', name: 'tenant-list', component: pageComponent },
        { path: '/tenants/:id', name: 'tenant-detail', component: pageComponent }
      ]
    })
    await router.push({ name: 'group-detail', params: { id: group.id } })
    await router.isReady()
    const detailWrapper = mount(GroupDetailView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub }
      }
    })
    await flushPromises()

    async function assertSameAuthoritativeCount(refresh: boolean): Promise<void> {
      if (refresh) {
        await Promise.all([
          listWrapper.get('[data-testid="search-button"]').trigger('click'),
          detailWrapper.get('[data-testid="tenant-status-filter"]').setValue('all')
        ])
        await flushPromises()
      }

      await listWrapper.get(`[data-testid="status-${group.id}"]`).trigger('click')
      await flushPromises()

      const expected = String(memberIds.length)
      const confirmCalls = vi.mocked(ElMessageBox.confirm).mock.calls
      const confirmMessage = confirmCalls[confirmCalls.length - 1]?.[0]
      const confirmCount = typeof confirmMessage === 'string'
        ? confirmMessage.match(/当前所属租户数量：(\d+)/)?.[1]
        : undefined
      expect({
        listRow: listWrapper.get(`[data-testid="tenant-count-${group.id}"]`).text(),
        detail: detailWrapper.get('[data-testid="group-tenant-count"]').text(),
        confirmation: confirmCount
      }).toEqual({ listRow: expected, detail: expected, confirmation: expected })
      expect(detailWrapper.getComponent(ElPagination).props('total')).toBe(memberIds.length)
    }

    await assertSameAuthoritativeCount(false)
    memberIds.push('22')
    await assertSameAuthoritativeCount(true)
    memberIds.splice(0, 2)
    await assertSameAuthoritativeCount(true)

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(3)
    expect(setGroupStatus).not.toHaveBeenCalled()
    listWrapper.unmount()
    detailWrapper.unmount()
  })

  it('4094 使用固定异常文案且不提供重试', async () => {
    vi.mocked(setGroupStatus).mockRejectedValue(
      new ApiRequestError('服务端原始异常', 4094, 409)
    )
    await mountDetail()

    await wrapper.get('[data-testid="toggle-group-status"]').trigger('click')
    await flushPromises()

    expect(setGroupStatus).toHaveBeenCalledWith(group.id, 'disabled')
    expect(wrapper.text()).toContain(group.code)
    expect(wrapper.text()).toContain('数据异常，请联系管理员')
    expect(wrapper.text()).not.toContain('服务端原始异常')
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('集团列表详情入口携带当前筛选分页进入对应详情', async () => {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/groups', name: 'group-list', component: GroupListView },
        { path: '/groups/:id', name: 'group-detail', component: pageComponent }
      ]
    })
    const query = { keyword: 'grp', page: '2', pageSize: '20', status: 'enabled' }
    await router.push({ name: 'group-list', query })
    await router.isReady()
    wrapper = mount(GroupListView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    await flushPromises()

    await wrapper.get(`[data-testid="detail-${group.id}"]`).trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('group-detail'))
    expect(router.currentRoute.value.params.id).toBe(group.id)
    expect(router.currentRoute.value.query).toEqual(query)
    wrapper.unmount()
  })

  it('注册认证懒加载详情路由，安全回跳后归入集团 Tab 且菜单保持高亮', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const appRouter = createAppRouter()
    await appRouter.push('/login')
    await appRouter.isReady()
    const record = appRouter.getRoutes().find((route) => route.name === 'group-detail')
    expect(record?.path).toBe('/groups/:id')
    expect(record?.components?.default).toBeTypeOf('function')

    const fullPath = '/groups/10?keyword=grp&page=2'
    vi.mocked(getCurrentSession).mockRejectedValue(new ApiRequestError('请先登录', 4010, 401))
    await appRouter.push(fullPath)
    expect(appRouter.currentRoute.value.name).toBe('login')
    expect(appRouter.currentRoute.value.query.redirect).toBe(fullPath)
    expect(resolveSafeRedirect(appRouter, appRouter.currentRoute.value.query.redirect)).toBe(fullPath)

    useAuthStore(pinia).admin = { id: '1', account: 'admin' }
    await appRouter.push(fullPath)
    const layout = mount(AdminLayout, {
      global: {
        plugins: [pinia, appRouter],
        stubs: { RouterView: { template: '<div />' } }
      }
    })
    await flushPromises()
    expect(
      layout.findAll('[data-testid="admin-tab"]').map((tab) => tab.attributes('data-tab-key'))
    ).toEqual(['group-list'])
    expect(layout.get('[data-testid="group-nav"]').classes()).toContain('is-active')

    await layout.get('[data-tab-key="group-list"] [role="tab"]').trigger('click')
    await vi.waitFor(() => expect(appRouter.currentRoute.value.name).toBe('group-list'))
    layout.unmount()
  })
})
