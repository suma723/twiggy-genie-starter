# Progress

Current module: 5

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | DONE |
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
- Module 1 DONE (`4972e82`): monorepo, schema (`0001_init.sql`), idempotent Zod-validated seed (120 restaurants, 3,000 dishes), minimal server/web shells.
- Module 2 DONE (`5a84899`): `TEST_DATABASE_URL` safety guard, strict city/allergen/budget validation, auth/profile/eval routes, rate limits, two-user isolation.
- Module 3 DONE (`361659a`): commerce API, core rules (hours, ETA, status, cart hash, query match), profile-city scoping, transactional `placeOrder`, simultaneous `place_order` concurrency test.
- Module 4 DONE:
  - Migration `packages/db/migrations/0002_confirmation_budget.sql` applied to both main DB and test DB (main DB verified intact: 120 restaurants, 3,000 dishes).
  - `@twiggy/core`: fail-closed diet/allergen/unknown-restriction guardrails (`src/guardrails.ts`), additive `exclude_allergens` persistence across `searchRestaurants`, `getMenu`, and `addToCart` (survives cart emptying, resets only on `placeOrder`), stored `confirmations.budget_limit` re-checked at `placeOrder` (`confirm_over_budget` + `confirm_high_value` > ₹2,000), dislikes filtering in search/menu (including partial restaurant-name dislike fix in `commerce.ts`).
  - `apps/server/vitest.config.ts`: `fileParallelism: false` for safe serial DB test execution.
  - All 9 test files / 40 tests passing against `TEST_DATABASE_URL`; `pnpm.cmd build` and `pnpm.cmd typecheck` pass.

### What is left (for Module 5)
- Build Module 5: Remote Streamable HTTP MCP server at `/mcp` using current official MCP TypeScript SDK, 8 exact tools with Zod input/output schemas calling `@twiggy/core`, bearer-token auth (`401` without it), structured tool errors with error codes, real MCP client E2E test, MCP Inspector steps, and server deployment plan.

### How to run
- `pnpm.cmd build`
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `pnpm.cmd dev:server` (serves `http://localhost:3001`)

### Open problems / notes
- `pg-connection-string` prints the harmless `sslmode=require` future-compatibility warning.
- No files in `data/` were modified; `.env` is ignored and neither DB URL was printed.
