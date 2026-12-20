const BATCH_SIZE = 500
const MAX_BATCHES_PER_TABLE = 10

export function createAuthCleanupService({ sessionRepository, loginThrottleRepository, database }) {
  return {
    async cleanup() {
      return database.withConnection(async (connection) => {
        const acquired = await sessionRepository.acquireCleanupLock(connection)
        if (!acquired) return { skipped: true, sessions: 0, throttles: 0 }
        try {
          const totals = { skipped: false, sessions: 0, throttles: 0 }
          for (const [key, deleteBatch] of [
            ['sessions', () => sessionRepository.deleteExpiredBatch(connection)],
            ['throttles', () => loginThrottleRepository.deleteExpiredBatch(connection)]
          ]) {
            for (let batch = 0; batch < MAX_BATCHES_PER_TABLE; batch += 1) {
              const deleted = await database.withTransaction(async () => deleteBatch(), { connection })
              totals[key] += deleted
              if (deleted < BATCH_SIZE) break
            }
          }
          return totals
        } finally {
          await sessionRepository.releaseCleanupLock(connection)
        }
      })
    }
  }
}
