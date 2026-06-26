import { prisma } from '../lib/prisma'

async function main() {
  const customers = await prisma.customer.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      email: true,
      status: true,
      smoobuCustomerId: true,
      orgoVmId: true,
      checkTimeUtc: true,
      notifyOnGap: true,
      notifyOnMapping: true,
      createdAt: true,
      updatedAt: true,
      properties: {
        select: {
          id: true,
          name: true,
          active: true,
          smoobuApartmentId: true,
          platformListings: {
            select: {
              id: true,
              platform: true,
              active: true,
              validated: true,
              listingUrl: true,
            },
          },
        },
      },
    },
  })

  process.stdout.write(JSON.stringify(customers, null, 2) + '\n')
}

main()
  .catch(err => {
    console.error('[EXPORT_CUSTOMERS] Failed:', err)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
