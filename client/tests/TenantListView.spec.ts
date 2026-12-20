import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElFormItem, ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import type { LocationQueryRaw, Router } from 'vue-router'
import { createTenant, fetchTenants, setTenantStatus } from '../src/api/tenants'
import { ApiRequestError } from '../src/api/http'
import TenantListView from '../src/views/TenantListView.vue'
import type { Tenant, TenantListData, TenantListItem } from '../src/types/tenant'

vi.mock('../src/api/tenants', () => ({
  fetchTenants: vi.fn(),
  createTenant: vi.fn(),
  fetchTenant: vi.fn(),
  setTenantStatus: vi.fn()
}))

const enabledTenant: TenantListItem = {
  id: '1',
  code: 'acme',
  name: 'ACME',
  status: 'enabled',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}

const createdTenant: Tenant = { ...enabledTenant, remark: '备注' }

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

    expect(wrapper.text()).toContain('暂无租户')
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

    expect(createTenant).toHaveBeenCalledWith({ code: 'acme-01', name: 'ACME', remark: '备注' })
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
})
