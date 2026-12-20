import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { ElFormItem } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Router } from 'vue-router'
import { createSession } from '../src/api/auth'
import { ApiRequestError } from '../src/api/http'
import { createAppRouter } from '../src/router'
import LoginView from '../src/views/LoginView.vue'
import type { AuthSession } from '../src/types/auth'

vi.mock('../src/api/auth', () => ({
  createSession: vi.fn(),
  getCurrentSession: vi.fn(),
  deleteCurrentSession: vi.fn()
}))

const session: AuthSession = {
  admin: { id: '1', account: 'admin' },
  absoluteExpiresAt: '2026-12-20T16:00:00.000Z'
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

describe('LoginView', () => {
  let pinia: Pinia
  let router: Router
  let wrapper: VueWrapper

  beforeEach(async () => {
    vi.mocked(createSession).mockReset()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createAppRouter()
    await router.push('/login')
    await router.isReady()
    wrapper = mount(LoginView, { global: { plugins: [pinia, router] } })
  })

  async function fillForm(account = 'Admin', password = 'password') {
    await wrapper.get('[data-testid="account-input"]').setValue(account)
    await wrapper.get('[data-testid="password-input"]').setValue(password)
  }

  it('只展示独立登录入口，并校验账号和不 trim 的密码边界', async () => {
    expect(wrapper.text()).toContain('L1 租户平台')
    expect(wrapper.text()).not.toContain('找回密码')
    expect(wrapper.text()).not.toContain('注册')
    expect(wrapper.text()).not.toContain('选择租户')

    await fillForm('1 invalid', 'short')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createSession).not.toHaveBeenCalled()
    const fields = wrapper.findAllComponents(ElFormItem)
    expect(fields[0]?.classes()).toContain('is-error')
    expect(fields[1]?.classes()).toContain('is-error')
  })

  it('登录加载期间禁用并防重复提交，成功后规范化账号并安全回跳', async () => {
    await router.replace({
      name: 'login',
      query: { redirect: '/tenants/42?from=list' }
    })
    const pending = deferred<AuthSession>()
    vi.mocked(createSession).mockReturnValue(pending.promise)
    await fillForm(' Admin ', ' 12345678 ')

    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(createSession).toHaveBeenCalledTimes(1))
    await wrapper.get('form').trigger('submit')

    expect(createSession).toHaveBeenCalledWith('admin', ' 12345678 ')
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="login-button"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('登录')

    pending.resolve(session)
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-detail'), { timeout: 10_000 })
    expect(router.currentRoute.value.params.id).toBe('42')
    expect(router.currentRoute.value.query.from).toBe('list')
    wrapper.unmount()
  })

  it.each([
    [4011, 401, '账号或密码错误'],
    [4291, 429, '登录尝试过于频繁，请稍后重试']
  ])('登录失败 %i 显示统一错误并恢复提交能力', async (code, status, message) => {
    vi.mocked(createSession).mockRejectedValue(new ApiRequestError(message, code, status))
    await fillForm()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain(message)
    expect(router.currentRoute.value.name).toBe('login')
    expect(wrapper.get('[data-testid="login-button"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('展示服务端字段错误，并拒绝站外回跳', async () => {
    await router.replace({ name: 'login', query: { redirect: 'https://example.com/tenants' } })
    vi.mocked(createSession)
      .mockRejectedValueOnce(
        new ApiRequestError('请求参数错误', 4000, 400, { account: ['服务端账号错误'] })
      )
      .mockResolvedValueOnce(session)
    await fillForm()

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAllComponents(ElFormItem)[0]?.props('error')).toBe('服务端账号错误')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('tenant-list'), { timeout: 10_000 })
    expect(router.currentRoute.value.fullPath).toBe('/tenants')
    wrapper.unmount()
  })
})
