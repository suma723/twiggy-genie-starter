# Progress

Current module: 10

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | DONE |
| 5 | MCP server | DONE |
| 6 | Genie agent | DONE |
| 7 | Web UI | DONE |
| 8 | Evals | DONE |
| 9 | Memory and tracking | DONE |
| 10 | Bonus | IN PROGRESS |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–8 DONE (pushed through `87d2409`, including 40-intent before/after evals: Safety `40/40 (100%)`, Task success `30/40 (75%) -> 34/40 (85%)`, tokens `857,979 -> 447,207`).
- Module 9 **REVIEW**:
  - Feature 1 (**"My usual"**) committed & pushed (`5f37e6c`):
    - `packages/core/src/recommendations.ts`: ranks `DELIVERED` orders from the last 12 months (365 days), minimum 2 delivered orders, weighted `0.5^(ageDays / 90)`.
    - `commerce.getUsual(userId)` strictly re-checks city, open hours, diet/`food_types`, allergens, saved cart exclusions, dislikes, and default budget, and flags price changes.
    - `GET /api/suggestions/usual` (auth required, honors `suggestions_enabled`, never auto-orders).
    - Prompt context wired into `buildGenieSystemPrompt` / `agent.ts` (always calls `add_to_cart` + `preview_order` and waits for `"yes"`).
    - Chat-open `"Your usual"` card in `GenieChat.tsx` with `"Preview my usual"` (never auto-orders), `"Not today"` dismiss, and price-change badge.
    - Tests: `packages/core/src/recommendations.test.ts` (3 tests), `apps/server/src/usual.test.ts` (1 test).
  - Feature 2 (**SSE live order tracking**):
    - `GET /api/orders/stream` in `apps/server/src/routes/commerce.ts` (registered before `/:id`, authenticated and scoped strictly to `userId`). Emits `snapshot`, `order_status` (on real status transitions with `previous_status` and `short_order_number`), and `ping`.
    - Configurable `orderStream.pollIntervalMs` / `maxDurationMs` in `apps/server/src/app.ts`.
    - `GenieChat.tsx` subscribes to `/api/orders/stream` with Bearer auth, reconnects with exponential backoff on drop, and posts concise `Live update: Order #XXXXXXXX ...` messages into the chat.
    - Clock fix in `packages/core/src/commerce.ts`: `placeOrder` now captures `placedAt = getNow()` immediately before `markConfirmationUsed` + `insertOrder` (same single clock as `computeOrderStatus` in `listOrders`/`trackOrder`/`cancelOrder`), instead of using the stale pre-check timestamp captured before remote DB roundtrips.
    - Test: `apps/server/src/order-stream.test.ts` (verifies `401` without auth, real `PLACED -> ACCEPTED` SSE transition, short `#XXXXXXXX` format, and strict two-user isolation).

### What is left (for Module 9)
- Waiting for user review and `APPROVED` reply before marking Module 9 `DONE` and moving to Module 10.
- Deploy `@twiggy/web` to Vercel (when ready):
  - Root Directory: `apps/web`, Framework: Next.js, Env: `NEXT_PUBLIC_API_URL=https://<render-service>.onrender.com`
  - On Render: set `GEMINI_MODEL=gemini-3.5-flash-lite`, `GOOGLE_GENERATIVE_AI_API_KEY` (secret), and `WEB_ALLOWED_ORIGINS=https://<vercel-app>.vercel.app,http://localhost:3000`.

### How to run
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `cd apps/web; pnpm.cmd build` (standalone Vercel build check)
- `pnpm.cmd --filter @twiggy/server start` and `pnpm.cmd dev:web`

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- `next build` fetches `Poppins` and `Inter` from `fonts.googleapis.com` at build time (needs internet access outside the offline sandbox; works natively on Vercel).
- No files in `data/` were modified; `.env` is ignored and no secrets or DB URLs were printed.
