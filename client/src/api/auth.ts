import { http } from './http'
import type { ApiResponse } from '../types/api'
import type { AuthSession } from '../types/auth'

export async function createSession(account: string, password: string): Promise<AuthSession> {
  const response = await http.post<ApiResponse<AuthSession>>('/auth/sessions', { account, password })
  return response.data.data
}

export async function getCurrentSession(): Promise<AuthSession> {
  const response = await http.get<ApiResponse<AuthSession>>('/auth/sessions/current', {
    skipAuthRedirect: true
  })
  return response.data.data
}

export async function deleteCurrentSession(): Promise<void> {
  await http.delete<ApiResponse<null>>('/auth/sessions/current')
}
