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
- Module 10 **REVIEW** (voice only, browser Web Speech API):
  - `apps/web/src/lib/speech.ts` (zero external dependencies):
    - `en-IN`, `hi-IN`, `te-IN` language selector.
    - SSR-safe feature detection (`isSpeechRecognitionSupported`, `isSpeechSynthesisSupported`). Controls are hidden if the browser does not support them.
    - `sanitizeTextForSpeech` strips UUIDs, short `#XXXXXXXX` order IDs (spoken as `"your order"`), `R###`/`D####` internal IDs, `order_id`/`confirmation_id`/`dish_id`/`restaurant_id` key-value pairs, `ALL_CAPS` error codes, Markdown symbols, and `Tool calls (...)` sections.
  - Wired into `apps/web/src/components/GenieChat.tsx` + `apps/web/src/app/globals.css`:
    - **Mic** button fills the input box only — user always presses **Send** (never auto-sends or auto-orders), so spoken `"yes"` goes through the exact same confirmation gate as typed text.
    - **Speaker** toggle reads only Genie's cleaned replies, **off by default**, with a **Stop** button while speaking. Never reads IDs or tool traces.
  - Excluded `**/*.test.ts` in `apps/web/tsconfig.json`; added `apps/web/src/lib/speech.test.ts` (`node --test`, 4/4 tests passed).

### What is left (for Module 10)
- Waiting for user review and `APPROVED` reply before marking Module 10 `DONE` and moving to Module 11 (Ship / README / ARCHITECTURE.md).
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
