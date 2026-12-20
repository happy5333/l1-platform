import pino from 'pino'

export function createLogger(level = 'info') {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'password',
        'passwordHash',
        'password_hash',
        'token',
        'rawToken',
        'tokenHash',
        'token_hash',
        'cookie',
        'SESSION_SECRET',
        'DB_PASSWORD'
      ],
      censor: '[Redacted]'
    }
  })
}

export const logger = createLogger()
