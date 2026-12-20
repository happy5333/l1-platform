import { hashPassword } from '../utils/crypto.js'

export function createAdminBootstrapService({
  adminRepository,
  database,
  passwordHasher = hashPassword
}) {
  return {
    async initialize({ account, password }) {
      const passwordHash = await passwordHasher(password)
      return database.withConnection(async (connection) => {
        const acquired = await adminRepository.acquireBootstrapLock(connection)
        if (!acquired) throw new Error('ADMIN_BOOTSTRAP_LOCK_UNAVAILABLE')
        try {
          return await database.withTransaction(async () => {
            if (await adminRepository.countForBootstrap(connection) !== 0) {
              throw new Error('ADMIN_ALREADY_EXISTS')
            }
            return adminRepository.insert(connection, { account, passwordHash })
          }, { connection })
        } finally {
          await adminRepository.releaseBootstrapLock(connection)
        }
      })
    }
  }
}
