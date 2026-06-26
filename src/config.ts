import { z } from 'zod'

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ENCRYPTION_KEY: z.string().length(64, 'ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  HERMES_ORCHESTRATOR_SECRET: z.string().min(16),
  SKIP_SMOOBU_VALIDATION: z.coerce.boolean().default(false),
  PASSWORD_RESET_TOKEN_TTL_MINUTES: z.coerce.number().default(60),
  RESEND_API_KEY: z.string().optional(),
  ORGO_API_KEY: z.string().optional(),
  APP_URL: z.string().url().default('https://strwatchdog.de'),
  API_URL: z.string().url().default('https://api.strwatchdog.de'),
  PORT: z.coerce.number().default(3001),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
})

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('Invalid environment variables:')
  console.error(parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const config = parsed.data
