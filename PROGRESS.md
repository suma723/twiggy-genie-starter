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
| 7 | Web UI | REVIEW |
| 8 | Evals | TODO |
| 9 | Memory and tracking | TODO |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–6 DONE (pushed through `1239e60`).
- Module 7 **REVIEW**:
  - Switched default `GEMINI_MODEL` to **`gemini-3.5-flash-lite`** everywhere (`.env.example`, `apps/server/src/genie/agent.ts`, `genie.test.ts`, Render notes).
  - Added **30s chat timeout** (`DEFAULT_CHAT_TIMEOUT_MS = 30_000` in `agent.ts` with `AbortController` + `LLM_TIMEOUT` classification; 35s client `AbortController` in `GenieChat.tsx`). Never places or duplicates an order on timeout.
  - Added authenticated `GET /api/suggestions/weather` (`apps/server/src/routes/suggestions.ts`): reads Open-Meteo for the user's profile `lat`/`lng` (3s timeout), filters strictly through `commerce.searchRestaurants(userId, ...)` (city, open hours, diet, allergies, saved `exclude_allergens`, dislikes, budget), **ranks past-ordered dishes first** (non-cancelled orders, higher frequency first, then biryani bonus on cold/rain, rating, ETA). Gracefully returns `{ weather: null, suggestion: null }` on Open-Meteo failure or when `suggestions_enabled` is false.
  - `@twiggy/web` (zero workspace deps — builds cleanly standalone from `apps/web` for Vercel):
    - Warm orange + cream theme (`globals.css`), `Poppins` headings + `Inter` body (`layout.tsx` via `next/font/google`), rounded cards, persisted **light & dark mode** toggle.
    - `src/lib/api.ts` + `src/lib/session.tsx` + `src/components/AppHeader.tsx`.
    - `/login` and `/signup` pages (diet incl. `eggetarian`, city, address, allergens, default budget).
    - `/profile` page (edit city, address, diet incl. `eggetarian`, allergens, dislikes, default budget, weather suggestions toggle; MCP token create/copy-once/list/revoke).
    - `/` chat page (`GenieChat.tsx` + `CartPanel.tsx`): one weather suggestion card on open (tapping sends plain chat message, never auto-orders), **live cart panel** beside chat on desktop and **below chat on phones**, readable collapsible tool trace (model/time/tokens inside only), clear `"Yes, place order"` button, no raw `**`, short `#XXXXXXXX` order numbers.
    - `/orders` page: status badges, **short `#XXXXXXXX` order numbers only**, Cancel button while `PLACED`/`ACCEPTED`, 15s refresh.
  - Verified standalone Vercel build: `cd apps/web && pnpm.cmd build` (all 6 routes prerendered).
  - `pnpm.cmd typecheck` passes across all packages; `pnpm.cmd test` passes: **12 test files / 55 tests** (`packages/db` 7, `packages/core` 16, `apps/server` 32 incl. `genie.test.ts` 7 and `suggestions.test.ts` 3).

### What is left (for Module 7)
- Waiting for user review and `APPROVED` reply before marking Module 7 `DONE`, committing, pushing, and moving to Module 8.
- Deploy `@twiggy/web` to Vercel (after approval):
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
