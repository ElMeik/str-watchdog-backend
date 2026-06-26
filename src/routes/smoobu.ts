import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { encrypt, decrypt } from '../lib/crypto'
import { smoobuGetMe, smoobuGetApartments } from '../lib/smoobu'
import { AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'
import { config } from '../config'

const router = Router()

const validateSchema = z.object({
  apiKey: z.string().min(1),
})

const DEMO_APARTMENTS = [
  { id: 1001, name: 'Demo Apartment Berlin', address: 'Berlin' },
  { id: 1002, name: 'Demo Loft Hamburg', address: 'Hamburg' },
  { id: 1003, name: 'Demo Ferienwohnung Muenchen', address: 'Muenchen' },
]

// POST /api/smoobu/validate
router.post('/validate', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest
    const { apiKey } = validateSchema.parse(req.body)

    if (config.SKIP_SMOOBU_VALIDATION) {
      const encryptedKey = encrypt(apiKey || 'demo-smoobu-key')
      await prisma.customer.update({
        where: { id: customerId },
        data: {
          smoobuApiKeyEnc: encryptedKey,
          smoobuCustomerId: 0,
        },
      })
      res.json({ valid: true, demoMode: true, customerId: 0, apartments: DEMO_APARTMENTS })
      return
    }

    let smoobuMe
    try {
      smoobuMe = await smoobuGetMe(apiKey)
    } catch {
      res.status(422).json(apiError('INVALID_API_KEY', 'Der Smoobu API-Key ist ungültig oder abgelaufen'))
      return
    }

    const apartments = await smoobuGetApartments(apiKey)
    const encryptedKey = encrypt(apiKey)

    await prisma.customer.update({
      where: { id: customerId },
      data: {
        smoobuApiKeyEnc: encryptedKey,
        smoobuCustomerId: smoobuMe.id,
      },
    })

    res.json({
      valid: true,
      customerId: smoobuMe.id,
      apartments: apartments.map(a => ({
        id: a.id,
        name: a.name,
        address: a.address,
      })),
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/smoobu/apartments
router.get('/apartments', async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { smoobuApiKeyEnc: true },
    })

    if (!customer?.smoobuApiKeyEnc) {
      res.status(422).json(apiError('NO_API_KEY', 'Kein Smoobu API-Key gespeichert'))
      return
    }

    if (config.SKIP_SMOOBU_VALIDATION) {
      res.json(DEMO_APARTMENTS)
      return
    }

    const apiKey = decrypt(customer.smoobuApiKeyEnc)
    const apartments = await smoobuGetApartments(apiKey)

    res.json(apartments.map(a => ({ id: a.id, name: a.name, address: a.address })))
  } catch (err) {
    next(err)
  }
})

export default router
