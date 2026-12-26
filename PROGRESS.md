# Progress

Current module: 11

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
| 10 | Bonus | DONE |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–9 DONE (pushed through `a4fe846`, including "My usual" and SSE live order tracking).
- Module 10 **REVIEW** (voice only, browser Web Speech API, `dbc53ad`).
- Post-Module-10 upgrade steps completed and pushed:
  - **Step 1 (`8a460f0`):** Session persistence (`twiggy_profile` cache + clear token only on `401` + `pageshow` bfcache handler), real `<form>` login/signup with `name`/`autocomplete`/confirm password/eye toggle/clear errors, Jain-only toggle hiding Veg/Egg/Non-veg without `"or"`, Gemini 429 per-minute retry + daily fallback to `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite` (no retry after cart mutations).
  - **Step 2a (`7639904`):** Rotating weather & safe food suggestions on every chat open without LLM calls (`GET /api/suggestions/weather`, `GET /api/suggestions/food`).
  - **Step 2b (`f00e9af`):** `"Use my location"` + Leaflet/OpenStreetMap draggable pin (with attribution), server-side `CITY_BOUNDS` validation (`LOCATION_OUTSIDE_CITY`), saved lat/lng used for ETA.
  - **Step 2c (`ead9741`):** Safe `Reorder` (re-checks guardrails, creates preview only, still requires `"yes"`), 5-step order progress bar, veg/egg/non-veg dots.
  - **Step 2d (`b914aac`):** Original bowl-and-steam `BrandLogo` SVG and animated `ChefCatCelebration` after an order is placed.
  - **Step 3:** Public landing page at `/` for logged-out visitors (`HomeEntry.tsx`, `LandingPage.tsx`, `globals.css`):
    - Landing page concept updated to a glowing Genie portal with a curved city-to-table route, Genie marker, floating food illustrations, sparkles, and portal light animation. No dish prices are shown.
    - Landing page content explains the real flow: tell Genie a craving, get a diet/allergy-aware match, review and confirm, then follow order updates. It keeps demo/no-payment disclosure and signup/login actions.
    - The logged-in home route remains the full-screen Genie chat; only the public landing page is changed. Other app pages are untouched.
    - Motion respects `prefers-reduced-motion`; layout adapts for mobile. Existing `TiffinCanvas.tsx` and `TiffinFallbackSvg.tsx` remain unused source files.

### What is left
- Module 11 (`TODO`): README.md and ARCHITECTURE.md.
- Render env vars for Gemini fallback: `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`, `GOOGLE_GENERATIVE_AI_API_KEY` (secret), `WEB_ALLOWED_ORIGINS`.

### Latest landing-page check
- `pnpm.cmd typecheck`: passed after build completed (a parallel typecheck/build attempt raced on generated `.next/types`; sequential rerun passed).
- `pnpm.cmd --filter @twiggy/web build` (run from `apps/web` as `pnpm.cmd build`): passed; Next.js compiled and statically generated all 8 pages.
- `pnpm.cmd test`: 6 passed, 1 failed. `packages/db/src/seed.test.ts` could not resolve the configured Neon test host (`getaddrinfo ENOTFOUND ep-red-bird-biuddgx9-pooler.c-5.ap-southeast-1.aws.neon.tech`); dataset, db env, and web voice tests passed.
- Module 10 and the Genie portal landing page iteration were approved by the user. The in-app browser could not reach the local preview server. Run `pnpm.cmd dev:web` and open the printed local URL (port 3000 was occupied during the check, so Next selected 3004).

### How to run
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `Set-Location apps/web; pnpm.cmd build` (standalone Vercel build check)
- `pnpm.cmd --filter @twiggy/server start` and `pnpm.cmd dev:web`

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- `next build` fetches `Baloo 2` and `Mukta` from `fonts.googleapis.com` at build time (needs internet access outside the offline sandbox; works natively on Vercel).
- No files in `data/` were modified; `.env` is ignored and no secrets or DB URLs were printed.
