import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { AuthRequest } from '../middleware/auth'

const router = Router()

// GET /api/dashboard
router.get('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const [properties, activeListings, lastRun, weeklyResults] = await Promise.all([
      prisma.property.count({ where: { customerId, active: true } }),
      prisma.platformListing.count({
        where: { property: { customerId }, active: true },
      }),
      prisma.checkRun.findFirst({
        where: { customerId, status: 'completed' },
        orderBy: { finishedAt: 'desc' },
        select: { finishedAt: true },
      }),
      prisma.checkResult.findMany({
        where: {
          property: { customerId },
          checkDate: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        },
        select: { result: true, checkDate: true, propertyId: true, platformListingId: true },
      }),
    ])

    const openGaps = weeklyResults.filter(r => r.result === 'gap').length

    // System health: 100 = all match, decreases with gaps
    const totalChecks = weeklyResults.length
    const gapCount = weeklyResults.filter(r => r.result === 'gap').length
    const systemHealth = totalChecks === 0 ? 100 : Math.round(((totalChecks - gapCount) / totalChecks) * 100)

    // Critical gaps: distinct property+platform combos with recent gap
    const criticalGaps = await prisma.checkResult.findMany({
      where: {
        property: { customerId },
        result: 'gap',
        checkDate: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      include: {
        property: { select: { name: true } },
        platformListing: { select: { platform: true } },
      },
      orderBy: { checkDate: 'desc' },
      take: 20,
    })

    // Weekly trend: group by day for last 7 days
    const trendMap = new Map<string, { gaps: number; matches: number }>()
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = d.toISOString().slice(0, 10)
      trendMap.set(key, { gaps: 0, matches: 0 })
    }

    for (const r of weeklyResults) {
      const key = r.checkDate.toISOString().slice(0, 10)
      const entry = trendMap.get(key)
      if (entry) {
        if (r.result === 'gap') entry.gaps++
        if (r.result === 'match') entry.matches++
      }
    }

    const weeklyTrend = Array.from(trendMap.entries()).map(([date, v]) => ({ date, ...v }))

    res.json({
      systemHealth,
      totalProperties: properties,
      activeChannels: activeListings,
      openGaps,
      criticalGaps,
      lastCheckAt: lastRun?.finishedAt?.toISOString() ?? null,
      weeklyTrend,
    })
  } catch (err) {
    next(err)
  }
})

export default router
