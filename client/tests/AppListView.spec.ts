import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElFormItem, ElMessage, ElPagination, ElTag } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { createApp, fetchApp, fetchApps } from '../src/api/apps'
import { ApiRequestError } from '../src/api/http'
import AppListView from '../src/views/AppListView.vue'
import type { App, AppListData, AppListItem } from '../src/types/app'

vi.mock('../src/api/apps', () => ({
  createApp: vi.fn(),
  fetchApp: vi.fn(),
  fetchApps: vi.fn(),
  setAppStatus: vi.fn()
}))
vi.spyOn(ElMessage, 'success').mockImplementation(() => ({ close: vi.fn() }) as never)

const enabledApp: AppListItem = {
  id: '18446744073709551615',
  code: 'suite-bpc',
  name: 'BPC 预算平台',
  status: 'enabled',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T09:30:00.000Z'
}

const enabledAppDetail: App = { ...enabledApp, remark: '集团预算应用' }
const disabledApp: App = { ...enabledAppDetail, id: '9007199254740991', status: 'disabled' }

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

function listData(
  items: AppListItem[] = [enabledApp],
  page = 1,
  total = items.length,
  pageSize = 20
): AppListData {
  return { items, page, pageSize, total }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe('AppListView', () => {
  let router: Router
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchApps)
      .mockReset()
      .mockImplementation(async (query) => listData([enabledApp], query.page, 1, query.pageSize))
    vi.mocked(fetchApp).mockReset().mockResolvedValue(enabledAppDetail)
    vi.mocked(createApp).mockReset().mockResolvedValue(enabledAppDetail)
    vi.mocked(ElMessage.success).mockClear()
  })

  async function mountList(query: LocationQueryRaw = {}) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/apps', name: 'app-list', component: AppListView },
        { path: '/apps/:id', name: 'app-detail', component: { template: '<div />' } }
      ]
    })
    await router.push({ name: 'app-list', query })
    await router.isReady()
    wrapper = mount(AppListView, {
      global: {
        plugins: [router],
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    await flushPromises()
    return wrapper
  }

  it('展示加载态并渲染列表字段，列表不含备注', async () => {
    const pending = deferred<AppListData>()
    vi.mocked(fetchApps).mockReturnValue(pending.promise)
    await mountList()
    expect(wrapper.get('[role="status"]').text()).toContain('正在加载应用列表')

    pending.resolve(listData())
    await flushPromises()

    expect(fetchApps).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'all'
    })
    expect(wrapper.findAll('th').map((heading) => heading.text())).toEqual([
      '内部标识',
      '应用编码',
      '应用名称',
      '状态',
      '创建时间',
      '更新时间'
    ])
    expect(wrapper.text()).toContain(enabledApp.id)
    expect(wrapper.text()).toContain('suite-bpc')
    expect(wrapper.text()).toContain('BPC 预算平台')
    expect(wrapper.text()).toContain('已启用')
    expect(wrapper.text()).toContain(
      new Date(enabledApp.createdAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.text()).toContain(
      new Date(enabledApp.updatedAt).toLocaleString('zh-CN', { hour12: false })
    )
    expect(wrapper.text()).not.toContain('集团预算应用')
    expect(wrapper.findComponent(ElTag).props('type')).toBe('success')
    expect(wrapper.find('[data-testid="open-create"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('关键字与状态筛选写入查询，分页参数归一后请求接口', async () => {
    await mountList({ page: 'abc', pageSize: '500', keyword: '  ', status: 'unknown' })
    expect(fetchApps).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'all'
    })

    await wrapper.get('[data-testid="keyword-input"]').setValue('bpc')
    await wrapper.get('[data-testid="search-button"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({
      page: '1',
      pageSize: '20',
      status: 'all',
      keyword: 'bpc'
    })
    expect(fetchApps).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'bpc',
      status: 'all'
    })

    await wrapper.get('[data-testid="status-filter"]').setValue('disabled')
    await flushPromises()
    expect(fetchApps).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      keyword: 'bpc',
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('current-change', 3)
    await flushPromises()
    expect(fetchApps).toHaveBeenLastCalledWith({
      page: 3,
      pageSize: 20,
      keyword: 'bpc',
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('size-change', 100)
    await flushPromises()
    expect(fetchApps).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 100,
      keyword: 'bpc',
      status: 'disabled'
    })

    await wrapper.get('[data-testid="reset-button"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ page: '1', pageSize: '100', status: 'all' })
    wrapper.unmount()
  })

  it('区分无数据、筛选无匹配与当前页为空三类空态', async () => {
    vi.mocked(fetchApps).mockResolvedValue(listData([], 1, 0))
    await mountList()
    expect(wrapper.get('.app-empty').text()).toContain('暂无应用')
    expect(wrapper.get('.app-empty').text()).not.toContain('没有符合筛选条件的应用')

    await wrapper.get('[data-testid="keyword-input"]').setValue('nope')
    await wrapper.get('[data-testid="search-button"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.app-empty').text()).toContain('没有符合筛选条件的应用')
    expect(wrapper.get('.app-empty').text()).not.toContain('暂无应用')

    vi.mocked(fetchApps).mockResolvedValue(listData([], 2, 21))
    wrapper.getComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    expect(wrapper.get('.app-empty').text()).toContain('当前页暂无应用数据')
    wrapper.unmount()
  })

  it('新建应用编码冲突定位到编码字段并保留已填内容', async () => {
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')
    await wrapper.get('[data-testid="app-remark"]').setValue('重复编码场景')

    vi.mocked(createApp).mockRejectedValue(
      new ApiRequestError('服务端原始冲突文案', 4095, 409)
    )
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await flushPromises()

    expect(createApp).toHaveBeenCalledWith({
      code: 'suite-bpc',
      name: 'BPC 预算平台',
      remark: '重复编码场景'
    })
    expect(wrapper.text()).toContain('应用编码已存在，请更换后重试')
    expect(wrapper.text()).not.toContain('服务端原始冲突文案')
    expect(
      (wrapper.get('[data-testid="app-code"]').element as HTMLInputElement).value
    ).toBe('suite-bpc')
    expect(
      (wrapper.get('[data-testid="app-name"]').element as HTMLInputElement).value
    ).toBe('BPC 预算平台')
    wrapper.unmount()
  })

  it('新建应用字段错误按 fieldErrors 定位并允许修正后提交成功', async () => {
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC')

    vi.mocked(createApp).mockRejectedValueOnce(
      new ApiRequestError('参数错误', 4000, 400, { name: ['名称过长'] })
    )
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await flushPromises()
    expect(
      wrapper
        .findAllComponents(ElFormItem)
        .find((item) => item.props('prop') === 'name')
        ?.props('error')
    ).toBe('名称长度须为 1-100 个字符')

    vi.mocked(createApp).mockResolvedValueOnce(enabledAppDetail)
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await flushPromises()
    expect(createApp).toHaveBeenCalledTimes(2)
    expect(ElMessage.success).toHaveBeenCalledWith('应用创建成功')
    wrapper.unmount()
  })

  it('提交在途时防重复点击', async () => {
    await mountList()
    await wrapper.get('[data-testid="open-create"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="app-code"]').setValue('suite-bpc')
    await wrapper.get('[data-testid="app-name"]').setValue('BPC 预算平台')

    const pending = deferred<App>()
    vi.mocked(createApp).mockReturnValue(pending.promise)
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="confirm-app"]').trigger('click')
    await flushPromises()
    expect(createApp).toHaveBeenCalledTimes(1)

    pending.resolve(enabledAppDetail)
    await flushPromises()
    expect(fetchApps).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('列表网络错误展示可行动提示并可重试恢复', async () => {
    vi.mocked(fetchApps)
      .mockRejectedValueOnce(new ApiRequestError('SQL 与内部路径', -1))
      .mockResolvedValueOnce(listData())
    await mountList()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.text()).not.toContain('SQL 与内部路径')
    await wrapper.get('[data-testid="retry-list"]').trigger('click')
    await flushPromises()
    expect(fetchApps).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('suite-bpc')
    wrapper.unmount()
  })

  it('点击应用编码进入详情并携带列表查询', async () => {
    await mountList({ page: '2', pageSize: '20', status: 'enabled', keyword: 'bpc' })
    const link = wrapper.get(`[data-testid="app-detail-${enabledApp.id}"]`)
    expect(link.attributes('href')).toBe(
      `/apps/${enabledApp.id}?page=2&pageSize=20&status=enabled&keyword=bpc`
    )
    expect(disabledApp.status).toBe('disabled')
    wrapper.unmount()
  })
})
