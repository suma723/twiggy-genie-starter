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
| 10 | Bonus | REVIEW |
| 11 | Ship | REVIEW |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–9 DONE (pushed through `a4fe846`, including "My usual" and SSE live order tracking).
- Module 10 **REVIEW** (voice support `dbc53ad`, plus portal landing page & polish pass below):
  - **Step 1 (`8a460f0`):** Session persistence (`twiggy_profile` cache + clear token only on `401` + `pageshow` bfcache handler), real `<form>` login/signup with `name`/`autocomplete`/confirm password/eye toggle/clear errors, Jain-only toggle hiding Veg/Egg/Non-veg without `"or"`, Gemini 429 per-minute retry + daily fallback to `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite` (no retry after cart mutations).
  - **Step 2a (`7639904`):** Rotating weather & safe food suggestions on every chat open without LLM calls (`GET /api/suggestions/weather`, `GET /api/suggestions/food`).
  - **Step 2b (`f00e9af`):** `"Use my location"` + Leaflet/OpenStreetMap draggable pin (with attribution), server-side `CITY_BOUNDS` validation (`LOCATION_OUTSIDE_CITY`), saved lat/lng used for ETA.
  - **Step 2c (`ead9741`):** Safe `Reorder` (re-checks guardrails, creates preview only, still requires `"yes"`), 5-step order progress bar, veg/egg/non-veg dots.
  - **Step 2d (`b914aac`):** Original bowl-and-steam `BrandLogo` SVG and animated `ChefCatCelebration`.
  - **Per-user chat persistence (`cb35223`):** `apps/web/src/lib/chat-storage.ts` saves chat in `sessionStorage` keyed by user (`twiggy_chat_v1:<userId>`), survives page changes & refresh, starts fresh in a new tab or after closing the tab, clears on logout, strips tokens, never persists pending confirmation buttons, and reconciles SSE updates after returning.
  - **7-item polish & email validation pass:**
    1. `"Order my usual"` and weather/food suggestion cards display side by side (`.suggestion-pair`, 2-column grid), stacking on phones (`<=640px`).
    2. Chat messages use full width (`max-width: none; margin: 0`), `16px` padding, user messages right, Genie messages left, bubbles `max-width: 75%`.
    3. Order-placed celebration (`ChefCatCelebration.tsx`): bowl pops up, cat on scooter enters from right, picks up bowl, carries it on rear rack, exits left (~3.8s), plays once per new order (never replayed on refresh via `celebratedOrderIdsRef` + `sessionStorage`), `pointer-events: none`, respects `prefers-reduced-motion`.
    4. `sessionStorage` per-user chat persistence preserved and updated to also prevent replaying past order celebrations on refresh.
    5. Portal landing palette (`#21143a`, `#302365`, `#ff6577`, `#ffbd91`, `#fff8ef`, `#d8c9ff`) + `Baloo 2` / `Mukta` fonts applied across all inside pages with readable light and dark mode contrast.
    6. Landing page (`LandingPage.tsx`): visible `"Log in"` button beside `"Sign up"` (hero & footer) and all sections/cards visible immediately (`opacity: 1; visibility: visible`) without scroll events.
    7. Signup email validation (`packages/shared/src/email.ts`, `apps/server/src/auth/email-mx.ts`, `apps/web/src/lib/email.ts`, `apps/web/src/app/signup/page.tsx`): strict format, typo suggestions (e.g. `gmail.con` → `gmail.com` with `"Use this"` button), server MX check rejecting domains with no MX record (`INVALID_EMAIL_DOMAIN`, 400) and failing open on transient DNS lookup failures. `/api/eval/token` is unaffected.
  - Current UI pass: landing-only warm cream/ink/coral light palette and deep plum/cream/coral dark palette cover the header, hero, portal art, feature cards, How it works, order timeline and footer. Palette overrides are scoped to the landing route; other app pages keep their existing theme. Landing layout and motion are unchanged in this palette refinement.
  - Landing theme refinement: visual comparison captured in the local browser for both themes. `pnpm typecheck`, `pnpm build`, and `pnpm test` passed (web 12, db 7, core 21, server 45, evals 5). Commit `68441f9` contains the landing theme and scroll-animation pass.
  - Current password update: server signup schema requires length 8, uppercase, lowercase, number and special character; login schema stays permissive for existing account passwords. Signup form shows a live checklist. `/api/eval/token` is unchanged. Added server coverage rejects weak signup passwords and logs in an existing account using a legacy weak password. Checks passed: typecheck, build, and tests (web 17, db 7, core 21, server 46, evals 5). Commit and push are authorized by the current user request and are pending.

  - **Module 11 (Ship) deliverables completed:**
    - `README.md`: live web & MCP URLs, test token + MCP client setup, built features, tech stack, local setup & env var names, test/eval commands, Module 8 before/after eval metrics with remaining 6 failures, honest limitations, AI tools (Claude, Antigravity, Codex).
    - `docs/ARCHITECTURE.md`: Mermaid architecture diagram, repository layout, Postgres data model (migrations `0001`–`0004`), why confirmation ID lives in code (two-layer enforcement), fail-closed guardrails table, ask-or-act policy, and real eval failure (#4 & Jain/gluten-free) + fix.
    - `docs/WALKTHROUGH.md`: 5–7 minute live demo script and concise Q&A for likely reviewer questions.
    - Full verification passed (`2026-12-27`): `pnpm.cmd typecheck` exit `0`, `pnpm.cmd build` exit `0` (all packages incl. standalone `apps/web`), `pnpm.cmd test` exit `0` (**24 suites, 96/96 passed** — web 17, db 7, core 21, server 46, evals 5).
    - Live checks passed (`2026-12-27`): Vercel `/` (`200`), Render `/health` (`200`, `db: "connected"`, `120` restaurants, `3000` dishes, `385ms`), `/api/eval/token` (`200`), signup (`201`), login (`200`), and full `/mcp` order (`initialize` → `tools/list` 8 tools → `search_restaurants` → `add_to_cart` `D0011` → `preview_order` → `place_order`, status `PLACED`, short order `#D6D681C9`).

### What is left
- User review of Module 10 and Module 11 (`REVIEW`).
- Render env vars for Gemini fallback: `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite`, `GOOGLE_GENERATIVE_AI_API_KEY` (secret), `WEB_ALLOWED_ORIGINS`.
- Uncommitted site-wide White/Red/Mustard UI pass files remain in the working tree (untouched, not committed in the Module 11 docs commit).

### How to run
- `pnpm.cmd typecheck`
- `pnpm.cmd test` (uses `TEST_DATABASE_URL`; never touches `DATABASE_URL`)
- `Set-Location apps/web; pnpm.cmd build` (standalone Vercel build check)
- `pnpm.cmd --filter @twiggy/server start` and `pnpm.cmd dev:web`

### Open problems / notes
- `pg-connection-string` still prints the harmless `sslmode=require` future-compatibility warning.
- `next build` fetches `Baloo 2` and `Mukta` from `fonts.googleapis.com` at build time (needs internet access outside the offline sandbox; works natively on Vercel).
- No files in `data/` were modified; `.env` is ignored and no secrets or DB URLs were printed.
