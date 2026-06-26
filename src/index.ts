import './config' // validate env vars first
import app from './app'
import { prisma } from './lib/prisma'
import { config } from './config'

const PORT = config.PORT

async function main() {
  await prisma.$connect()
  console.log('[DB] Connected to PostgreSQL')

  app.listen(PORT, () => {
    console.log(`[SERVER] STR Watchdog Backend running on port ${PORT}`)
    console.log(`[SERVER] Environment: ${config.NODE_ENV}`)
  })
}

main().catch(err => {
  console.error('[FATAL]', err)
  process.exit(1)
})

process.on('SIGTERM', async () => {
  console.log('[SERVER] SIGTERM received, shutting down...')
  await prisma.$disconnect()
  process.exit(0)
})
