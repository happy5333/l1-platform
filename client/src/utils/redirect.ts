import type { Router } from 'vue-router'

const DEFAULT_REDIRECT = '/tenants'

export function resolveSafeRedirect(router: Router, value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value !== value.trim() ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  ) {
    return DEFAULT_REDIRECT
  }

  try {
    const resolved = router.resolve(value)
    if (
      resolved.name === 'tenant-list' ||
      resolved.name === 'tenant-detail' ||
      resolved.name === 'group-list' ||
      resolved.name === 'group-detail' ||
      resolved.name === 'app-list' ||
      resolved.name === 'app-detail'
    ) {
      return resolved.fullPath
    }
  } catch {
    return DEFAULT_REDIRECT
  }

  return DEFAULT_REDIRECT
}
