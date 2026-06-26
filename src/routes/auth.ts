import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import { z } from 'zod'
import { Customer } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { config } from '../config'
import { requireAuth, AuthRequest } from '../middleware/auth'
import { apiError } from '../lib/apiError'
import { sendPasswordResetEmail } from '../services/emailService'

const router = Router()

const registerSchema = z.object({
  email: z.string().email().transform(v => v.toLowerCase().trim()),
  password: z.string().min(8),
})

const loginSchema = z.object({
  email: z.string().email().transform(v => v.toLowerCase().trim()),
  password: z.string().min(1),
})

const forgotSchema = z.object({
  email: z.string().email().transform(v => v.toLowerCase().trim()),
})

const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
})

function createToken(customer: Pick<Customer, 'id' | 'email'>): string {
  return jwt.sign({ sub: customer.id, email: customer.email }, config.JWT_SECRET, { expiresIn: '7d' })
}

function authResponse(customer: Pick<Customer, 'id' | 'email' | 'status' | 'createdAt'>) {
  return {
    token: createToken(customer),
    customer: {
      id: customer.id,
      email: customer.email,
      status: customer.status,
      createdAt: customer.createdAt,
    },
  }
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

// POST /auth/register
router.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body)

    const existing = await prisma.customer.findUnique({
      where: { email: body.email },
      select: { id: true },
    })

    if (existing) {
      res.status(409).json(apiError('EMAIL_EXISTS', 'Diese E-Mail ist bereits registriert'))
      return
    }

    const passwordHash = await bcrypt.hash(body.password, 12)

    const customer = await prisma.customer.create({
      data: {
        email: body.email,
        passwordHash,
        smoobuApiKeyEnc: '',
        status: 'pending_setup',
      },
      select: { id: true, email: true, status: true, createdAt: true },
    })

    res.status(201).json(authResponse(customer))
  } catch (err) {
    next(err)
  }
})

// POST /auth/login
router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body)

    const customer = await prisma.customer.findUnique({
      where: { email: body.email },
      select: { id: true, email: true, passwordHash: true, status: true, createdAt: true },
    })

    if (!customer || !(await bcrypt.compare(body.password, customer.passwordHash))) {
      res.status(401).json(apiError('INVALID_CREDENTIALS', 'E-Mail oder Passwort ist falsch'))
      return
    }

    res.json(authResponse(customer))
  } catch (err) {
    next(err)
  }
})

// GET /auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { customerId } = req as AuthRequest

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, email: true, status: true, createdAt: true },
    })

    if (!customer) {
      res.status(404).json(apiError('NOT_FOUND', 'Kundenkonto nicht gefunden'))
      return
    }

    res.json({ customer })
  } catch (err) {
    next(err)
  }
})

// POST /auth/forgot-password
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = forgotSchema.parse(req.body)

    const customer = await prisma.customer.findUnique({
      where: { email },
      select: { id: true, email: true, checkTimeUtc: true },
    })

    if (!customer) {
      res.json({ ok: true })
      return
    }

    const token = crypto.randomBytes(32).toString('hex')
    const tokenHash = hashResetToken(token)
    const expiresAt = new Date(Date.now() + config.PASSWORD_RESET_TOKEN_TTL_MINUTES * 60_000)

    await prisma.passwordResetToken.create({
      data: {
        customerId: customer.id,
        tokenHash,
        expiresAt,
      },
    })

    const resetUrl = `${config.APP_URL}/reset-password?token=${token}`
    await sendPasswordResetEmail(
      { id: customer.id, email: customer.email, checkTimeUtc: customer.checkTimeUtc },
      resetUrl,
    )

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// POST /auth/reset-password
router.post('/reset-password', async (req, res, next) => {
  try {
    const body = resetSchema.parse(req.body)
    const tokenHash = hashResetToken(body.token)

    const resetToken = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    })

    if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
      res.status(400).json(apiError('INVALID_TOKEN', 'Der Link ist ungültig oder abgelaufen'))
      return
    }

    const passwordHash = await bcrypt.hash(body.password, 12)

    await prisma.$transaction([
      prisma.customer.update({
        where: { id: resetToken.customerId },
        data: { passwordHash },
      }),
      prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { usedAt: new Date() },
      }),
    ])

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
