import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'

const router = Router()

// GET /api/properties
router.get('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const properties = await prisma.property.findMany({
      where: { customerId, active: true },
      include: {
        platformListings: {
          where: { active: true },
          select: {
            id: true,
            platform: true,
            listingUrl: true,
            listingId: true,
            validated: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    res.json(properties)
  } catch (err) {
    next(err)
  }
})

const createPropertySchema = z.object({
  smoobuApartmentId: z.number().int().positive(),
  name: z.string().min(1).max(200),
})

// POST /api/properties
router.post('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest
    const body = createPropertySchema.parse(req.body)

    const existing = await prisma.property.findUnique({
      where: {
        customerId_smoobuApartmentId: {
          customerId,
          smoobuApartmentId: body.smoobuApartmentId,
        },
      },
    })

    if (existing) {
      if (!existing.active) {
        const reactivated = await prisma.property.update({
          where: { id: existing.id },
          data: { active: true, name: body.name },
        })
        res.status(200).json(reactivated)
        return
      }
      res.status(409).json(apiError('ALREADY_EXISTS', 'Dieses Objekt ist bereits angelegt'))
      return
    }

    const property = await prisma.property.create({
      data: { customerId, ...body },
    })

    res.status(201).json(property)
  } catch (err) {
    next(err)
  }
})

// DELETE /api/properties/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as AuthRequest
    const { id } = req.params

    const property = await prisma.property.findFirst({
      where: { id, customerId },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    await prisma.$transaction([
      prisma.platformListing.updateMany({
        where: { propertyId: id },
        data: { active: false },
      }),
      prisma.property.update({
        where: { id },
        data: { active: false },
      }),
    ])

    res.json({ message: 'Objekt deaktiviert' })
  } catch (err) {
    next(err)
  }
})

type RiskLevel = 'critical' | 'high' | 'medium' | 'low'
type SyncStatus = 'live' | 'partial' | 'delayed'

function computeRisk(recentResults: { result: string }[]): RiskLevel {
  const gaps = recentResults.filter((r) => r.result === 'gap').length
  const mappings = recentResults.filter((r) => r.result === 'mapping').length
  if (gaps >= 2) return 'critical'
  if (gaps === 1) return 'high'
  if (mappings >= 1) return 'medium'
  return 'low'
}

function computeSyncStatus(
  listings: { validated: boolean }[],
  lastResultAt: Date | null,
): SyncStatus {
  if (listings.length === 0 || listings.some((l) => !l.validated)) return 'partial'
  if (!lastResultAt) return 'partial'
  const hoursSince = (Date.now() - lastResultAt.getTime()) / (1000 * 60 * 60)
  if (hoursSince > 48) return 'delayed'
  return 'live'
}

