import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElMessage, ElMessageBox, ElPagination } from 'element-plus'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import {
  disableAppGrant,
  enableAppGrant,
  fetchTenantAppGrants
} from '../src/api/appGrants'
import { fetchApps } from '../src/api/apps'
import { ApiRequestError } from '../src/api/http'
import TenantAppGrantDrawer from '../src/components/TenantAppGrantDrawer.vue'
import type { AppGrant, AppGrantListItem, GrantListData, GrantTenantSummary } from '../src/types/appGrant'
import type { AppListData } from '../src/types/app'

vi.mock('../src/api/appGrants', () => ({
  fetchTenantAppGrants: vi.fn(),
  fetchAppTenantGrants: vi.fn(),
  enableAppGrant: vi.fn(),
  disableAppGrant: vi.fn()
}))

vi.mock('../src/api/apps', () => ({
  createApp: vi.fn(),
  fetchApp: vi.fn(),
  fetchApps: vi.fn(),
  setAppStatus: vi.fn()
}))

const tenant: GrantTenantSummary = {
  id: '18446744073709551615',
  code: 'acme',
  name: 'ACME',
  status: 'enabled'
}

const enabledGrant: AppGrantListItem = {
  id: '9001',
  status: 'enabled',
  currentEffective: true,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z',
  tenant,
  app: { id: '30', code: 'suite-bpc', name: 'BPC 预算平台', status: 'enabled' }
}

const disabledGrant: AppGrantListItem = {
  ...enabledGrant,
  id: '9002',
  status: 'disabled',
  currentEffective: false,
  app: { id: '31', code: 'suite-oa', name: '协同办公', status: 'enabled' }
}

const createdAt = '2026-12-20T08:00:00.000Z'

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

function appOptions(): AppListData {
  return {
    items: [
      {
        id: '30',
        code: 'suite-bpc',
        name: 'BPC 预算平台',
        status: 'enabled',
        createdAt,
        updatedAt: createdAt
      }
    ],
    page: 1,
    pageSize: 20,
    total: 1
  }
}

