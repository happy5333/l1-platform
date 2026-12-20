export interface PlatformAdmin {
  id: string
  account: string
}

export interface AuthSession {
  admin: PlatformAdmin
  absoluteExpiresAt: string
}
