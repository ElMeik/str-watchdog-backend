import bcrypt from 'bcryptjs'
import '../config'
import { prisma } from '../lib/prisma'

async function main() {
  const email = process.env.TEMP_ADMIN_EMAIL?.toLowerCase().trim() ?? 'admin@strwatchdog.local'
  const password = process.env.TEMP_ADMIN_PASSWORD ?? 'TempAdmin123!'
  const passwordHash = await bcrypt.hash(password, 12)

  const customer = await prisma.customer.upsert({
    where: { email },
    update: {
      passwordHash,
      status: 'active',
    },
    create: {
      email,
      passwordHash,
      smoobuApiKeyEnc: '',
      status: 'active',
      checkTimeUtc: '06:00',
    },
    select: {
      email: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  console.log('[ADMIN] Temporary admin account ready')
  console.log(JSON.stringify({ email: customer.email, status: customer.status, password }, null, 2))
}

main()
  .catch((err) => {
    console.error('[ADMIN] Failed to create admin account')
    console.error(err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
