import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElFormItem, ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import {
  createTenant,
  fetchTenant,
  fetchTenants,
  replaceTenantGroups,
  setTenantStatus
} from '../src/api/tenants'
import { fetchGroup, fetchGroups } from '../src/api/groups'
import { ApiRequestError } from '../src/api/http'
import TenantListView from '../src/views/TenantListView.vue'
import TenantGroupMembershipDrawer from '../src/components/TenantGroupMembershipDrawer.vue'
import type { Tenant, TenantGroup, TenantListData, TenantListItem } from '../src/types/tenant'
import type { Group, GroupListItem } from '../src/types/group'

vi.mock('../src/api/tenants', () => ({
  fetchTenants: vi.fn(),
  createTenant: vi.fn(),
  fetchTenant: vi.fn(),
  setTenantStatus: vi.fn(),
  replaceTenantGroups: vi.fn()
}))

vi.mock('../src/api/groups', () => ({
  fetchGroup: vi.fn(),
  fetchGroups: vi.fn()
}))

const enabledTenant: TenantListItem = {
  id: '1',
  code: 'acme',
  name: 'ACME',
  status: 'enabled',
  groupCount: 1,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}

const enabledGroup: TenantGroup = {
  id: '10',
  code: 'grp-acme',
  name: 'ACME 集团',
  status: 'enabled'
}
const secondGroup: TenantGroup = {
  id: '12',
  code: 'grp-beta',
  name: 'Beta 集团',
  status: 'enabled'
}
const disabledGroup: TenantGroup = {
  id: '13',
  code: 'grp-old',
  name: '旧集团',
  status: 'disabled'
}
const groupListItems: GroupListItem[] = [enabledGroup, secondGroup, disabledGroup].map((item) => ({
  ...item,
  tenantCount: 0,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}))
const createdTenant: Tenant = { ...enabledTenant, remark: '备注', groups: [enabledGroup] }

