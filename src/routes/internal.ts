import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { decrypt } from '../lib/crypto'
import { apiError } from '../lib/apiError'
import { sendGapAlert, sendMappingNotification, sendOnboardingConfirmation } from '../services/emailService'

const router = Router()

const agentResultSchema = z.object({
  customerId: z.string(),
  runId: z.string(),
  completedAt: z.string(),
  status: z.enum(['completed', 'failed']),
  errorMessage: z.string().optional(),
  results: z
    .array(
      z.object({
        propertyId: z.string(),
        platformListingId: z.string(),
        checkDate: z.string(),
        smoobuStatus: z.string(),
        platformStatus: z.string(),
        result: z.enum(['match', 'gap', 'mapping']),
        notes: z.string().optional(),
      }),
    )
    .default([]),
  summary: z.object({
    totalChecks: z.number(),
    gaps: z.number(),
    mappings: z.number(),
    matches: z.number(),
  }),
})

// POST /internal/check-result — called by Hermes after agent completes
router.post('/check-result', async (req, res, next) => {
  try {
    const body = agentResultSchema.parse(req.body)

    const run = await prisma.checkRun.findUnique({
      where: { id: body.runId },
      select: { id: true, customerId: true, status: true, triggeredBy: true },
    })

    if (!run) {
      res.status(404).json(apiError('NOT_FOUND', 'CheckRun nicht gefunden'))
      return
    }

    if (run.customerId !== body.customerId) {
      res.status(403).json(apiError('FORBIDDEN', 'customerId stimmt nicht überein'))
      return
    }

    if (body.status === 'failed') {
      await prisma.checkRun.update({
        where: { id: body.runId },
        data: {
          status: 'failed',
          finishedAt: new Date(body.completedAt),
          errorMessage: body.errorMessage ?? 'Agent hat einen Fehler gemeldet',
        },
      })

      // Onboarding-Fehler: Kunden zurück auf 'error' setzen
      if (run.triggeredBy === 'onboarding') {
        await prisma.customer.update({
          where: { id: body.customerId },
          data: { status: 'error' },
        }).catch(err => console.error('[INTERNAL] Kunden-Status-Update fehlgeschlagen:', err))
      }

      res.json({ ok: true })
      return
    }

    // Write results and complete the run in one transaction
    await prisma.$transaction([
      prisma.checkResult.createMany({
        data: body.results.map(r => ({
          runId: body.runId,
          propertyId: r.propertyId,
          platformListingId: r.platformListingId,
          checkDate: new Date(r.checkDate),
          smoobuStatus: r.smoobuStatus,
          platformStatus: r.platformStatus,
          result: r.result,
          notes: r.notes,
        })),
        skipDuplicates: true,
      }),
      prisma.checkRun.update({
        where: { id: body.runId },
        data: { status: 'completed', finishedAt: new Date(body.completedAt) },
      }),
    ])

    // Nach erfolgreichem Onboarding: Kunden aktivieren + Bestätigungsmail
    if (run.triggeredBy === 'onboarding') {
      activateCustomerAfterOnboarding(body.customerId).catch(err =>
        console.error('[INTERNAL] Kunden-Aktivierung fehlgeschlagen:', err),
      )
    }

    // Alert-Auswertung (async, non-blocking)
    evaluateAndNotify(body.runId, body.customerId).catch(err =>
      console.error('[ALERT]', err),
    )

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

async function activateCustomerAfterOnboarding(customerId: string): Promise<void> {
  const customer = await prisma.customer.findUnique({ where: { id: customerId } })
  if (!customer || customer.status === 'active') return

  await prisma.customer.update({
    where: { id: customerId },
    data: { status: 'active' },
  })

  await sendOnboardingConfirmation(customer).catch(err =>
    console.error('[INTERNAL] Onboarding-Mail fehlgeschlagen:', err),
  )

  console.log(`[INTERNAL] Kunden ${customerId} aktiviert`)
}

async function evaluateAndNotify(runId: string, customerId: string): Promise<void> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
  })
  if (!customer) return

  // Check we haven't already sent notifications for this run
  const existingNotification = await prisma.notification.findFirst({
    where: { runId },
  })
  if (existingNotification) return

  const results = await prisma.checkResult.findMany({
    where: { runId },
  })

  const gaps = results.filter(r => r.result === 'gap')
  const mappings = results.filter(r => r.result === 'mapping')

  if (gaps.length > 0 && customer.notifyOnGap) {
    await sendGapAlert(customer, runId, gaps)
    await prisma.notification.create({
      data: {
        customerId,
        runId,
        subject: `${gaps.length} Verfügbarkeitslücke(n) entdeckt`,
        gapCount: gaps.length,
        mappingCount: 0,
      },
    })
  }

  if (mappings.length > 0 && customer.notifyOnMapping) {
    await sendMappingNotification(customer, runId, mappings)
    if (gaps.length === 0) {
      await prisma.notification.create({
        data: {
          customerId,
          runId,
          subject: `${mappings.length} Statushinweis(e)`,
          gapCount: 0,
          mappingCount: mappings.length,
        },
      })
    }
  }
}

export default router
