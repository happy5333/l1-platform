import axios, { AxiosError } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import type { ApiResponse } from '../types/api'

declare module 'axios' {
  export interface AxiosRequestConfig {
    skipAuthRedirect?: boolean
  }
}

interface ErrorData {
  fieldErrors?: Record<string, string[]>
}

type UnauthorizedHandler = () => void | Promise<void>

const base = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`

export const apiBaseURL = `${base}api`

export const http = axios.create({
  baseURL: apiBaseURL,
  timeout: 10_000
})

let unauthorizedHandler: UnauthorizedHandler | null = null

export class ApiRequestError extends Error {
  readonly code: number
  readonly status?: number
  readonly fieldErrors: Record<string, string[]>

  constructor(
    message: string,
    code: number,
    status?: number,
    fieldErrors: Record<string, string[]> = {}
  ) {
    super(message)
    this.name = 'ApiRequestError'
    this.code = code
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

function parseFieldErrors(data: unknown): Record<string, string[]> {
  if (!data || typeof data !== 'object') return {}
  const candidate = (data as ErrorData).fieldErrors
  if (!candidate || typeof candidate !== 'object') return {}

  return Object.fromEntries(
    Object.entries(candidate).filter(
      (entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) && entry[1].every((message) => typeof message === 'string')
    )
  )
}

function fallbackMessage(code: number): string {
  const messages: Record<number, string> = {
    4000: '请求参数错误',
    4010: '请先登录',
    4011: '账号或密码错误',
    4030: '无权访问',
    4031: '请求来源不合法',
    4041: '租户不存在',
    4042: '集团不存在',
    4043: '应用不存在',
    4044: '授权不存在',
    4090: '租户编码已存在',
    4091: '集团编码已存在',
    4092: '集团已停用',
    4093: '集团下仍有租户，请先解除归属',
    4094: '数据异常，请联系管理员',
    4095: '应用编码已存在',
    4096: '主数据已停用，无法开通或恢复授权',
    4097: '主数据已停用，无法开通或恢复授权',
    4290: '请求过于频繁',
    4291: '登录尝试过于频繁，请稍后重试',
    5000: '服务器内部错误'
  }
  return messages[code] || '请求失败，请稍后重试'
}

function createError(data: unknown, code: number, status?: number): ApiRequestError {
  const envelope = data as Partial<ApiResponse<unknown>> | null
  const responseMessage = envelope && typeof envelope.message === 'string' ? envelope.message : ''
  const message = code === 5000 ? fallbackMessage(code) : responseMessage || fallbackMessage(code)
  return new ApiRequestError(message, code, status, parseFieldErrors(envelope?.data))
}

export function normalizeApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error
  if (!(error instanceof AxiosError)) {
    return new ApiRequestError('请求失败，请稍后重试', -1)
  }

  if (!error.response) {
    const message = error.code === 'ERR_CANCELED' ? '请求已取消' : '网络连接失败，请检查网络后重试'
    return new ApiRequestError(message, -1)
  }

  const envelope = error.response.data as Partial<ApiResponse<unknown>> | null
  const code = typeof envelope?.code === 'number' ? envelope.code : error.response.status
  return createError(error.response.data, code, error.response.status)
}

function handleUnauthorized(error: ApiRequestError, config: InternalAxiosRequestConfig): void {
  if (error.code !== 4010 || config.skipAuthRedirect || !unauthorizedHandler) return
  Promise.resolve(unauthorizedHandler()).catch(() => undefined)
}

http.interceptors.request.use((config) => {
  const method = config.method?.toUpperCase()
  if (method && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    config.headers.set('X-Origin', window.location.origin)
  }
  return config
})

http.interceptors.response.use(
  (response) => {
    const envelope = response.data as Partial<ApiResponse<unknown>> | null
    if (typeof envelope?.code === 'number' && envelope.code !== 0) {
      const error = createError(response.data, envelope.code, response.status)
      handleUnauthorized(error, response.config)
      return Promise.reject(error)
    }
    return response
  },
  (error: unknown) => {
    const apiError = normalizeApiError(error)
    if (error instanceof AxiosError && error.config) {
      handleUnauthorized(apiError, error.config)
    }
    return Promise.reject(apiError)
  }
)

export function getErrorMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : '请求失败，请稍后重试'
}
