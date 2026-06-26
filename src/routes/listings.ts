import { Router, Request } from 'express'
import { z } from 'zod'
import { Platform } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { decrypt } from '../lib/crypto'
import { smoobuGetApartments } from '../lib/smoobu'
import { AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'
import { validateLevel1, validateLevel2 } from '../services/urlValidation'
import { config } from '../config'

const router = Router({ mergeParams: true })

// mergeParams: true makes :propertyId available, but TypeScript needs the hint
type ListingReq = AuthRequest & Request<{ propertyId: string; listingId?: string }>

// In demo mode (SKIP_SMOOBU_VALIDATION) we accept any non-empty placeholder
// instead of a real listing URL, since validateLevel1 also skips format/reachability checks.
const urlField = config.SKIP_SMOOBU_VALIDATION ? z.string().min(1) : z.string().url()

const validateSchema = z.object({
  url: urlField,
  platform: z.enum(['booking', 'airbnb']),
})

const createListingSchema = z.object({
  url: urlField,
  platform: z.enum(['booking', 'airbnb']),
  confirmed: z.boolean().optional().default(false),
})

// POST /api/properties/:propertyId/listings/validate
router.post('/validate', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as ListingReq
    const { propertyId } = req.params as unknown as { propertyId: string; listingId?: string }
    const body = validateSchema.parse(req.body)

    const property = await prisma.property.findFirst({
      where: { id: propertyId, customerId, active: true },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const platform = body.platform as Platform
    const level1 = await validateLevel1(body.url, platform)

    if (!level1.ok) {
      res.json({
        level1: 'error',
        level2: 'pending',
        requiresConfirmation: false,
        message: level1.message,
      })
      return
    }

    // Level 2: fetch Smoobu apartment data and run address fuzzy-match
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { smoobuApiKeyEnc: true },
    })

    let level2Status: 'ok' | 'warn' | 'error' | 'pending' = 'pending'
    let matchResult = null
    let requiresConfirmation = true
    let message = 'URL-Format und Erreichbarkeit geprüft. Bitte bestätigen Sie die URL manuell.'

    if (customer?.smoobuApiKeyEnc) {
      try {
        const apiKey = decrypt(customer.smoobuApiKeyEnc)
        const apartments = await smoobuGetApartments(apiKey)
        const apartment = apartments.find(a => a.id === property.smoobuApartmentId)

        if (apartment) {
          const l2 = await validateLevel2(level1.normalizedUrl, platform, apartment)
          level2Status = l2.status
          matchResult = l2.matchResult
          requiresConfirmation = l2.requiresConfirmation
          message = l2.message
        } else {
          // Apartment ID not found in Smoobu (shouldn't happen) — soft warn
          level2Status = 'warn'
          message = 'Das Smoobu-Objekt konnte nicht gefunden werden. Bitte bestätigen Sie die URL manuell.'
        }
      } catch (err) {
        console.error('[VALIDATE_L2]', err)
        level2Status = 'warn'
        requiresConfirmation = true
        message = 'Die automatische Adress-Validierung ist fehlgeschlagen. Bitte bestätigen Sie die URL manuell.'
      }
    }

    res.json({
      level1: 'ok',
      level2: level2Status,
      matchResult,
      requiresConfirmation,
      normalizedUrl: level1.normalizedUrl,
      listingId: level1.listingId,
      message,
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/properties/:propertyId/listings
router.post('/', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as ListingReq
    const { propertyId } = req.params as unknown as { propertyId: string; listingId?: string }
    const body = createListingSchema.parse(req.body)

    const property = await prisma.property.findFirst({
      where: { id: propertyId, customerId, active: true },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const platform = body.platform as Platform

    // Level 1 must pass before saving
    const level1 = await validateLevel1(body.url, platform)
    if (!level1.ok) {
      res.status(422).json(apiError('INVALID_URL', level1.message ?? 'Ungültige URL'))
      return
    }

    const existing = await prisma.platformListing.findUnique({
      where: { propertyId_platform: { propertyId, platform } },
    })

    if (existing) {
      if (!existing.active) {
        const updated = await prisma.platformListing.update({
          where: { id: existing.id },
          data: {
            listingUrl: level1.normalizedUrl,
            listingId: level1.listingId,
            validated: body.confirmed,
            active: true,
          },
        })
        res.json(updated)
        return
      }
      res.status(409).json(
        apiError(
          'ALREADY_EXISTS',
          `Ein ${platform}-Listing ist für dieses Objekt bereits vorhanden`,
        ),
      )
      return
    }

    const listing = await prisma.platformListing.create({
      data: {
        propertyId,
        platform,
        listingUrl: level1.normalizedUrl,
        listingId: level1.listingId,
        validated: body.confirmed,
      },
    })

    res.status(201).json(listing)
  } catch (err) {
    next(err)
  }
})

// PUT /api/properties/:propertyId/listings/:listingId/confirm
// Marks a listing as validated after manual user confirmation
router.put('/:listingId/confirm', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as ListingReq
    const { propertyId, listingId } = req.params as unknown as { propertyId: string; listingId: string }

    const property = await prisma.property.findFirst({
      where: { id: propertyId, customerId, active: true },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const listing = await prisma.platformListing.findFirst({
      where: { id: listingId, propertyId, active: true },
    })

    if (!listing) {
      res.status(404).json(apiError('NOT_FOUND', 'Listing nicht gefunden'))
      return
    }

    const updated = await prisma.platformListing.update({
      where: { id: listingId },
      data: { validated: true },
    })

    res.json(updated)
  } catch (err) {
    next(err)
  }
})

// DELETE /api/properties/:propertyId/listings/:listingId
router.delete('/:listingId', async (req, res, next) => {
  try {
    const { customerId } = req as unknown as ListingReq
    const { propertyId, listingId } = req.params as unknown as { propertyId: string; listingId: string }

    const property = await prisma.property.findFirst({
      where: { id: propertyId, customerId, active: true },
    })

    if (!property) {
      res.status(404).json(apiError('NOT_FOUND', 'Objekt nicht gefunden'))
      return
    }

    const listing = await prisma.platformListing.findFirst({
      where: { id: listingId, propertyId },
    })

    if (!listing) {
      res.status(404).json(apiError('NOT_FOUND', 'Listing nicht gefunden'))
      return
    }

    await prisma.platformListing.update({
      where: { id: listingId },
      data: { active: false },
    })

    res.json({ message: 'Listing deaktiviert' })
  } catch (err) {
    next(err)
  }
})

export default router
