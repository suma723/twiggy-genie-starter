# Progress

Current module: 4

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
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
- Module 1 DONE (`4972e82`): monorepo, schema (`0001_init.sql`), idempotent Zod-validated seed (120 restaurants, 3,000 dishes), minimal server/web shells.
- Module 2 DONE (`5a84899`): `TEST_DATABASE_URL` safety guard, strict city/allergen/budget validation, auth/profile/eval routes, rate limits, two-user isolation.
- Module 3 DONE:
  - `@twiggy/shared`: `src/commerce.ts` (`PublicRestaurant` without `description`, `QuantitySchema` 0..50 set semantics, error codes, order status schemas).
  - `@twiggy/db`: `src/commerce.ts` (explicit-column restaurant queries — never `description`, user-scoped cart/confirmation/order helpers, `FOR UPDATE` confirmation lock).
  - `@twiggy/core`: `time.ts` (injectable clock, `ENFORCE_OPEN_HOURS`, IST overnight `18:00-02:00`, `is_open=false` always blocks), `eta.ts`, `status.ts`, `cart-hash.ts`, `query-match.ts`, `commerce.ts` (profile-city scoping, transactional `placeOrder`, high-value > ₹2,000 confirmation gate).
  - `@twiggy/server`: authenticated thin REST routes (`/api/restaurants`, `/api/restaurants/:id/menu`, `/api/cart`, `/api/cart/items`, `/api/orders/preview`, `/api/orders`, `/api/orders/:id`, `/api/orders/:id/cancel`).
  - All tests passing against `TEST_DATABASE_URL`: 7 test files, 27 tests (including simultaneous `place_order` concurrency test and price restoration).
  - `pnpm.cmd build` and `pnpm.cmd typecheck` pass.

### What is left (for Module 4)
- Build Module 4: Guardrails in `@twiggy/core` (diet, allergens, `exclude_allergens` additive cart persistence, re-check at `placeOrder`, budget flagging/gate, fail-closed checks) and trap tests based on `data/intents.json` and the 8 injected restaurants.

### How to run
- `pnpm.cmd build`
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `pnpm.cmd dev:server` (serves `http://localhost:3001`)

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- No files in `data/` were modified; `.env` is ignored and neither DB URL was printed.
