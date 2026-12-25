# Progress

Current module: 7

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | DONE |
| 5 | MCP server | DONE |
| 6 | Genie agent | DONE |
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
- Module 4 DONE (`0527303`): migration `0002_confirmation_budget.sql`, fail-closed guardrails, additive `exclude_allergens` persistence, stored budget re-check, dislikes filtering, serial DB tests.
- Module 5 DONE (`ab72663` + `39485e0`): remote Streamable HTTP MCP server v2 (`2025-11-25` & `2026-07-28`), exact 8 tools, Zod v4 upgrade, live on Render (`GET /`, `/health`, `/mcp`).
- Module 6 DONE (user-verified real chat + display fixes):
  - `ai@7.1.20`, `@ai-sdk/google@4.0.149`, `@ai-sdk/mcp@2.0.122`.
  - Migration `packages/db/migrations/0003_chat_pending_confirmations.sql` applied to both main & test DBs.
  - `apps/server/src/genie/`: deterministic English/Hinglish/Tenglish confirmation gate (`confirmation-gate.ts`), plain-text prompt with recent orders injected (`prompt.ts`), `format.ts` (`stripMarkdown`, `shortOrderNumber` `#XXXXXXXX`, `replaceOrderUuidsWithShort`, `sanitizeUserFacingText`, `detectChatLanguage`, language-matched order-placed & second-confirmation messages), `agent.ts` (strips `place_order` from model tools, Postgres pending state, live cart-hash check, two-stage >₹2,000/over-budget gate, `onError` rate-limit handling, per-turn token/latency metrics, bearer token redaction), and `route.ts` (`/api/chat`, `/api/chat/confirm`, `/api/chat/state`).
  - `apps/web/src/components/GenieChat.tsx`: minimal working chat screen with `"Yes, place order"` user message on button confirm, short order numbers, zero raw Markdown, and metrics inside collapsible tool trace.
  - Build, typecheck, and `genie.test.ts` (6/6) passing.

### What is left
- Next module: **Module 7 — Web UI** (planning only; waiting for `"go"`).
- Note: after Module 6 push, Render will auto-deploy the updated `@twiggy/server` (ensure `GOOGLE_GENERATIVE_AI_API_KEY`, `GEMINI_MODEL=gemini-3.8-flash`, and `WEB_ALLOWED_ORIGINS` are set on Render).

### How to run
- `pnpm.cmd build`
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- Server: `pnpm.cmd --filter @twiggy/server start`
- Web: `pnpm.cmd dev:web`

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- No files in `data/` were modified; `.env` is ignored and no secrets or DB URLs were printed.
