import { describe, expect, it } from 'vitest'
import { ApiRequestError } from '../src/api/http'
import { messages, t } from '../src/i18n'
import {
  getAppActionErrorMessage,
  getAppFormFieldErrors,
  getAppGrantActionErrorMessage,
  getAppGrantFieldError,
  getAppGrantListErrorMessage,
  getAppListErrorMessage,
  getAppReadErrorMessage,
  isRetryableAppError
} from '../src/i18n/errors'

describe('应用与授权 i18n 资源', () => {
  it('三语键集合完全一致，zh-TW 与 en-US 作为占位回退 zh-CN', () => {
    const zhCN = messages['zh-CN']
    const zhKeys = Object.keys(zhCN).sort()

    for (const locale of ['zh-TW', 'en-US'] as const) {
      expect(Object.keys(messages[locale]).sort()).toEqual(zhKeys)
      expect(messages[locale]).toEqual(zhCN)
    }
    expect(t('app.nav')).toBe('应用管理')
    expect(t('grant.list.title')).toBe('应用授权')
  })

  it('按业务码映射独立文案，不读取响应 data', () => {
    const tenantDisabled = getAppGrantActionErrorMessage(
      new ApiRequestError('任意服务端文案 A', 4096, 409)
    )
    const appDisabled = getAppGrantActionErrorMessage(
      new ApiRequestError('任意服务端文案 B', 4097, 409)
    )
    const grantNotFound = getAppGrantActionErrorMessage(
      new ApiRequestError('任意服务端文案 C', 4044, 404)
    )
    const appNotFound = getAppGrantActionErrorMessage(
      new ApiRequestError('任意服务端文案 D', 4043, 404)
    )

    expect(tenantDisabled).toBe(t('grant.errors.tenantDisabled'))
    expect(appDisabled).toBe(t('grant.errors.appDisabled'))
    expect(grantNotFound).toBe(t('grant.errors.grantNotFound'))
    expect(appNotFound).toBe(t('grant.errors.appNotFound'))
    expect(new Set([tenantDisabled, appDisabled, grantNotFound, appNotFound]).size).toBe(4)
    expect(tenantDisabled).not.toContain('任意服务端文案')
  })

  it('4096/4097 只在开通与恢复场景出现，应用列表与启停不误用主数据文案', () => {
    expect(getAppListErrorMessage(new ApiRequestError('任意文案', 4096, 409))).toBe(
      t('app.errors.unknown')
    )
    expect(getAppActionErrorMessage(new ApiRequestError('任意文案', 4095, 409))).toBe(
      t('app.errors.codeConflict')
    )
    expect(getAppGrantListErrorMessage(new ApiRequestError('任意文案', 4043, 404))).toBe(
      t('grant.errors.appNotFound')
    )
  })

  it('字段错误按响应 fieldErrors 定位，编码冲突落到编码字段', () => {
    expect(
      getAppFormFieldErrors(new ApiRequestError('编码冲突', 4095, 409))
    ).toEqual({ code: t('app.errors.codeConflict') })

    expect(
      getAppFormFieldErrors(
        new ApiRequestError('参数错误', 4000, 400, { code: ['bad'], remark: ['too long'] })
      )
    ).toEqual({
      code: t('app.validation.codePattern'),
      remark: t('app.validation.remarkLength')
    })

    expect(getAppGrantFieldError(new ApiRequestError('参数错误', 4000, 400, { appId: ['x'] }), 'appId')).toBe(
      t('grant.validation.appRequired')
    )
    expect(
      getAppGrantFieldError(new ApiRequestError('参数错误', 4000, 400, { tenantId: ['x'] }), 'tenantId')
    ).toBe(t('grant.validation.tenantRequired'))
    expect(getAppGrantFieldError(new ApiRequestError('参数错误', 4000, 400), 'appId')).toBe('')
  })

  it('详情 4043 使用应用不存在文案，网络与权限错误可行动', () => {
    expect(getAppReadErrorMessage(new ApiRequestError('任意文案', 4043, 404))).toBe(
      t('app.errors.notFound')
    )
    expect(getAppReadErrorMessage(new ApiRequestError('任意文案', -1))).toBe(
      t('app.errors.network')
    )
    expect(getAppListErrorMessage(new ApiRequestError('任意文案', 4030, 403))).toBe(
      t('app.errors.forbidden')
    )
    expect(isRetryableAppError(new ApiRequestError('任意文案', -1))).toBe(true)
    expect(isRetryableAppError(new ApiRequestError('任意文案', 4030, 403))).toBe(false)
  })
})
