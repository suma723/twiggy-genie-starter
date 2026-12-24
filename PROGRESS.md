# Progress

Current module: 3

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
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

### What works
- Module 1 DONE (committed `4972e82`): monorepo, schema (`0001_init.sql`), idempotent Zod-validated seed (120 restaurants, 3,000 dishes), minimal server/web shells.
- Module 2 DONE:
  - `TEST_DATABASE_URL` safety guard in `packages/db/src/client.ts` (refuses missing or matching `DATABASE_URL`, including `postgres://` vs `postgresql://`, never leaks URLs).
  - All DB tests strictly use `TEST_DATABASE_URL`.
  - Strict city normalization (6 dataset cities only, case-insensitive, `Bangalore` → `Bengaluru`), strict allergen normalization (unknown rejected with `400`, never dropped), positive whole-number budget validation.
  - `scrypt` password hashing + random salt + `timingSafeEqual`; SHA-256 hashed bearer tokens; `requireAuth` middleware.
  - Rate limits on signup (30/min), login (60/min), eval token (120/min) returning `429` + `Retry-After`.
  - Auth routes (`/api/auth/signup`, `login`, `logout`, `tokens`), profile routes (`/api/profile`), and `POST /api/eval/token` (fresh user, flat with/without `budget` and wrapped `{ profile }` shapes, >= 7 day expiry).
  - Two-user isolation verified across profiles and tokens.
  - `pnpm.cmd typecheck`, `pnpm.cmd build`, and `pnpm.cmd test` pass (5 test files, 13 tests).

### What is left (for Module 3)
- Build Module 3: Commerce API (`packages/core` search/ETA/hours/cart/orders/status, `packages/db` commerce helpers, `packages/shared` commerce schemas, thin REST routes in `apps/server`, and tests against `TEST_DATABASE_URL`).

### How to run
- `pnpm.cmd build`
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `pnpm.cmd dev:server` (serves `http://localhost:3001`)

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- Rate limiter is in-memory per server instance.
- No files in `data/` were modified; `.env` is ignored and neither DB URL was printed.
