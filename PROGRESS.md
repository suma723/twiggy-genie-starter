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
| 10 | Bonus | REVIEW |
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
  - **Step 3:** Public English-only 3D landing page at `/` for logged-out visitors (`HomeEntry.tsx`, `LandingPage.tsx`, `TiffinCanvas.tsx`, `TiffinFallbackSvg.tsx`):
    - Logged-out visitors immediately see headline `"Say it. Genie brings it."`, Sign up & Log in CTAs, and demo/no-payment disclaimer (never a blank loading screen). Logged-in users still see the full-screen `100dvh` Genie chat.
    - Steel tiffin carrier built from `three.js` primitives (`biryani`, `dosa` with chutney katoris, `rasmalai` in saffron milk, and rising steam), tiers opening on scroll across the 4 feature chapters.
    - `three` is dynamically imported (`ssr: false`) only inside `LandingPage.tsx`, with `TiffinFallbackSvg` for immediate render and WebGL failure fallback, plus `prefers-reduced-motion` support and full GPU resource disposal.
    - Site-wide palette updated to `#0F4D2E`, `#F2B705`, `#C62828`, `#C9CED3`, `#FFFDF7` (light + dark mode) and fonts switched to `Baloo 2` headings and `Mukta` body.

### What is left
- User review of Module 10 (`REVIEW`) and Steps 1–3.
- Module 11 (`TODO`): README.md and ARCHITECTURE.md (do not write yet).
- Render env vars for Gemini fallback: `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`, `GOOGLE_GENERATIVE_AI_API_KEY` (secret), `WEB_ALLOWED_ORIGINS`.

### How to run
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `Set-Location apps/web; pnpm.cmd build` (standalone Vercel build check)
- `pnpm.cmd --filter @twiggy/server start` and `pnpm.cmd dev:web`

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- `next build` fetches `Baloo 2` and `Mukta` from `fonts.googleapis.com` at build time (needs internet access outside the offline sandbox; works natively on Vercel).
- No files in `data/` were modified; `.env` is ignored and no secrets or DB URLs were printed.
