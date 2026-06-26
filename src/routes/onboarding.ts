import { Router } from 'express'
import { Platform } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { AuthRequest } from '../middleware/auth'

const router = Router()

type OnboardingStep =
  | 'smoobu_connect'   // no Smoobu API key yet
  | 'properties_select' // key set, but no properties added
  | 'listings_validate' // properties exist, some need validated listings
  | 'complete'          // everything done, waiting for VM provisioning

interface PendingListing {
  propertyId: string
  propertyName: string
  missingPlatforms: Platform[]
  unvalidatedListings: Array<{ id: string; platform: Platform; listingUrl: string }>
}

interface OnboardingStatusResponse {
  step: OnboardingStep
  customerStatus: string
  smoobuConnected: boolean
  propertiesCount: number
  pendingListings: PendingListing[]
  isReadyForProvisioning: boolean
}

// GET /api/onboarding/status
// Returns the current onboarding step so the frontend can resume at the right screen.
router.get('/status', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        status: true,
        smoobuApiKeyEnc: true,
      },
    })

    if (!customer) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Kundenkonto nicht gefunden' })
      return
    }

    const smoobuConnected = !!customer.smoobuApiKeyEnc

    if (!smoobuConnected) {
      const response: OnboardingStatusResponse = {
        step: 'smoobu_connect',
        customerStatus: customer.status,
        smoobuConnected: false,
        propertiesCount: 0,
        pendingListings: [],
        isReadyForProvisioning: false,
      }
      res.json(response)
      return
    }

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

    if (properties.length === 0) {
      const response: OnboardingStatusResponse = {
        step: 'properties_select',
        customerStatus: customer.status,
        smoobuConnected: true,
        propertiesCount: 0,
        pendingListings: [],
        isReadyForProvisioning: false,
      }
      res.json(response)
      return
    }

    // Check each property for listing completeness
    const pendingListings: PendingListing[] = []

    for (const property of properties) {
      const validatedListings = property.platformListings.filter(l => l.validated)
      const unvalidated = property.platformListings.filter(l => !l.validated)

      // A property needs at least one validated listing to be considered ready
      if (validatedListings.length === 0) {
        const existingPlatforms = new Set(property.platformListings.map(l => l.platform))
        const missingPlatforms = (['booking', 'airbnb'] as Platform[]).filter(
          p => !existingPlatforms.has(p),
        )
        pendingListings.push({
          propertyId: property.id,
          propertyName: property.name,
          missingPlatforms,
          unvalidatedListings: unvalidated.map(l => ({
            id: l.id,
            platform: l.platform,
            listingUrl: l.listingUrl,
          })),
        })
      }
    }

    const isReadyForProvisioning = pendingListings.length === 0
    const step: OnboardingStep = isReadyForProvisioning ? 'complete' : 'listings_validate'

    const response: OnboardingStatusResponse = {
      step,
      customerStatus: customer.status,
      smoobuConnected: true,
      propertiesCount: properties.length,
      pendingListings,
      isReadyForProvisioning,
    }

    res.json(response)
  } catch (err) {
    next(err)
  }
})

export default router