// GET /api/properties/overview
router.get('/overview', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const properties = await prisma.property.findMany({
      where: { customerId, active: true },
      include: {
        platformListings: {
          where: { active: true },
          select: { id: true, platform: true, listingUrl: true, validated: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    })

    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000)

    const recentResults = await prisma.checkResult.findMany({
      where: { property: { customerId }, checkDate: { gte: since7d } },
      select: {
        propertyId: true,
        platformListingId: true,
        result: true,
        checkDate: true,
        notes: true,
        platformListing: { select: { platform: true } },
      },
      orderBy: { checkDate: 'asc' },
    })

    const resultsByProperty = new Map<string, typeof recentResults>()
    for (const r of recentResults) {
      const arr = resultsByProperty.get(r.propertyId) ?? []
      arr.push(r)
      resultsByProperty.set(r.propertyId, arr)
    }

    const properties24h = recentResults.filter((r) => r.checkDate >= since24h)

    const enriched = properties.map((p) => {
      const propResults = resultsByProperty.get(p.id) ?? []
      const last24h = propResults.filter((r) => r.checkDate >= since24h)
      const lastResultAt = propResults.length
        ? propResults[propResults.length - 1].checkDate
        : null

      return {
        id: p.id,
        name: p.name,
        location: p.location,
        createdAt: p.createdAt,
        platformListings: p.platformListings,
        riskLevel: computeRisk(last24h.length ? last24h : propResults),
        syncStatus: computeSyncStatus(p.platformListings, lastResultAt),
        lastSyncAt: lastResultAt?.toISOString() ?? null,
      }
    })

    const monitored = properties.length
    const atRisk = enriched.filter((p) => p.riskLevel !== 'low').length
    const activeIssues = properties24h.filter(
      (r) => r.result === 'gap' || r.result === 'mapping',
    ).length
    const criticalIssues = properties24h.filter((r) => r.result === 'gap').length

    const totalChannels = properties.reduce((sum, p) => sum + p.platformListings.length, 0)
    const healthyChannels = enriched.reduce((sum, p) => {
      const propLast24h = (resultsByProperty.get(p.id) ?? []).filter(
        (r) => r.checkDate >= since24h,
      )
      const brokenListingIds = new Set(
        propLast24h.filter((r) => r.result === 'gap').map((r) => r.platformListingId),
      )
      return sum + p.platformListings.filter((l) => !brokenListingIds.has(l.id)).length
    }, 0)

    // avg resolution time: gap -> next match for same property+listing
    const byListing = new Map<string, typeof recentResults>()
    for (const r of recentResults) {
      const key = r.propertyId + ':' + r.platformListingId
      const arr = byListing.get(key) ?? []
      arr.push(r)
      byListing.set(key, arr)
    }
    const resolutionsMs: number[] = []
    for (const arr of byListing.values()) {
      for (let i = 0; i < arr.length - 1; i++) {
        if (arr[i].result === 'gap' && arr[i + 1].result === 'match') {
          resolutionsMs.push(arr[i + 1].checkDate.getTime() - arr[i].checkDate.getTime())
        }
      }
    }
    const avgResolutionMinutes = resolutionsMs.length
      ? Math.round(resolutionsMs.reduce((a, b) => a + b, 0) / resolutionsMs.length / 60000)
      : null

    res.json({
      stats: {
        monitored,
        atRisk,
        activeIssues,
        criticalIssues,
        healthyChannels,
        totalChannels,
        avgResolutionMinutes,
      },
      properties: enriched,
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/properties/:id/overview
router.get('/:id/overview', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as AuthRequest
    const { id } = req.params

    const property = await prisma.property.findFirst({
      where: { id, customerId },
      include: {
        platformListings: { where: { active: true } },
      },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000)

    const recentResults = await prisma.checkResult.findMany({
      where: { propertyId: id, checkDate: { gte: since7d } },
      include: { platformListing: { select: { platform: true } } },
      orderBy: { checkDate: 'desc' },
    })

    const last24h = recentResults.filter((r) => r.checkDate >= since24h)
    const lastResultAt = recentResults.length ? recentResults[0].checkDate : null

    const issues = recentResults
      .filter((r) => r.result === 'gap' || r.result === 'mapping')
      .slice(0, 10)
      .map((r) => ({
        id: r.id,
        category: r.result === 'gap' ? 'Verfügbarkeits-Lücke' : 'Mapping-Konflikt',
        severity: r.result === 'gap' ? 'high' : 'medium',
        platform: r.platformListing.platform,
        checkDate: r.checkDate.toISOString(),
        notes: r.notes,
      }))

    res.json({
      id: property.id,
      name: property.name,
      location: property.location,
      smoobuApartmentId: property.smoobuApartmentId,
      platformListings: property.platformListings,
      riskLevel: computeRisk(last24h.length ? last24h : recentResults),
      syncStatus: computeSyncStatus(property.platformListings, lastResultAt),
      lastSyncAt: lastResultAt?.toISOString() ?? null,
      issues,
    })
  } catch (err) {
    next(err)
  }
})

const resultsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
})

// GET /api/properties/:id/results
router.get('/:id/results', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as AuthRequest
    const { id } = req.params
    const { days } = resultsQuerySchema.parse(req.query)

    const property = await prisma.property.findFirst({
      where: { id, customerId },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const since = new Date()
    since.setDate(since.getDate() - days)

    const results = await prisma.checkResult.findMany({
      where: {
        propertyId: id,
        checkDate: { gte: since },
      },
      include: {
        platformListing: { select: { platform: true, listingUrl: true } },
        run: { select: { triggeredBy: true, status: true, startedAt: true } },
      },
      orderBy: { checkDate: 'desc' },
    })

    res.json(results)
  } catch (err) {
    next(err)
  }
})

export default router
