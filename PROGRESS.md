# Progress

Current module: 6

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | DONE |
| 5 | MCP server | DONE |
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
- Module 4 DONE (`0527303`): migration `0002_confirmation_budget.sql` (applied to main & test DBs), fail-closed guardrails, additive `exclude_allergens` persistence, stored budget re-check, dislikes filtering, serial DB tests.
- Module 5 DONE (user-verified on `/mcp` with peanut block + full order flow):
  - `zod@4.6.7`, `hono@^4.11.4`, `@modelcontextprotocol/server@2.6.0`, `@modelcontextprotocol/hono@2.0.2`, devDep `@modelcontextprotocol/client@2.6.0`.
  - Exact 8 MCP tools in `apps/server/src/mcp/server.ts` over `@twiggy/core`, JSON-Schema-safe Zod v4 input/output schemas in `packages/shared/src/mcp.ts`, no `user_id` param, `place_order` explicit-agreement descriptions, structured `isError` codes.
  - `/mcp` in `apps/server/src/mcp/route.ts` uses SDK v2 `createMcpHandler(factory, { legacy: "stateless" })` serving both `2025-11-25` and `2026-07-28` clients, CORS preflight (`204`), configurable `MCP_ALLOWED_HOSTS` / `MCP_ALLOWED_ORIGINS`, strict Bearer `401` gate (`tokenHash` passed in `authInfo.token`).
  - All 10 test files / 44 tests passing against `TEST_DATABASE_URL`; `pnpm.cmd build`, `pnpm.cmd typecheck`, and `pnpm.cmd --filter @twiggy/server start` verified.

### What is left
- `@twiggy/server` is live on Render (user verified `/health`, `/mcp`, and placed an order).
- Next module: **Module 6 — Genie agent** (planning only; waiting for `"go"`).

### How to run
- `pnpm.cmd build`
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `pnpm.cmd --filter @twiggy/server start` (production) or `pnpm.cmd dev:server` (dev)

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- No files in `data/` were modified; `.env` is ignored and neither DB URL was printed.
