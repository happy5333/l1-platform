import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElFormItem, ElMessage, ElMessageBox, ElPagination, ElTag } from 'element-plus'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { createGroup, fetchGroup, fetchGroups, setGroupStatus, updateGroup } from '../src/api/groups'
import { ApiRequestError } from '../src/api/http'
import GroupListView from '../src/views/GroupListView.vue'
import type { Group, GroupListData, GroupListItem } from '../src/types/group'

vi.mock('../src/api/groups', () => ({
  createGroup: vi.fn(),
  fetchGroup: vi.fn(),
  fetchGroups: vi.fn(),
  setGroupStatus: vi.fn(),
  updateGroup: vi.fn()
}))
vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }))
vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)

const enabledGroup: GroupListItem = {
  id: '18446744073709551615',
  code: 'grp-acme',
  name: 'ACME 集团',
  status: 'enabled',
  tenantCount: 3,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T09:30:00.000Z'
}

const enabledGroupDetail: Group = { ...enabledGroup, remark: '原始备注' }
const emptyGroup: Group = {
  ...enabledGroupDetail,
  id: '9007199254740991',
  code: 'grp-empty',
  name: '空集团',
  tenantCount: 0,
  remark: ''
}
const disabledGroup: Group = { ...emptyGroup, status: 'disabled' }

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