describe('TenantAppGrantDrawer', () => {
  let wrapper: VueWrapper

  beforeEach(() => {
    vi.mocked(fetchTenantAppGrants).mockReset().mockResolvedValue(grantData())
    vi.mocked(fetchApps).mockReset().mockResolvedValue(appOptions())
    vi.mocked(enableAppGrant).mockReset()
    vi.mocked(disableAppGrant).mockReset()
    vi.spyOn(ElMessageBox, 'confirm').mockReset().mockResolvedValue('confirm' as never)
    vi.spyOn(ElMessage, 'success').mockReset().mockImplementation(() => ({ close: vi.fn() }) as never)
  })

  function mountDrawer(visible = false) {
    wrapper = mount(TenantAppGrantDrawer, {
      props: { visible, tenant },
      global: {
        stubs: { ElSelect: SelectStub, ElOption: OptionStub, teleport: true }
      }
    })
    return wrapper
  }

  async function openDrawer() {
    mountDrawer()
    await wrapper.setProps({ visible: true })
    await flushPromises()
    return wrapper
  }

  it('打开时按租户 ID 加载授权清单并渲染应用列', async () => {
    await openDrawer()

    expect(fetchTenantAppGrants).toHaveBeenCalledWith(tenant.id, {
      page: 1,
      pageSize: 20,
      status: 'all'
    })
    expect(wrapper.findAll('th').map((heading) => heading.text())).toEqual([
      '授权 ID',
      '应用',
      '授权记录状态',
      '当前有效',
      '创建时间',
      '更新时间',
      '操作'
    ])
    expect(wrapper.text()).toContain('suite-bpc')
    expect(wrapper.text()).toContain('BPC 预算平台')
    expect(wrapper.get(`[data-testid="drawer-grant-status-${enabledGrant.id}"]`).text()).toContain(
      '已启用'
    )
    expect(wrapper.get(`[data-testid="drawer-grant-effective-${enabledGrant.id}"]`).text()).toContain(
      '有效'
    )
    expect(wrapper.getComponent(ElPagination).props('total')).toBe(2)
    wrapper.unmount()
  })

  it('关闭抽屉清空本地状态，再次打开重新按第 1 页加载', async () => {
    await openDrawer()
    expect(wrapper.text()).toContain('suite-bpc')

    await wrapper.setProps({ visible: false })
    await flushPromises()
    expect(wrapper.find('[data-testid="drawer-grant-table"] tbody').text()).not.toContain('suite-bpc')

    await wrapper.setProps({ visible: true })
    await flushPromises()
    expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)
    expect(fetchTenantAppGrants).toHaveBeenLastCalledWith(tenant.id, {
      page: 1,
      pageSize: 20,
      status: 'all'
    })
    expect(wrapper.text()).toContain('suite-bpc')
    wrapper.unmount()
  })

  it('状态筛选与分页携带参数', async () => {
    await openDrawer()

    await wrapper.get('[data-testid="drawer-grant-status-filter"]').setValue('disabled')
    await flushPromises()
    expect(fetchTenantAppGrants).toHaveBeenLastCalledWith(tenant.id, {
      page: 1,
      pageSize: 20,
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('current-change', 2)
    await flushPromises()
    expect(fetchTenantAppGrants).toHaveBeenLastCalledWith(tenant.id, {
      page: 2,
      pageSize: 20,
      status: 'disabled'
    })

    wrapper.getComponent(ElPagination).vm.$emit('size-change', 50)
    await flushPromises()
    expect(fetchTenantAppGrants).toHaveBeenLastCalledWith(tenant.id, {
      page: 1,
      pageSize: 50,
      status: 'disabled'
    })
    wrapper.unmount()
  })

  it('恢复停用授权提示幂等结果，停用授权需二次确认', async () => {
    vi.mocked(fetchTenantAppGrants).mockResolvedValue(grantData([disabledGrant, enabledGrant], 1, 2))
    await openDrawer()

    vi.mocked(enableAppGrant).mockResolvedValueOnce({
      ...disabledGrant,
      status: 'enabled',
      currentEffective: true,
      outcome: 'restored'
    } as AppGrant)
    await wrapper.get(`[data-testid="drawer-restore-${disabledGrant.id}"]`).trigger('click')
    await flushPromises()
    expect(enableAppGrant).toHaveBeenCalledWith(tenant.id, disabledGrant.app.id)
    expect(ElMessage.success).toHaveBeenCalledWith('授权已恢复')
    expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)

    vi.mocked(disableAppGrant).mockResolvedValueOnce({
      ...enabledGrant,
      status: 'disabled',
      currentEffective: false
    } as AppGrant)
    await wrapper.get(`[data-testid="drawer-disable-${enabledGrant.id}"]`).trigger('click')
    await flushPromises()
    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1)
    expect(disableAppGrant).toHaveBeenCalledWith(tenant.id, enabledGrant.app.id)
    expect(ElMessage.success).toHaveBeenLastCalledWith('授权已停用')
    wrapper.unmount()
  })

  it('开通选择启用应用，4096 提示租户已停用并保留选择', async () => {
    await openDrawer()

    await wrapper.get('[data-testid="drawer-open-grant"]').trigger('click')
    await flushPromises()
    expect(fetchApps).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      keyword: undefined,
      status: 'enabled'
    })

    await wrapper.get('[data-testid="grant-open-select"]').setValue('30')
    vi.mocked(enableAppGrant).mockRejectedValueOnce(
      new ApiRequestError('服务端原始停用信息', 4096, 409)
    )
    await wrapper.get('[data-testid="confirm-grant-open"]').trigger('click')
    await flushPromises()

    expect(enableAppGrant).toHaveBeenCalledWith(tenant.id, '30')
    expect(wrapper.text()).toContain('租户已停用，无法开通或恢复授权，请刷新后重试')
    expect(wrapper.text()).not.toContain('服务端原始停用信息')
    expect(
      wrapper.get('[data-testid="confirm-grant-open"]').attributes('disabled')
    ).toBeUndefined()
    expect(wrapper.get('[data-testid="grant-open-select"]').element).toHaveProperty('value', '30')

    vi.mocked(enableAppGrant).mockResolvedValueOnce({ ...enabledGrant, outcome: 'unchanged' })
    await wrapper.get('[data-testid="confirm-grant-open"]').trigger('click')
    await flushPromises()
    expect(enableAppGrant).toHaveBeenCalledTimes(2)
    expect(vi.mocked(ElMessage.success).mock.calls.flat()).toContain('已启用，无需变更')
    wrapper.unmount()
  })

  it('列表加载失败展示提示并可重试恢复', async () => {
    vi.mocked(fetchTenantAppGrants)
      .mockRejectedValueOnce(new ApiRequestError('SQL 与内部路径', -1))
      .mockResolvedValueOnce(grantData())
    await openDrawer()

    expect(wrapper.text()).toContain('网络连接失败，请检查网络后重试')
    expect(wrapper.text()).not.toContain('SQL 与内部路径')
    await wrapper.get('[data-testid="drawer-retry-list"]').trigger('click')
    await flushPromises()
    expect(fetchTenantAppGrants).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('suite-bpc')
    wrapper.unmount()
  })
})
