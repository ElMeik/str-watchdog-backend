import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { config } from '../config'
import { prisma } from '../lib/prisma'
import { apiError } from '../lib/apiError'

export interface AuthRequest extends Request {
  customerId: string
  userEmail: string
}

interface AppJwtPayload {
  sub: string
  email: string
  iat: number
  exp: number
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json(apiError('UNAUTHORIZED', 'Kein Authentifizierungstoken vorhanden'))
    return
  }

  const token = authHeader.slice(7)

  let payload: AppJwtPayload
  try {
    payload = jwt.verify(token, config.JWT_SECRET) as AppJwtPayload
  } catch (err) {
    console.warn('[AUTH] JWT verification failed', {
      message: err instanceof Error ? err.message : String(err),
    })
    res.status(401).json(apiError('INVALID_TOKEN', 'Ungueltiger oder abgelaufener Token'))
    return
  }

  const customer = await prisma.customer.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true },
  })

  if (!customer) {
    res.status(401).json(apiError('CUSTOMER_NOT_FOUND', 'Kein Kundenkonto gefunden'))
    return
  }

  const authReq = req as AuthRequest
  authReq.customerId = customer.id
  authReq.userEmail = customer.email

  next()
}

export function requireInternalSecret(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization
  const secret = authHeader?.replace('Bearer ', '')

  if (!secret || secret !== config.HERMES_ORCHESTRATOR_SECRET) {
    res.status(401).json(apiError('UNAUTHORIZED', 'Ungueltiges internes Secret'))
    return
  }

  next()
}
