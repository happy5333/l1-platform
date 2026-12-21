import { ApiRequestError } from '../api/http'
import { t } from './index'
import type { AppFormField } from '../types/app'
import type { GroupFormField } from '../types/group'

function isForbidden(error: ApiRequestError): boolean {
  return error.code === 4030 || error.status === 403
}

export function isRetryableGroupError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return true
  return error.code === -1 || error.code === 5000 || (error.status ?? 0) >= 500
}

export function getGroupListErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (isForbidden(error)) {
      return t('group.errors.forbidden')
    }
    if (error.code === -1) {
      return t('group.errors.network')
    }
  }
  return t('group.errors.unknown')
}

export function getGroupReadErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('group.errors.invalidRequest')
    if (error.code === 4042) return t('group.errors.notFound')
    if (error.code === 4094) return t('group.errors.inconsistent')
    if (isForbidden(error)) return t('group.errors.readForbidden')
    if (error.code === -1) return t('group.errors.network')
  }
  return t('group.errors.readUnknown')
}

export function getGroupActionErrorMessage(error: unknown, tenantCount = 0): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('group.errors.invalidRequest')
    if (error.code === 4091) return t('group.errors.codeConflict')
    if (error.code === 4092) return t('group.errors.disabled')
    if (error.code === 4093) return t('group.errors.hasTenants', { count: tenantCount })
    if (error.code === 4094) return t('group.errors.inconsistent')
    if (error.code === 4042) return t('group.errors.notFound')
    if (isForbidden(error)) return t('group.errors.forbiddenOperation')
    if (error.code === -1) return t('group.errors.network')
  }
  return t('group.errors.operationUnknown')
}

export function getTenantGroupErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('group.errors.invalidRequest')
    if (error.code === 4041) return t('group.errors.tenantNotFound')
    if (error.code === 4042) return t('group.errors.notFound')
    if (error.code === 4092) return t('group.errors.disabled')
    if (error.code === 4094) return t('group.errors.inconsistent')
    if (isForbidden(error)) return t('group.errors.forbiddenOperation')
    if (error.code === -1) return t('group.errors.network')
  }
  return t('group.errors.operationUnknown')
}

export function getTenantGroupFieldErrors(error: unknown): Record<string, string[]> {
  if (!(error instanceof ApiRequestError) || error.code !== 4000) return {}
  if (!error.fieldErrors.groupIds?.length) return {}
  return { groupIds: [t('group.validation.groupIdsInvalid')] }
}

export function getGroupFormFieldErrors(error: unknown): Partial<Record<GroupFormField, string>> {
  if (!(error instanceof ApiRequestError)) return {}
  if (error.code === 4091) return { code: t('group.errors.codeConflict') }
  if (error.code !== 4000) return {}

  const result: Partial<Record<GroupFormField, string>> = {}
  if (error.fieldErrors.code?.length) result.code = t('group.validation.codePattern')
  if (error.fieldErrors.name?.length) result.name = t('group.validation.nameLength')
  if (error.fieldErrors.remark?.length) result.remark = t('group.validation.remarkLength')
  return result
}

export function isRetryableAppError(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return true
  return error.code === -1 || error.code === 5000 || (error.status ?? 0) >= 500
}

export function getAppListErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (isForbidden(error)) return t('app.errors.forbidden')
    if (error.code === -1) return t('app.errors.network')
  }
  return t('app.errors.unknown')
}

export function getAppReadErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('app.errors.invalidRequest')
    if (error.code === 4043) return t('app.errors.notFound')
    if (isForbidden(error)) return t('app.errors.readForbidden')
    if (error.code === -1) return t('app.errors.network')
  }
  return t('app.errors.readUnknown')
}

export function getAppActionErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('app.errors.invalidRequest')
    if (error.code === 4043) return t('app.errors.notFound')
    if (error.code === 4095) return t('app.errors.codeConflict')
    if (error.code === 4290) return t('app.errors.rateLimited')
    if (isForbidden(error)) return t('app.errors.forbiddenOperation')
    if (error.code === -1) return t('app.errors.network')
  }
  return t('app.errors.operationUnknown')
}

export function getAppFormFieldErrors(error: unknown): Partial<Record<AppFormField, string>> {
  if (!(error instanceof ApiRequestError)) return {}
  if (error.code === 4095) return { code: t('app.errors.codeConflict') }
  if (error.code !== 4000) return {}

  const result: Partial<Record<AppFormField, string>> = {}
  if (error.fieldErrors.code?.length) result.code = t('app.validation.codePattern')
  if (error.fieldErrors.name?.length) result.name = t('app.validation.nameLength')
  if (error.fieldErrors.remark?.length) result.remark = t('app.validation.remarkLength')
  return result
}

export function getAppGrantListErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('grant.errors.invalidRequest')
    if (error.code === 4041) return t('grant.errors.tenantNotFound')
    if (error.code === 4043) return t('grant.errors.appNotFound')
    if (isForbidden(error)) return t('grant.errors.forbidden')
    if (error.code === -1) return t('grant.errors.network')
  }
  return t('grant.errors.readUnknown')
}

export function getAppGrantActionErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 4000) return t('grant.errors.invalidRequest')
    if (error.code === 4041) return t('grant.errors.tenantNotFound')
    if (error.code === 4043) return t('grant.errors.appNotFound')
    if (error.code === 4044) return t('grant.errors.grantNotFound')
    if (error.code === 4096) return t('grant.errors.tenantDisabled')
    if (error.code === 4097) return t('grant.errors.appDisabled')
    if (error.code === 4290) return t('grant.errors.rateLimited')
    if (isForbidden(error)) return t('grant.errors.forbiddenOperation')
    if (error.code === -1) return t('grant.errors.network')
  }
  return t('grant.errors.operationUnknown')
}

export function getAppGrantFieldError(error: unknown, field: 'appId' | 'tenantId'): string {
  if (!(error instanceof ApiRequestError) || error.code !== 4000) return ''
  if (!error.fieldErrors[field]?.length) return ''
  return t(field === 'appId' ? 'grant.validation.appRequired' : 'grant.validation.tenantRequired')
}
