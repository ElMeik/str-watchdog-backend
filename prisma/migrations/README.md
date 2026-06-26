# Prisma Migrations

Run on first deploy:

```bash
pnpm db:migrate    # applies pending migrations in production
pnpm db:push       # push schema directly (dev only)
pnpm db:generate   # regenerate Prisma client after schema changes
```

Initial setup requires a running PostgreSQL with DATABASE_URL set.
