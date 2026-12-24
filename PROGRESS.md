# Progress

Current module: 2

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | TODO |
| 3 | Commerce | TODO |
| 4 | Guardrails | TODO |
| 5 | MCP server | TODO |
| 6 | Genie agent | TODO |
| 7 | Web UI | TODO |
| 8 | Evals | TODO |
| 9 | Memory and tracking | TODO |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works (Module 1 — DONE)
- `pnpm` (`12.30.1`) monorepo workspace configured (`apps/*`, `packages/*`, `evals`) with `allowBuilds: { esbuild: true }`.
- `@twiggy/shared`: Zod schemas for `City`, `Cuisine`, `VegType`, `Diet`, `Allergen`, `OpenHours`, `Restaurant`, and `Dish` (`spice_level` 0–5 per SPEC §4A).
- `@twiggy/db`:
  - `migrations/0001_init.sql` creates `schema_migrations`, `users`, `profiles`, `api_tokens`, `restaurants`, `dishes`, `carts`, `cart_items`, `confirmations`, `orders`, and `order_items` with constraints and indexes.
  - `src/migrate.ts` runs pending SQL migrations transactionally. Applied `0001_init.sql` against Postgres (`DATABASE_URL` in `.env`).
  - `src/seed.ts` validates `data/restaurants.json` and `data/dishes.json` via Zod and upserts all 120 restaurants and 3,000 dishes idempotently in batches, preserving exact IDs (`R001`–`R120`, `D0001`–`D3000`).
- `@twiggy/core`: workspace placeholder ready for Modules 3–4.
- `@twiggy/server`: Hono server with `GET /health` checking DB connectivity and returning `{ status, db, restaurants, dishes }`.
- `@twiggy/web`: minimal Next.js 15 App Router shell (deploy-ready).
- `@twiggy/evals`: workspace placeholder ready for Module 8.
- Tests passing: `dataset.test.ts`, `seed.test.ts` (including idempotent double-seed), and `health.test.ts`.
- `pnpm.cmd build` and `pnpm.cmd typecheck` pass across the whole workspace.

### What is left (for Module 2)
- Update `.env.example` with `TEST_DATABASE_URL` placeholder.
- Add test DB guard so all DB tests use `TEST_DATABASE_URL` and refuse to run if missing or equal to `DATABASE_URL` (before Module 2 tests).
- Build Module 2: Auth and profile (sign-up, login, profile, API tokens, `POST /api/eval/token`, two-user isolation).
- Empty deploy deferred until later.

### How to run
- Note on Windows PowerShell: use `pnpm.cmd` if `pnpm.ps1` is blocked by execution policy.
- `pnpm.cmd db:migrate`
- `pnpm.cmd db:seed`
- `pnpm.cmd typecheck`
- `pnpm.cmd test`
- `pnpm.cmd build`
- `pnpm.cmd dev:server` (serves `GET http://localhost:3001/health`)
- `pnpm.cmd dev:web` (serves `http://localhost:3000`)

### Open problems / notes
- `pg-connection-string` prints a harmless SSL mode deprecation warning when `DATABASE_URL` uses `sslmode=require` (it suggests `sslmode=verify-full` for future `pg` v9 compatibility). Everything connects and passes cleanly.
- No files in `data/` were modified; `.env` is ignored by git and never printed.
- `TEST_DATABASE_URL` is configured in `.env` (never print either value).
