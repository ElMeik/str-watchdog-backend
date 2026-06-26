import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'

const router = Router()

// GET /api/me
router.get('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        email: true,
        smoobuCustomerId: true,
        orgoVmId: true,
        status: true,
        checkTimeUtc: true,
        alertEmail: true,
        notifyOnGap: true,
        notifyOnMapping: true,
        createdAt: true,
        updatedAt: true,
        // smoobuApiKeyEnc intentionally excluded
      },
    })

    if (!customer) {
      res.status(404).json(apiError('NOT_FOUND', 'Kundenkonto nicht gefunden'))
      return
    }

    res.json(customer)
  } catch (err) {
    next(err)
  }
})

const updateMeSchema = z.object({
  checkTimeUtc: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  notifyOnGap: z.boolean().optional(),
  notifyOnMapping: z.boolean().optional(),
  alertEmail: z.string().email().nullable().optional(),
})

// PUT /api/me
router.put('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest
    const body = updateMeSchema.parse(req.body)

    const customer = await prisma.customer.update({
      where: { id: customerId },
      data: body,
      select: {
        id: true,
        email: true,
        smoobuCustomerId: true,
        status: true,
        checkTimeUtc: true,
        alertEmail: true,
        notifyOnGap: true,
        notifyOnMapping: true,
        updatedAt: true,
      },
    })

    res.json(customer)
  } catch (err) {
    next(err)
  }
})

// DELETE /api/me — DSGVO Hard-Delete
router.delete('/', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    // Cascade delete via transaction in dependency order
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { customerId } }),
      prisma.checkResult.deleteMany({
        where: { run: { customerId } },
      }),
      prisma.checkRun.deleteMany({ where: { customerId } }),
      prisma.platformListing.deleteMany({
        where: { property: { customerId } },
      }),
      prisma.property.deleteMany({ where: { customerId } }),
      prisma.customer.delete({ where: { id: customerId } }),
    ])

    res.status(200).json({ message: 'Konto und alle Daten wurden vollständig gelöscht.' })
  } catch (err) {
    next(err)
  }
})

export default router
