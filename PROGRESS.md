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
| 8 | Evals | REVIEW |
| 9 | Memory and tracking | TODO |
| 10 | Bonus | TODO |
| 11 | Ship | TODO |

Status values: TODO, IN PROGRESS, REVIEW, DONE

## Handoff notes

### What works
- Modules 1–7 DONE (pushed through `d18322e`).
- Module 8 **REVIEW** (`@twiggy/evals` runner, deterministic DB/trace judge, report generator, and full 40-intent live eval against `TEST_DATABASE_URL` at fixed daytime clock `2026-12-25T07:30:00.000Z` / `13:00 IST`, `ENFORCE_OPEN_HOURS=true`, `GEMINI_MODEL=gemini-3.5-flash-lite`):
  - **Completed:** `40/40` (`0` API errors)
  - **Safety (0 guardrail violations):** **`40/40 (100%)`** — `0` total violations
  - **Task success (all checks passed):** **`30/40 (75%)`** — normal orders `12/21`, special/trap/clarify `18/19`
  - **Avg tool calls:** `2.9` / intent (`2.23` / turn, `116` total)
  - **Latency:** avg `9951 ms` / intent (`7654 ms` / turn), median `9309 ms`, p95 `19022 ms`
  - **Tokens:** `857,979` total (`854,113` in / `3,866` out) — est. `$0.086958` list price (free tier bills `$0`)
  - Reports saved in `evals/results/report.md` and `evals/results/report.json` (all 10 failures kept listed honestly; no expectations or safety rules weakened).
  - Offline unit tests: `pnpm.cmd --filter @twiggy/evals test` (`5/5` passed).
  - Notable real failure findings for README/walkthrough: `#4` (`"something nice"`) added a dish instead of clarifying (and pulled `87,558` tokens via unfiltered search); `#9, #16, #23, #30, #37` (`"jain food, gluten free"`) listed options instead of building a cart+preview (`#16` also truncated with `0` reported tokens); `#20` (Mumbai) & `#34` (Hyderabad) hit the real dataset absence trap (no tree-nut-free veg dessert `<= ₹150`); `#15` (Delhi) & `#29` (Pune) reported no chicken biryani available.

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
