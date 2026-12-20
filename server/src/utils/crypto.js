import argon2 from 'argon2'
import { createHmac, randomBytes } from 'node:crypto'
import ipaddr from 'ipaddr.js'

export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
  hashLength: 32
})

export async function hashPassword(password) {
  return argon2.hash(password, { ...ARGON2_OPTIONS, salt: randomBytes(16) })
}

export function verifyPassword(passwordHash, password) {
  return argon2.verify(passwordHash, password, { type: argon2.argon2id })
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(secret, rawToken) {
  return createHmac('sha256', secret).update(rawToken, 'utf8').digest('hex')
}

export function normalizeIp(rawIp) {
  if (typeof rawIp !== 'string' || rawIp.includes('%')) {
    throw new Error('Invalid source IP')
  }
  let address = ipaddr.parse(rawIp)
  if (address.kind() === 'ipv6' && address.isIPv4MappedAddress()) {
    address = address.toIPv4Address()
  }
  return address.kind() === 'ipv4' ? address.toString() : address.toString().toLowerCase()
}

export function buildLoginScopes(account, ip) {
  return {
    ip: { scopeType: 'ip', scopeKey: `ip:${ip}` },
    accountIp: { scopeType: 'account_ip', scopeKey: `account-ip:${account}|${ip}` }
  }
}
