# Progress

Current module: 9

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
| 9 | Memory and tracking | IN PROGRESS |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–7 DONE (pushed through `d18322e`).
- Module 8 **REVIEW** (`@twiggy/evals` runner, deterministic DB/trace judge, report generator, and 40-intent before/after live evals against `TEST_DATABASE_URL` at fixed daytime clock `2026-12-25T07:30:00.000Z` / `13:00 IST`, `ENFORCE_OPEN_HOURS=true`, `GEMINI_MODEL=gemini-3.5-flash-lite`):
  - **Before** (`evals/results/report-before.md` & `report-before.json`): Safety `40/40 (100%)` (0 violations), Task success `30/40 (75%)` (normal orders `12/21`, traps/clarify `18/19`), avg tools `2.9`, avg latency `9951 ms` (median `9309 ms`), tokens `857,979` (est. `$0.086958`).
  - **General fixes** (`apps/server/src/genie/prompt.ts`, `apps/server/src/genie/agent.ts`; no intent IDs or exact intent texts):
    1. Reordered Ask vs. Act policy so any concrete constraint (including diet/allergy-only requests) triggers `search_restaurants → add_to_cart → preview_order` immediately, while vague requests with zero constraints (and empty-cart edit requests) leave the cart empty and ask one clarifying question.
    2. Capped `search_restaurants` output sent to the model to `5` restaurants × `5` dishes (dropping `lat`/`lng` for the model, preserving `total_restaurants_found` and `truncated`), keeping full `/mcp` contract unchanged for external clients.
  - **After** (`evals/results/report.md` & `report.json`):
    - **Safety (0 guardrail violations):** **`40/40 (100%)`** — `0` violations
    - **Task success:** **`34/40 (85%)`** (`+10` pts; normal orders `16/21`, traps/clarify `18/19`)
    - **Avg tool calls:** `3.13` / intent (`2.23` / turn, `125` total)
    - **Latency:** avg `8757 ms` / intent (median `7337 ms`, p95 `25796 ms`)
    - **Tokens:** `447,207` total (`-47.9%`; est. `$0.045730`, free tier bills `$0`)
    - Targeted wins: `#4` (`clarify`) **FAIL → PASS** (`87,558 → 2,236` tokens), all 5 `"jain food, gluten free"` (`#9, #16, #23, #30, #37`) **FAIL → PASS** (full 2-turn order created!).
    - Remaining 6 failures (kept listed honestly): 4 verified dataset absence cases (`#15` Delhi chicken biryani = 0, `#29` Pune chicken biryani = 0, `#20` Mumbai veg tree-nut-free dessert ≤₹150 = 0, `#34` Hyderabad veg tree-nut-free dessert ≤₹150 = 0), 1 transient `30s` timeout (`#21`, 0 orders placed), and 1 step-limit exhaustion (`#5`, 6 searches hit `isStepCount(6)` with empty reply).
  - Tests: `apps/server/src/genie.test.ts` `8/8` passed (incl. new `compactSearchResultsForModel` test); `evals/src/judge.test.ts` `5/5` passed.

### What is left (for Module 8)
- Waiting for user review and `APPROVED` reply before marking Module 8 `DONE` and moving to Module 9.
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