function listData(items: GroupListItem[] = [enabledGroup], page = 1, total = items.length): GroupListData {
  return { items, page, pageSize: 20, total }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('GroupListView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchGroups).mockReset().mockResolvedValue(listData())
    vi.mocked(createGroup).mockReset().mockResolvedValue(emptyGroup)
    vi.mocked(fetchGroup).mockReset().mockResolvedValue(enabledGroupDetail)
    vi.mocked(updateGroup).mockReset().mockResolvedValue(enabledGroupDetail)
    vi.mocked(setGroupStatus).mockReset().mockResolvedValue(disabledGroup)
    vi.mocked(ElMessage.success).mockClear()
    vi.mocked(ElMessageBox.confirm).mockReset().mockResolvedValue('confirm' as never)
  })

  async function mountList(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/groups', name: 'group-list', component: GroupListView }]
    })
    await router.push({ name: 'group-list', query })
    await router.isReady()
    wrapper = mount(GroupListView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    await flushPromises()
    return wrapper
  }

  it('展示加载态并渲染全部集团列表字段', async () => {
    const pending = deferred<GroupListData>()
    vi.mocked(fetchGroups).mockReturnValue(pending.promise)
    await mountList()
    expect(wrapper.get('[role="status"]').text()).toContain('正在加载集团列表')

    pending.resolve(listData())
    await flushPromises()

    expect(wrapper.findAll('th').map((heading) => heading.text())).toEqual([
      'ID',
      '集团编码',
      '集团名称',
      '状态',
      '所属租户数量',
      '创建时间',
      '更新时间',
      '操作'
    ])
    expect(wrapper.text()).toContain(enabledGroup.id)
    expect(wrapper.text()).toContain('grp-acme')
    expect(wrapper.text()).toContain('ACME 集团')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.text()).toContain('3')
    expect(wrapper.text()).toContain(
      new Date(enabledGroup.createdAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.text()).toContain(
      new Date(enabledGroup.updatedAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.findComponent(ElTag).props('type')).toBe('success')
    expect(wrapper.find('[data-testid="open-create"]').exists()).toBe(true)
    expect(wrapper.find('tbody a').exists()).toBe(false)
    wrapper.unmount()
  })

  it('区分无数据、筛选无匹配和纯空白关键字空态', async () => {
    vi.mocked(fetchGroups).mockResolvedValue(listData([], 1, 0))
    await mountList()
    expect(wrapper.get('.group-empty').text()).toContain('暂无集团')
    expect(wrapper.get('.group-empty').text()).not.toContain('没有符合筛选条件的集团')

    await router.push({ name: 'group-list', query: { keyword: 'missing', status: 'enabled' } })
    await flushPromises()
    expect(wrapper.get('.group-empty').text()).toContain('没有符合筛选条件的集团')
    expect(wrapper.get('.group-empty').text()).not.toContain('暂无集团')

    await router.push({ name: 'group-list', query: { keyword: '   ', status: 'all' } })
    await flushPromises()
    expect(wrapper.get('.group-empty').text()).toContain('暂无集团')
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'all'
    })
    wrapper.unmount()
  })

  it('越界页保留真实 total 且不显示请求错误', async () => {
    vi.mocked(fetchGroups).mockResolvedValue(listData([], 9, 4))
    await mountList({ page: '9' })

    expect(wrapper.get('.group-empty').text()).toContain('当前页暂无集团数据')
    expect(wrapper.findComponent(ElPagination).props('total')).toBe(4)
    expect(wrapper.find('.list-alert').exists()).toBe(false)
    wrapper.unmount()
  })

  it('状态和关键字筛选均 trim 查询参数并重置到第 1 页', async () => {
    vi.mocked(fetchGroups).mockImplementation(async (query) => listData([enabledGroup], query.page, 100))
    await mountList({ page: '3', keyword: 'old', status: 'all' })

    await wrapper.get('[data-testid="status-filter"]').setValue('enabled')
    await flushPromises()
    expect(router.currentRoute.value.query).toMatchObject({
      page: '1',
      keyword: 'old',
      status: 'enabled'
    })
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'old',
      status: 'enabled'
    })

    wrapper.findComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    await wrapper.get('[data-testid="keyword-input"]').setValue('  grp-acme  ')
    await wrapper.get('[data-testid="search-button"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.query).toMatchObject({
      page: '1',
      keyword: 'grp-acme',
      status: 'enabled'
    })
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'grp-acme',
      status: 'enabled'
    })
    wrapper.unmount()
  })

  it('网络错误使用集团资源文案并允许重试恢复', async () => {
    vi.mocked(fetchGroups)
      .mockRejectedValueOnce(new ApiRequestError('原始网络错误', -1))
      .mockResolvedValueOnce(listData())
    await mountList()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.text()).not.toContain('原始网络错误')
    await wrapper.get('[data-testid="retry-list"]').trigger('click')
    await flushPromises()

    expect(fetchGroups).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('ACME 集团')
    expect(wrapper.find('.list-alert').exists()).toBe(false)
    wrapper.unmount()
  })

  it('未知错误隐藏服务端原始内容并提供重试入口', async () => {
    vi.mocked(fetchGroups).mockRejectedValue(
      new ApiRequestError('SQL 内部路径与堆栈', 5000, 500)
    )
    await mountList()

    expect(wrapper.text()).toContain('集团列表加载失败，请稍后重试')
    expect(wrapper.text()).not.toContain('SQL 内部路径与堆栈')
    expect(wrapper.find('[data-testid="retry-list"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('403 清空敏感列表且不提供重试按钮', async () => {
    vi.mocked(fetchGroups)
      .mockResolvedValueOnce(listData())
      .mockRejectedValueOnce(new ApiRequestError('无权访问', 4030, 403))
    await mountList()
    expect(wrapper.text()).toContain('ACME 集团')

    await router.push({ name: 'group-list', query: { page: '2' } })
    await flushPromises()

    expect(wrapper.text()).not.toContain('ACME 集团')
    expect(wrapper.text()).toContain('无权访问集团列表')
    expect(wrapper.find('[data-testid="retry-list"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('新建时校验编码格式与名称必填，失败请求不发出', async () => {
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(createGroup).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(wrapper.text()).toContain('请输入集团编码'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('请输入集团名称'))

    await wrapper.get('[data-testid="group-code"]').setValue('A-')
    await wrapper.get('[data-testid="group-name"]').setValue('有效集团')
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(createGroup).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(wrapper.text()).toContain('仅含小写字母、数字和短横线分段'))
    wrapper.unmount()
  })

  it('新建 trim 输入、防重复提交，并在原筛选分页下刷新', async () => {
    const pending = deferred<Group>()
    vi.mocked(createGroup).mockReturnValue(pending.promise)
    vi.mocked(fetchGroups).mockImplementation(async (query) =>
      listData([enabledGroup], query.page, 100)
    )
    await mountList({ page: '2', keyword: 'grp', status: 'enabled' })
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="group-code"]').setValue('grp-new')
    await wrapper.get('[data-testid="group-name"]').setValue('  新集团  ')
    await wrapper.get('[data-testid="group-remark"]').setValue('  可选备注  ')
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(createGroup).toHaveBeenCalledTimes(1)
    expect(createGroup).toHaveBeenCalledWith({
      code: 'grp-new',
      name: '新集团',
      remark: '可选备注'
    })
    expect(wrapper.get('[data-testid="confirm-group"]').attributes('disabled')).toBeDefined()

    pending.resolve(emptyGroup)
    await flushPromises()

    expect(fetchGroups).toHaveBeenCalledTimes(2)
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'grp',
      status: 'enabled'
    })
    expect(router.currentRoute.value.query).toMatchObject({
      page: '2',
      keyword: 'grp',
      status: 'enabled'
    })
    expect(ElMessage.success).toHaveBeenCalledWith('集团创建成功')
    wrapper.unmount()
  })

  it('编辑读取完整集团、编码不可改，无变化提交也按成功刷新', async () => {
    vi.mocked(fetchGroups).mockImplementation(async (query) =>
      listData([enabledGroup], query.page, 100)
    )
    await mountList({ page: '2', keyword: 'grp', status: 'enabled' })
    await wrapper.get(`[data-testid="edit-${enabledGroup.id}"]`).trigger('click')
    await flushPromises()

    expect(fetchGroup).toHaveBeenCalledWith(enabledGroup.id)
    expect(wrapper.get('[data-testid="group-code"]').attributes('disabled')).toBeDefined()
    expect((wrapper.get('[data-testid="group-code"]').element as HTMLInputElement).value).toBe(
      enabledGroup.code
    )
    expect((wrapper.get('[data-testid="group-remark"]').element as HTMLTextAreaElement).value).toBe(
      '原始备注'
    )

    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(updateGroup).toHaveBeenCalledWith(enabledGroup.id, {
      name: enabledGroup.name,
      remark: '原始备注'
    })
    expect(updateGroup).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: expect.anything() })
    )
    expect(ElMessage.success).toHaveBeenCalledWith('集团信息已更新')
    expect(fetchGroups).toHaveBeenCalledTimes(2)
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'grp',
      status: 'enabled'
    })
    expect(wrapper.find('.form-alert').exists()).toBe(false)
    wrapper.unmount()
  })

  it('4091 定位到编码项并保留全部已填内容', async () => {
    vi.mocked(createGroup).mockRejectedValue(
      new ApiRequestError('服务端冲突原文', 4091, 409)
    )
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="group-code"]').setValue('grp-acme')
    await wrapper.get('[data-testid="group-name"]').setValue('待保留名称')
    await wrapper.get('[data-testid="group-remark"]').setValue('待保留备注')
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    const codeItem = wrapper
      .findAllComponents(ElFormItem)
      .find((item) => item.props('prop') === 'code')
    expect(codeItem?.props('error')).toBe('集团编码已存在')
    expect((wrapper.get('[data-testid="group-name"]').element as HTMLInputElement).value).toBe(
      '待保留名称'
    )
    expect((wrapper.get('[data-testid="group-remark"]').element as HTMLTextAreaElement).value).toBe(
      '待保留备注'
    )
    expect(wrapper.text()).not.toContain('服务端冲突原文')
    expect(wrapper.find('[data-testid="confirm-group"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('表单网络错误保留输入并允许再次提交', async () => {
    vi.mocked(createGroup)
      .mockRejectedValueOnce(new ApiRequestError('网络底层信息', -1))
      .mockResolvedValueOnce(emptyGroup)
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="group-code"]').setValue('grp-new')
    await wrapper.get('[data-testid="group-name"]').setValue('新集团')
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect((wrapper.get('[data-testid="group-code"]').element as HTMLInputElement).value).toBe(
      'grp-new'
    )
    await wrapper.get('[data-testid="confirm-group"]').trigger('click')
    await flushPromises()
    expect(createGroup).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('停用确认显示数量，防重复并将后端幂等成功响应按成功刷新', async () => {
    const pending = deferred<Group>()
    vi.mocked(fetchGroup).mockResolvedValue(emptyGroup)
    vi.mocked(setGroupStatus).mockReturnValue(pending.promise)
    vi.mocked(fetchGroups).mockImplementation(async (query) =>
      listData([emptyGroup], query.page, 100)
    )
    await mountList({ page: '2', keyword: 'grp', status: 'enabled' })
    await wrapper.get(`[data-testid="status-${emptyGroup.id}"]`).trigger('click')
    await flushPromises()

    expect(fetchGroup).toHaveBeenCalledWith(emptyGroup.id)
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('当前所属租户数量：0')
    await wrapper.get(`[data-testid="status-${emptyGroup.id}"]`).trigger('click')
    await flushPromises()
    expect(setGroupStatus).toHaveBeenCalledTimes(1)
    expect(setGroupStatus).toHaveBeenCalledWith(emptyGroup.id, 'disabled')

    pending.resolve({ ...emptyGroup, status: 'disabled', updatedAt: emptyGroup.updatedAt })
    await flushPromises()

    expect(ElMessage.success).toHaveBeenCalledWith('集团已停用')
    expect(fetchGroups).toHaveBeenCalledTimes(2)
    expect(fetchGroups).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      keyword: 'grp',
      status: 'enabled'
    })
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('停用入口不因数量非零隐藏，4093 展示回读的最新数量', async () => {
    vi.mocked(setGroupStatus).mockRejectedValue(
      new ApiRequestError('集团下仍有租户，请先解除归属', 4093, 409)
    )
    vi.mocked(fetchGroup).mockResolvedValue({ ...enabledGroupDetail, tenantCount: 5 })
    await mountList()
    await wrapper.get(`[data-testid="status-${enabledGroup.id}"]`).trigger('click')
    await flushPromises()

    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('当前所属租户数量：5')
    expect(fetchGroup).toHaveBeenCalledTimes(2)
    expect(fetchGroup).toHaveBeenCalledWith(enabledGroup.id)
    expect(wrapper.get(`[data-testid="tenant-count-${enabledGroup.id}"]`).text()).toBe('5')
    expect(wrapper.text()).toContain('集团下仍有租户，请先解除归属')
    expect(wrapper.text()).toContain('当前所属租户数量：5')
    expect(wrapper.text()).not.toContain('数据异常，请联系管理员')
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('已启用')
    wrapper.unmount()
  })

  it('确认前详情预读失败不使用列表旧数量，可按网络错误重试', async () => {
    vi.mocked(fetchGroup)
      .mockRejectedValueOnce(new ApiRequestError('网络细节', -1))
      .mockResolvedValueOnce({ ...enabledGroupDetail, tenantCount: 7 })
    vi.mocked(fetchGroups)
      .mockResolvedValueOnce(listData())
      .mockResolvedValueOnce(listData([{ ...enabledGroup, status: 'disabled', tenantCount: 7 }]))
    vi.mocked(setGroupStatus).mockResolvedValue({
      ...enabledGroupDetail,
      status: 'disabled',
      tenantCount: 7
    })
    await mountList()

    await wrapper.get(`[data-testid="status-${enabledGroup.id}"]`).trigger('click')
    await flushPromises()
    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(setGroupStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(true)

    await wrapper.get('[data-testid="retry-operation"]').trigger('click')
    await flushPromises()
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).toContain('当前所属租户数量：7')
    expect(vi.mocked(ElMessageBox.confirm).mock.calls[0]?.[0]).not.toContain('当前所属租户数量：3')
    expect(wrapper.get(`[data-testid="tenant-count-${enabledGroup.id}"]`).text()).toBe('7')
    expect(setGroupStatus).toHaveBeenCalledWith(enabledGroup.id, 'disabled')
    wrapper.unmount()
  })

  it('4094 使用独立数据异常提示且不提供重试', async () => {
    vi.mocked(fetchGroups).mockResolvedValue(listData([disabledGroup]))
    vi.mocked(setGroupStatus).mockRejectedValue(
      new ApiRequestError('异常内部详情', 4094, 409)
    )
    await mountList()
    await wrapper.get(`[data-testid="status-${disabledGroup.id}"]`).trigger('click')
    await flushPromises()

    expect(setGroupStatus).toHaveBeenCalledWith(disabledGroup.id, 'enabled')
    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('数据异常，请联系管理员')
    expect(wrapper.text()).not.toContain('集团下仍有租户')
    expect(wrapper.text()).not.toContain('异常内部详情')
    expect(wrapper.find('[data-testid="retry-operation"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('4092 使用集团已停用提示，不混入未知错误', async () => {
    vi.mocked(fetchGroups).mockResolvedValue(listData([disabledGroup]))
    vi.mocked(setGroupStatus).mockRejectedValue(new ApiRequestError('已停用', 4092, 409))
    await mountList()
    await wrapper.get(`[data-testid="status-${disabledGroup.id}"]`).trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('集团已停用，请刷新后重试')
    expect(wrapper.text()).not.toContain('操作失败，请稍后重试')
    wrapper.unmount()
  })
})
