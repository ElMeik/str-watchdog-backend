import { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'
import { apiError } from '../lib/apiError'

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json(apiError('VALIDATION_ERROR', 'Ungültige Eingabedaten', err.flatten()))
    return
  }

  console.error('[ERROR]', err)
  res.status(500).json(apiError('INTERNAL_ERROR', 'Interner Serverfehler'))
}
