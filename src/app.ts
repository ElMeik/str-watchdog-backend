import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { requireAuth, requireInternalSecret } from './middleware/auth'
import { errorHandler } from './middleware/errorHandler'

import healthRouter from './routes/health'
import authRouter from './routes/auth'
import meRouter from './routes/me'
import smoobuRouter from './routes/smoobu'
import propertiesRouter from './routes/properties'
import listingsRouter from './routes/listings'
import checkRunsRouter from './routes/checkRuns'
import dashboardRouter from './routes/dashboard'
import internalRouter from './routes/internal'
import onboardingRouter from './routes/onboarding'

const app = express()

app.use(helmet())
app.use(
  cors({
    origin: process.env.APP_URL ?? 'http://localhost:5173',
    credentials: true,
  }),
)
app.use(express.json())

// Public
app.use('/health', healthRouter)
app.use('/auth', authRouter)

// Internal — protected by shared secret, not customer JWT
app.use('/internal', requireInternalSecret, internalRouter)

// Customer API — protected by app-issued JWT
app.use('/api/me', requireAuth, meRouter)
app.use('/api/smoobu', requireAuth, smoobuRouter)
app.use('/api/properties', requireAuth, propertiesRouter)
app.use('/api/properties/:propertyId/listings', requireAuth, listingsRouter)
app.use('/api/check-runs', requireAuth, checkRunsRouter)
app.use('/api/dashboard', requireAuth, dashboardRouter)
app.use('/api/onboarding', requireAuth, onboardingRouter)

app.use(errorHandler)

export default app
