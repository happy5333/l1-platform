import { AxiosError } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  apiBaseURL,
  http,
  normalizeApiError,
  setUnauthorizedHandler
} from '../src/api/http'
import { fetchTenants, setTenantStatus } from '../src/api/tenants'
import { isRetryableGroupError } from '../src/i18n/errors'
import type { Tenant } from '../src/types/tenant'

const originalAdapter = http.defaults.adapter

const tenant: Tenant = {
  id: '18446744073709551615',
  code: 'acme',
  name: 'ACME',
  status: 'disabled',
  remark: '',
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z'
}

function response(config: InternalAxiosRequestConfig, data: unknown, status = 200) {
  return { data, status, statusText: '', headers: {}, config }
}

afterEach(() => {
  http.defaults.adapter = originalAdapter
  setUnauthorizedHandler(null)
})

describe('Axios 基础契约', () => {
  it('由 Vite BASE_URL 拼接 api 基础路径', () => {
    expect(apiBaseURL).toBe('/api')
    expect(http.defaults.baseURL).toBe('/api')
  })

  it('状态写请求保留十进制大整数 ID 并携带当前 Origin', async () => {
    http.defaults.adapter = vi.fn(async (config) =>
      response(config, { code: 0, message: 'ok', data: tenant })
    )

    await expect(setTenantStatus(tenant.id, 'disabled')).resolves.toEqual(tenant)
    const config = vi.mocked(http.defaults.adapter).mock.calls[0]?.[0]
    expect(config?.url).toBe('/system/tenants/18446744073709551615/status')
    expect(config?.headers.get('X-Origin')).toBe(window.location.origin)
    expect(JSON.parse(String(config?.data))).toEqual({ status: 'disabled' })
  })

  it('统一转换 4010 并触发会话清理入口', async () => {
    const unauthorized = vi.fn()
    setUnauthorizedHandler(unauthorized)
    http.defaults.adapter = vi.fn(async (config) => {
      throw new AxiosError(
        'Unauthorized',
        'ERR_BAD_REQUEST',
        config,
        {},
        response(config, { code: 4010, message: '请先登录', data: null }, 401)
      )
    })

    const request = fetchTenants({ page: 1, pageSize: 20, status: 'all' })
    await expect(request).rejects.toMatchObject({ code: 4010, status: 401 })
    await vi.waitFor(() => expect(unauthorized).toHaveBeenCalledOnce())
  })

  it.each([
    [4042, 404, '集团不存在'],
    [4091, 409, '集团编码已存在'],
    [4092, 409, '集团已停用'],
    [4093, 409, '集团下仍有租户，请先解除归属'],
    [4094, 409, '数据异常，请联系管理员']
  ] as const)('响应 message 为空时为 %i 使用规格固定兜底', (code, status, message) => {
    const config = { headers: {} } as InternalAxiosRequestConfig
    const error = new AxiosError(
      'Business error',
      'ERR_BAD_REQUEST',
      config,
      {},
      response(config, { code, message: '', data: null }, status)
    )

    const normalized = normalizeApiError(error)
    expect(normalized).toMatchObject({ code, status, message })
    if (code === 4094) expect(isRetryableGroupError(normalized)).toBe(false)
  })
})
