# Church Event Management System

A web app for one church's staff: events, registrations with custom forms,
attendance, assignments, teams, budgets, and 打卡 (punch) attendance for
recurring groups. The UI is in Traditional Chinese. Next.js 16 (App Router),
Prisma 7 on PostgreSQL (Neon in production), deployed on Vercel.

## Local development

You need Node.js, npm, and a local PostgreSQL database.

1. `npm install` (also runs `prisma generate`).
2. Copy `.env.example` to `.env` and fill it in. Locally, `DATABASE_URL` and
   `DIRECT_URL` can both point to the local database.
3. Apply migrations and load the seed data:

   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   ```

   The seed refuses to run against a non-local database unless
   `ALLOW_NON_LOCAL_SEED=true` is set.

4. `npm run dev`, then open http://localhost:3000.

## Tests

- `npm run test:run`: unit tests (Vitest).
- `npm run test:e2e`: Playwright end-to-end tests. They re-seed the database
  in `.env` first, so run them only against a local database.

## Further reading

- [`CLAUDE.md`](CLAUDE.md): conventions and workflow for contributors and coding agents
- [`ARCHITECTURE.md`](ARCHITECTURE.md): layers, modules, data model, auth
- [`prisma/WORKFLOW.md`](prisma/WORKFLOW.md): schema changes and how migrations reach dev and production
- [`docs/README.md`](docs/README.md): design docs, execution plans, technical debt
