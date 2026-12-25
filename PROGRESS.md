# Progress

Current module: 8

| # | Module | Status |
|---|---|---|
| 1 | Setup and data | DONE |
| 2 | Auth and profile | DONE |
| 3 | Commerce | DONE |
| 4 | Guardrails | DONE |
| 5 | MCP server | DONE |
| 6 | Genie agent | DONE |
| 7 | Web UI | DONE |
| 8 | Evals | TODO |
| 9 | Memory and tracking | TODO |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–7 DONE (including full-width header, `100dvh` ChatGPT/Claude chat layout with `340px` right cart panel & mobile drawer, weather suggestion with past-order ranking, `30s` chat timeout, `gemini-3.5-flash-lite`, and multi-select `food_types` with migration `0004` & egg allergen blocking).
- Ready to plan Module 8 (Evals).
  - Switched default `GEMINI_MODEL` to **`gemini-3.5-flash-lite`** everywhere (`.env.example`, `apps/server/src/genie/agent.ts`, `genie.test.ts`, Render notes).
  - Added **30s chat timeout** (`DEFAULT_CHAT_TIMEOUT_MS = 30_000` in `agent.ts` with `AbortController` + `LLM_TIMEOUT` classification; 35s client `AbortController` in `GenieChat.tsx`). Never places or duplicates an order on timeout.
  - Added authenticated `GET /api/suggestions/weather` (`apps/server/src/routes/suggestions.ts`): reads Open-Meteo for the user's profile `lat`/`lng` (3s timeout), filters strictly through `commerce.searchRestaurants(userId, ...)` (city, open hours, diet, allergies, saved `exclude_allergens`, dislikes, budget), **ranks past-ordered dishes first** (non-cancelled orders, higher frequency first, then biryani bonus on cold/rain, rating, ETA). Gracefully returns `{ weather: null, suggestion: null }` on Open-Meteo failure or when `suggestions_enabled` is false.
  - `@twiggy/web` (zero workspace deps — builds cleanly standalone from `apps/web` for Vercel):
    - Warm orange + cream theme (`globals.css`), `Poppins` headings + `Inter` body (`layout.tsx` via `next/font/google`), rounded cards, persisted **light & dark mode** toggle.
    - `src/lib/api.ts` + `src/lib/session.tsx` + `src/components/AppHeader.tsx`.
    - `/login` and `/signup` pages (multi-select `Veg` / `Egg` / `Non-veg` with exclusive `Jain`, city, address, allergens, default budget).
    - `/profile` page (edit city, address, multi-select `food_types` / exclusive `Jain`, allergens, dislikes, default budget, weather suggestions toggle; MCP token create/copy-once/list/revoke).
    - `/` chat page (`AppShell.tsx` + `GenieChat.tsx` + `CartPanel.tsx`): full-screen `100dvh` ChatGPT/Claude layout with centred scrolling column, fixed bottom composer, full-height `340px` right cart panel (slide-over drawer opened by button on phones), welcome + weather suggestion + 3 clickable examples when empty, collapsible tool trace (model/time/tokens inside only), clear `"Yes, place order"` button, no raw `**`, short `#XXXXXXXX` order numbers.
    - Full-width header (`AppHeader.tsx` + `globals.css`): logo far left, nav links + theme toggle + Log out far right, gap only in the middle.
    - New optional `food_types` field (`packages/db/migrations/0004_profile_food_types.sql`, applied to main & test DBs) keeping legacy `diet` and `/api/eval/token` strict contract unchanged. Enforced in `packages/core/src/guardrails.ts` (only selected `veg_type` values; without `Egg`, also blocks `egg` allergen).
    - `/orders` page: status badges, **short `#XXXXXXXX` order numbers only**, Cancel button while `PLACED`/`ACCEPTED`, 15s refresh.
  - Verified standalone Vercel build: `cd apps/web && pnpm.cmd build` (all 6 routes prerendered).
  - `pnpm.cmd typecheck` passes across all packages; `pnpm.cmd test` passes: **13 test files / 59 tests** (`packages/db` 7, `packages/core` 18, `apps/server` 34 incl. `food-types.test.ts` 2, `genie.test.ts` 7, `suggestions.test.ts` 3).

### What is left (for Module 8)
- Plan Module 8 (Evals) and wait for `"go"`.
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