const SelectStub = defineComponent({
  name: 'ElSelect',
  props: {
    modelValue: { type: [String, Number, Array], default: 'all' },
    multiple: { type: Boolean, default: false },
    remoteMethod: { type: Function, default: undefined }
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

function listData(items: TenantListItem[] = [enabledTenant], page = 1): TenantListData {
  return { items, page, pageSize: 20, total: items.length }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('TenantListView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchTenants).mockReset().mockResolvedValue(listData())
    vi.mocked(createTenant).mockReset()
    vi.mocked(fetchTenant).mockReset().mockResolvedValue(createdTenant)
    vi.mocked(replaceTenantGroups).mockReset().mockResolvedValue(createdTenant)
    vi.mocked(fetchGroup).mockReset().mockResolvedValue({
      ...groupListItems[0]!,
      remark: ''
    })
    vi.mocked(fetchGroups).mockReset().mockResolvedValue({
      items: groupListItems,
      page: 1,
      pageSize: 20,
      total: groupListItems.length
    })
    vi.mocked(setTenantStatus).mockReset()
    setActivePinia(createPinia())
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }) as never)
  })

  async function mountList(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/tenants', name: 'tenant-list', component: TenantListView },
        { path: '/tenants/:id', name: 'tenant-detail', component: { template: '<div />' } }
      ]
    })
    await router.push({ name: 'tenant-list', query })
    await router.isReady()
    wrapper = mount(TenantListView, {
      global: {
        plugins: [router],
        stubs: { teleport: true, ElSelect: SelectStub, ElOption: OptionStub }
      }
    })
    await flushPromises()
    return wrapper
  }

  async function openFirstMembership() {
    await wrapper.get('[data-testid="membership-1"]').trigger('click')
    await flushPromises()
  }

  function findSelect(testId: string) {
    const select = wrapper.findAllComponents(SelectStub).find(
      (component) => component.attributes('data-testid') === testId
    )
    if (!select) throw new Error(`未找到选择器 ${testId}`)
    return select
  }

  it('展示加载和正常数据状态', async () => {
    const pending = deferred<TenantListData>()
    vi.mocked(fetchTenants).mockReturnValue(pending.promise)
    await mountList()
    expect(wrapper.get('[role="status"]').text()).toContain('正在加载')

    pending.resolve(listData())
    await flushPromises()
    expect(wrapper.text()).toContain('acme')
    expect(wrapper.text()).toContain('ACME')
    expect(wrapper.text()).toContain('已启用')
    wrapper.unmount()
  })

  it('展示空列表和真实分页信息', async () => {
    vi.mocked(fetchTenants).mockResolvedValue(listData([], 9))
    await mountList({ page: '9', keyword: 'none' })

    expect(wrapper.text()).toContain('没有符合筛选条件的租户')
    expect(fetchTenants).toHaveBeenCalledWith({ page: 9, pageSize: 20, keyword: 'none', status: 'all' })
    expect(wrapper.findComponent(ElPagination).props('total')).toBe(0)
    wrapper.unmount()
  })

  it('展示网络错误并允许重试恢复', async () => {
    vi.mocked(fetchTenants)
      .mockRejectedValueOnce(new ApiRequestError('网络连接失败，请检查网络后重试', -1))
      .mockResolvedValueOnce(listData())
    await mountList()
    expect(wrapper.text()).toContain('网络连接失败')

    await wrapper.get('[data-testid="retry-list"]').trigger('click')
    await flushPromises()
    expect(fetchTenants).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('ACME')
    expect(wrapper.text()).not.toContain('网络连接失败')
    wrapper.unmount()
  })

  it('翻页保留筛选查询，详情链接带回列表查询', async () => {
    vi.mocked(fetchTenants).mockImplementation(async (query) => listData([enabledTenant], query.page))
    await mountList({ keyword: ' acme ', status: 'enabled', page: '2', pageSize: '20' })
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled'
    })

    wrapper.findComponent(ElPagination).vm.$emit('current-change', 3)
    await flushPromises()
    expect(router.currentRoute.value.query).toMatchObject({
      keyword: 'acme',
      status: 'enabled',
      page: '3',
      pageSize: '20'
    })
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 3,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled'
    })
    const detailTarget = wrapper.findComponent(RouterLink).props('to')
    expect(detailTarget).toMatchObject({
      name: 'tenant-detail',
      params: { id: '1' },
      query: { keyword: 'acme', status: 'enabled', page: '3', pageSize: '20' }
    })
    wrapper.unmount()
  })

  it('新建对话框校验并 trim 输入，确认期间防重复，成功后刷新列表', async () => {
    const pending = deferred<Tenant>()
    vi.mocked(createTenant).mockReturnValue(pending.promise)
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="create-code"]').setValue('acme-01')
    await wrapper.get('[data-testid="create-name"]').setValue(' ACME ')
    await wrapper.get('[data-testid="create-remark"]').setValue(' 备注 ')
    await wrapper.get('[data-testid="confirm-create"]').trigger('click')
    await vi.waitFor(() => expect(createTenant).toHaveBeenCalledTimes(1))
    await wrapper.get('[data-testid="confirm-create"]').trigger('click')

    expect(createTenant).toHaveBeenCalledWith({ code: 'acme-01', name: 'ACME', remark: '备注', groupIds: [] })
    expect(createTenant).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="confirm-create"]').attributes('disabled')).toBeDefined()

    pending.resolve({ ...createdTenant, code: 'acme-01' })
    await flushPromises()
    await vi.waitFor(() => expect(fetchTenants).toHaveBeenCalledTimes(2))
    expect(ElMessage.success).toHaveBeenCalledWith('租户创建成功')
    wrapper.unmount()
  })

  it('新建失败保留对话框并展示服务端字段错误与编码冲突', async () => {
    vi.mocked(createTenant)
      .mockRejectedValueOnce(
        new ApiRequestError('请求参数错误', 4000, 400, { name: ['名称不能为空'] })
      )
      .mockRejectedValueOnce(new ApiRequestError('租户编码已存在', 4090, 409))
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="create-code"]').setValue('acme')
    await wrapper.get('[data-testid="create-name"]').setValue('ACME')

    await wrapper.get('[data-testid="confirm-create"]').trigger('click')
    await flushPromises()
    const nameField = wrapper.findAllComponents(ElFormItem).find((field) => field.props('prop') === 'name')
    expect(nameField?.props('error')).toBe('名称不能为空')
    expect(wrapper.text()).toContain('新建租户')

    await wrapper.get('[data-testid="confirm-create"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('租户编码已存在')
    expect(createTenant).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('启停需确认，在途操作幂等防重，成功后刷新数据', async () => {
    const pending = deferred<Tenant>()
    vi.mocked(setTenantStatus).mockReturnValue(pending.promise)
    vi.mocked(fetchTenants).mockImplementation(async () => listData())
    await mountList()

    await wrapper.get('[data-testid="status-1"]').trigger('click')
    await vi.waitFor(() => expect(setTenantStatus).toHaveBeenCalledTimes(1))
    await wrapper.get('[data-testid="status-1"]').trigger('click')
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(setTenantStatus).toHaveBeenCalledWith('1', 'disabled')

    pending.resolve({ ...createdTenant, status: 'disabled' })
    await flushPromises()
    expect(fetchTenants).toHaveBeenCalledTimes(2)
    expect(ElMessage.success).toHaveBeenCalledWith('租户已停用')
    wrapper.unmount()
  })

  it('启停失败保留列表并显示可识别错误', async () => {
    vi.mocked(setTenantStatus).mockRejectedValue(new ApiRequestError('服务器内部错误', 5000, 500))
    await mountList()

    await wrapper.get('[data-testid="status-1"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('服务器内部错误')
    expect(wrapper.text()).toContain('ACME')
    expect(fetchTenants).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="status-1"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('所属集团数量列分别渲染真实数字和未归属', async () => {
    const unassignedTenant = { ...enabledTenant, id: '2', code: 'empty', groupCount: 0 }
    vi.mocked(fetchTenants).mockResolvedValue(
      listData([{ ...enabledTenant, groupCount: 2 }, unassignedTenant])
    )
    await mountList()

    expect(wrapper.findAll('th').map((heading) => heading.text())).toContain('所属集团数量')
    expect(wrapper.get('[data-testid="group-count-1"]').text()).toBe('2')
    expect(wrapper.get('[data-testid="group-count-2"]').text()).toBe('未归属')
    wrapper.unmount()
  })

  it('集团三态筛选与关键字状态组合，并在变化时重置第 1 页', async () => {
    vi.mocked(fetchTenants).mockImplementation(async (query) => listData([enabledTenant], query.page))
    await mountList({ keyword: 'acme', status: 'enabled', group: '10', page: '3' })
    expect(fetchGroups).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'all'
    })
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 3,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled',
      group: '10'
    })

    await wrapper.get('[data-testid="group-filter"]').setValue('unassigned')
    await flushPromises()
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled',
      group: 'unassigned'
    })
    expect(router.currentRoute.value.query).toMatchObject({ group: 'unassigned', page: '1' })

    await wrapper.get('[data-testid="group-filter"]').setValue('10')
    await flushPromises()
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled',
      group: '10'
    })

    await wrapper.get('[data-testid="group-filter"]').setValue('all')
    await flushPromises()
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled'
    })
    expect(router.currentRoute.value.query.group).toBeUndefined()
    wrapper.unmount()
  })

  it('集团筛选使用远程搜索分页，并保留直链停用集团的完整名称', async () => {
    const selectedId = '18446744073709551615'
    const selectedDetail: Group = {
      ...groupListItems[2]!,
      id: selectedId,
      name: '历史集团完整名称',
      remark: ''
    }
    vi.mocked(fetchGroup).mockResolvedValue(selectedDetail)
    vi.mocked(fetchGroups).mockImplementation(async (query) => {
      if (query.status !== 'all') {
        return { items: groupListItems, page: 1, pageSize: 20, total: groupListItems.length }
      }
      return {
        items: [query.keyword === 'Beta' ? groupListItems[1]! : groupListItems[0]!],
        page: query.page,
        pageSize: 20,
        total: 21
      }
    })
    await mountList({ group: selectedId })

    expect(fetchGroup).toHaveBeenCalledWith(selectedId)
    const selectedOption = wrapper.get(`[data-testid="group-filter"] option[value="${selectedId}"]`)
    expect(selectedOption.text()).toContain('历史集团完整名称')
    expect(selectedOption.attributes('disabled')).toBeUndefined()

    const remoteMethod = findSelect('group-filter').props('remoteMethod') as (
      keyword: string
    ) => Promise<void>
    await remoteMethod('Beta')
    await flushPromises()
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'Beta',
      status: 'all'
    })
    expect(wrapper.get(`[data-testid="group-filter"] option[value="${selectedId}"]`).text()).toContain(
      '历史集团完整名称'
    )

    const optionPagination = wrapper.findAllComponents(ElPagination).find((pagination) =>
      pagination.classes().includes('group-filter-pagination')
    )
    expect(optionPagination).toBeDefined()
    optionPagination!.vm.$emit('current-change', 2)
    await flushPromises()
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'Beta',
      status: 'all'
    })

    await wrapper.get('[data-testid="group-filter"]').setValue('12')
    await flushPromises()
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      status: 'all',
      group: '12'
    })
    expect(wrapper.get('[data-testid="group-filter"] option[value="12"]').text()).toContain(
      'Beta 集团'
    )
    wrapper.unmount()
  })

  it('纯空白关键字不算有效筛选，仍使用无数据空态', async () => {
    vi.mocked(fetchTenants).mockResolvedValue(listData([]))
    await mountList({ keyword: '   ' })
    expect(wrapper.text()).toContain('暂无租户')
    expect(wrapper.text()).not.toContain('没有符合筛选条件的租户')
    wrapper.unmount()
  })

  it('新建租户集团多选去重并提交完整初始集合，停用选项不可选', async () => {
    vi.mocked(createTenant).mockResolvedValue(createdTenant)
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()

    const select = findSelect('create-group-ids')
    select.vm.$emit('update:modelValue', ['10', '10', '12'])
    await flushPromises()
    expect(wrapper.get('[data-testid="create-group-ids"] option[value="13"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="create-code"]').setValue('acme-01')
    await wrapper.get('[data-testid="create-name"]').setValue('ACME')
    await wrapper.get('[data-testid="confirm-create"]').trigger('click')
    await flushPromises()

    expect(createTenant).toHaveBeenCalledWith({
      code: 'acme-01',
      name: 'ACME',
      remark: '',
      groupIds: ['10', '12']
    })
    wrapper.unmount()
  })

  it('新建租户试图选择第 4 个集团时提示且禁止提交', async () => {
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()

    findSelect('create-group-ids').vm.$emit(
      'update:modelValue',
      ['10', '12', '14', '15']
    )
    await flushPromises()
    expect(wrapper.text()).toContain('最多选择 3 个集团')
    expect(wrapper.get('[data-testid="confirm-create"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="confirm-create"]').trigger('click')
    expect(createTenant).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('抽屉提交完整目标集合，成功后保持筛选分页刷新列表', async () => {
    vi.mocked(fetchTenants).mockImplementation(async (query) => listData([enabledTenant], query.page))
    vi.mocked(replaceTenantGroups).mockResolvedValue({
      ...createdTenant,
      groups: [enabledGroup, secondGroup]
    })
    const query = { keyword: 'acme', status: 'enabled', group: 'unassigned', page: '2', pageSize: '20' }
    await mountList(query)
    await openFirstMembership()

    findSelect('membership-group-select').vm.$emit(
      'update:modelValue',
      ['10', '12']
    )
    await flushPromises()
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()

    expect(replaceTenantGroups).toHaveBeenCalledWith('1', ['10', '12'])
    expect(fetchTenants).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'acme',
      status: 'enabled',
      group: 'unassigned'
    })
    expect(router.currentRoute.value.query).toEqual(query)
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('visible')).toBe(false)
    wrapper.unmount()
  })

  it('归属无变化也提交当前完整集合，并按幂等成功关闭刷新', async () => {
    await mountList()
    await openFirstMembership()
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()

    expect(replaceTenantGroups).toHaveBeenCalledWith('1', ['10'])
    expect(fetchTenants).toHaveBeenCalledTimes(2)
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('visible')).toBe(false)
    wrapper.unmount()
  })

  it.each([
    { code: 4092, status: 409, text: '集团已停用，请刷新后重试' },
    { code: 4094, status: 409, text: '数据异常，请联系管理员' }
  ])('归属失败 code=$code 使用独立文案并保留选择', async ({ code, status, text }) => {
    vi.mocked(replaceTenantGroups).mockRejectedValue(
      new ApiRequestError('服务端原始错误与内部路径', code, status)
    )
    await mountList()
    await openFirstMembership()
    findSelect('membership-group-select').vm.$emit(
      'update:modelValue',
      ['10', '12']
    )
    await flushPromises()
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain(text)
    expect(wrapper.text()).not.toContain('服务端原始错误与内部路径')
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('visible')).toBe(true)
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('selectedGroupIds')).toEqual(['10', '12'])
    expect(wrapper.find('[data-testid="retry-membership"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('远程跨页选择保留完整名称与 ID，回到前页后仍可提交', async () => {
    vi.mocked(fetchGroups).mockImplementation(async (query) => {
      if (query.status === 'all') {
        return { items: groupListItems, page: 1, pageSize: 100, total: groupListItems.length }
      }
      const isSecondPage = query.page === 2
      return {
        items: [groupListItems[isSecondPage ? 1 : 0]],
        page: query.page,
        pageSize: 20,
        total: 21
      }
    })
    await mountList()
    await openFirstMembership()
    const drawer = wrapper.getComponent(TenantGroupMembershipDrawer)

    drawer.vm.$emit('page-change', 2)
    await flushPromises()
    findSelect('membership-group-select').vm.$emit(
      'update:modelValue',
      ['10', '12']
    )
    await flushPromises()
    drawer.vm.$emit('page-change', 1)
    await flushPromises()

    expect(drawer.props('selectedGroupIds')).toEqual(['10', '12'])
    expect(drawer.props('selectedGroups')).toEqual([enabledGroup, secondGroup])
    expect(wrapper.text()).toContain('Beta 集团')
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()
    expect(replaceTenantGroups).toHaveBeenCalledWith('1', ['10', '12'])
    wrapper.unmount()
  })

  it('可移除当前归属并提交空集合', async () => {
    await mountList()
    await openFirstMembership()
    await wrapper.get('[data-testid="remove-membership-10"]').trigger('click')
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()

    expect(replaceTenantGroups).toHaveBeenCalledWith('1', [])
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('visible')).toBe(false)
    wrapper.unmount()
  })

  it('归属网络错误保留选择并可重试，在途提交防重复', async () => {
    const pending = deferred<Tenant>()
    vi.mocked(replaceTenantGroups)
      .mockRejectedValueOnce(new ApiRequestError('网络细节', -1))
      .mockReturnValueOnce(pending.promise)
    await mountList()
    await openFirstMembership()
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')

    await wrapper.get('[data-testid="retry-membership"]').trigger('click')
    await vi.waitFor(() => expect(replaceTenantGroups).toHaveBeenCalledTimes(2))
    await wrapper.get('[data-testid="confirm-membership"]').trigger('click')
    expect(replaceTenantGroups).toHaveBeenCalledTimes(2)
    pending.resolve(createdTenant)
    await flushPromises()
    expect(wrapper.getComponent(TenantGroupMembershipDrawer).props('visible')).toBe(false)
    wrapper.unmount()
  })
})
