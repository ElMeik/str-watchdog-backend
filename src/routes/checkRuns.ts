import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'

const router = Router()

// POST /api/check-runs
router.post('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { status: true },
    })

    if (customer?.status !== 'active') {
      res.status(422).json(
        apiError('NOT_ACTIVE', 'Check-Runs können erst gestartet werden wenn das Konto aktiv ist'),
      )
      return
    }

    const activeRun = await prisma.checkRun.findFirst({
      where: { customerId, status: 'running' },
    })

    if (activeRun) {
      const runningMinutes = (Date.now() - activeRun.startedAt.getTime()) / 60000
      // Stale run (> 15 min) is treated as failed; allow a new one
      if (runningMinutes < 15) {
        res.status(422).json(
          apiError('RUN_IN_PROGRESS', 'Ein Check-Run ist bereits aktiv. Bitte warten Sie.'),
        )
        return
      }
    }

    const run = await prisma.checkRun.create({
      data: { customerId, triggeredBy: 'manual' },
    })

    // The actual agent trigger goes via Hermes — we just create the DB record here.
    // Hermes polls for running check_runs and starts the VM accordingly.

    res.status(201).json({ runId: run.id })
  } catch (err) {
    next(err)
  }
})

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(10),
  offset: z.coerce.number().int().min(0).default(0),
})

// GET /api/check-runs
router.get('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest
    const { limit, offset } = listQuerySchema.parse(req.query)

    const [runs, total] = await Promise.all([
      prisma.checkRun.findMany({
        where: { customerId },
        orderBy: { startedAt: 'desc' },
        take: limit,
        skip: offset,
        select: {
          id: true,
          triggeredBy: true,
          status: true,
          startedAt: true,
          finishedAt: true,
          errorMessage: true,
          _count: { select: { results: true } },
        },
      }),
      prisma.checkRun.count({ where: { customerId } }),
    ])

    res.json({ runs, total, limit, offset })
  } catch (err) {
    next(err)
  }
})

// GET /api/check-runs/:runId
router.get('/:runId', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as AuthRequest
    const { runId } = req.params

    const run = await prisma.checkRun.findFirst({
      where: { id: runId, customerId },
      include: {
        results: {
          include: {
            platformListing: { select: { platform: true, listingUrl: true } },
            property: { select: { name: true, smoobuApartmentId: true } },
          },
          orderBy: [{ propertyId: 'asc' }, { checkDate: 'asc' }],
        },
      },
    })

    if (!run) {
      res.status(404).json(apiError('NOT_FOUND', 'Check-Run nicht gefunden'))
      return
    }

    res.json(run)
  } catch (err) {
    next(err)
  }
})

export default router
