const COOKIE_NAME = 'l1_session'
const MAX_AGE_SECONDS = 8 * 60 * 60

export function readSessionCookie(header) {
  if (typeof header !== 'string') return null
  let value = null
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0 || part.slice(0, separator).trim() !== COOKIE_NAME) continue
    if (value !== null) return null
    value = part.slice(separator + 1).trim()
  }
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null
  return Buffer.from(value, 'base64url').length === 32 ? value : null
}

function serialize(value, production, maxAge) {
  return [
    `${COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
    ...(production ? ['Secure'] : [])
  ].join('; ')
}

export function sessionCookie(rawToken, production) {
  return serialize(rawToken, production, MAX_AGE_SECONDS)
}

export function clearedSessionCookie(production) {
  return serialize('', production, 0)
}
