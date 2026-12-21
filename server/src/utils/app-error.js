export class AppError extends Error {
  constructor({ statusCode, code, message, data = null, isOperational = true, cause }) {
    super(message, { cause })
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    this.data = data
    this.isOperational = isOperational
  }
}

export const errors = {
  badRequest: (data = null, message = '请求参数错误') => new AppError({ statusCode: 400, code: 4000, message, data }),
  unauthenticated: () => new AppError({ statusCode: 401, code: 4010, message: '请先登录' }),
  invalidCredentials: () => new AppError({ statusCode: 401, code: 4011, message: '账号或密码错误' }),
  forbidden: () => new AppError({ statusCode: 403, code: 4030, message: '无权访问' }),
  invalidOrigin: () => new AppError({ statusCode: 403, code: 4031, message: '请求来源不合法' }),
  tenantNotFound: () => new AppError({ statusCode: 404, code: 4041, message: '租户不存在' }),
  groupNotFound: () => new AppError({ statusCode: 404, code: 4042, message: '集团不存在' }),
  tenantCodeConflict: () => new AppError({ statusCode: 409, code: 4090, message: '租户编码已存在' }),
  groupCodeConflict: () => new AppError({ statusCode: 409, code: 4091, message: '集团编码已存在' }),
  groupDisabled: () => new AppError({ statusCode: 409, code: 4092, message: '集团已停用' }),
  groupHasTenants: () => new AppError({ statusCode: 409, code: 4093, message: '集团下仍有租户，请先解除归属' }),
  groupDataInconsistent: () => new AppError({ statusCode: 409, code: 4094, message: '数据异常，请联系管理员' }),
  appNotFound: () => new AppError({ statusCode: 404, code: 4043, message: '应用不存在' }),
  grantNotFound: () => new AppError({ statusCode: 404, code: 4044, message: '授权不存在' }),
  appCodeConflict: () => new AppError({ statusCode: 409, code: 4095, message: '应用编码已存在' }),
  tenantDisabled: () => new AppError({ statusCode: 409, code: 4096, message: '租户已停用，无法开通或恢复授权' }),
  appDisabled: () => new AppError({ statusCode: 409, code: 4097, message: '应用已停用，无法开通或恢复授权' }),
  loginThrottled: () => new AppError({ statusCode: 429, code: 4291, message: '登录尝试过于频繁，请稍后重试' })
}
