import { createRouter, createMemoryHistory } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { resolveSafeRedirect } from '../src/utils/redirect'

const page = { template: '<div />' }

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: page },
      { path: '/tenants', name: 'tenant-list', component: page },
      { path: '/tenants/:id', name: 'tenant-detail', component: page },
      { path: '/:pathMatch(.*)*', redirect: '/tenants' }
    ]
  })
}

describe('resolveSafeRedirect', () => {
  it('保留本应用租户列表和详情路径及其查询参数', () => {
    const router = createTestRouter()

    expect(resolveSafeRedirect(router, '/tenants?keyword=acme&page=2')).toBe(
      '/tenants?keyword=acme&page=2'
    )
    expect(resolveSafeRedirect(router, '/tenants/18446744073709551615')).toBe(
      '/tenants/18446744073709551615'
    )
  })

  it.each([
    'https://example.com/tenants',
    '//example.com/tenants',
    '/tenants\\..\\login',
    '\\tenants',
    '/login',
    '/unknown',
    '/tenants/1/extra',
    '',
    null,
    ['/tenants']
  ])('拒绝非法或站外回跳 %j，并回退到租户列表', (value) => {
    const router = createTestRouter()
    expect(resolveSafeRedirect(router, value)).toBe('/tenants')
  })
})
