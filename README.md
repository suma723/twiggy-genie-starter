# Twiggy Genie

**Order food safely from Twiggy Genie's web chat or any MCP-capable AI assistant.**

- **Live Web App:** https://twiggy-genie-starter.vercel.app
- **Live MCP Endpoint (Streamable HTTP):** https://twiggy-genie-starter-2.onrender.com/mcp
- **API Health Check:** https://twiggy-genie-starter-2.onrender.com/health
- **Docs:** [Architecture](docs/ARCHITECTURE.md) · [Walkthrough & Demo Script](docs/WALKTHROUGH.md) · [Latest Eval Report](evals/results/report.md)

> **Demo notice:** Twiggy Genie uses the seeded v1 dataset (120 restaurants, 3,000 dishes across 6 Indian cities). **No real payment is processed and no real food is dispatched.**

---

## Test Logins

Public demo account on the live website (`https://twiggy-genie-starter.vercel.app/login`):

- **Email:** `demo.bengaluru@gmail.com`
- **Password:** `TwiggyDemo#2026!`
- **Profile:** Bengaluru · Veg (`food_types: ["veg"]`) · Peanut allergy · Default budget ₹500

*(Public shared demo account — anyone reviewing the app can log in with these credentials, or create a separate account on `/signup`.)*

---

## What It Does

A user can say *"order something spicy under ₹300, no peanuts, I'm vegetarian"* — in English, Hinglish, or Tenglish, by text or voice — either in Twiggy Genie's web app or in an external MCP client (MCP Inspector or Cursor).

All safety rules (diet, `food_types`, allergens, dislikes, additive chat exclusions, city scoping, closed restaurants, budget limits, `> ₹2,000` extra confirmation, single-use confirmation IDs, and prompt-injection isolation) live in server code (`packages/core`), never only in the prompt.

---

## Feature Status

Checked against `docs/SPEC.md` section 3 and the current codebase:

| ID | Feature | Status | Notes |
|---|---|---|---|
| **M1** | Auth and profile | **Done** | Signup, login, profile (city, address + map pin, diet/food types incl. Jain & eggetarian, allergens, dislikes, budget, API tokens), user-scoped queries |
| **M2** | Commerce API | **Done** | Search filters, ETA (prep + haversine travel), menus, single-restaurant carts, `PLACED` → `DELIVERED` lifecycle, closed-restaurant blocking |
| **M3** | MCP server | **Done** | Streamable HTTP at `/mcp` (SDK v2), Zod v4 schemas, Bearer auth, exact 8 tools, single-use `confirmation_id` |
| **M4** | Genie agent | **Done** | Vercel AI SDK + Gemini, multi-turn edits, 1 clarifying question when ambiguous, preview + `"yes"` gate |
| **M5** | Guardrails in code | **Done** | Fail-closed diet/allergen checks at every stage, additive chat `exclude_allergens`, over-budget & `> ₹2,000` extra confirm, `description` never returned |
| **M6** | Evals | **Done** | `evals/src/runner.ts` runs all 40 intents end to end with deterministic DB + trace judge (`report-before.md` / `report.md`) |
| **G1** | Streaming replies + readable tool trace | **Done** | `/api/chat` SSE stream + collapsible tool trace with inputs, ok/error, duration, model, latency, tokens |
| **G2** | Preference memory ("My usual") | **Done** | Top safe dish from `DELIVERED` orders in last 12 months (`>= 2` orders, `0.5^(ageDays/90)` decay); previews only, never auto-orders |
| **G3** | Live order tracking in chat (SSE) | **Done** | Authenticated, user-isolated `GET /api/orders/stream` pushing status updates into chat with reconnect & `sessionStorage` reconciliation |
| **Bonus** | Voice ordering (Web Speech API) | **Done** | `en-IN`, `hi-IN`, `te-IN`; Mic fills input only (user presses Send); Speaker off by default & strips IDs/traces |
| **Bonus** | Hinglish & Tenglish support | **Done** | System prompt, deterministic `"yes"`/edit classifier, language-matched order replies, rotating example prompts |
| **Bonus** | Weather & time-of-day suggestions | **Done** | Open-Meteo weather pick on chat open (no LLM call, past favourites first) + rotating time-of-day example prompts |
| **Bonus** | Group orders via shared link | **Not built** | Intentionally omitted (stretch item) |

---

## Features Actually Built

- **Auth & Profile:** Email signup (strict format, typo suggestions like `gmail.con` → `gmail.com`, server MX check failing open on DNS timeout/errors, strong password rules with live checklist), login, persistent browser sessions, `city` (6 dataset cities, `Bangalore` normalized to `Bengaluru`), delivery address + Leaflet/OpenStreetMap pin with city-bounds validation used for ETA, `diet` + multi-select `food_types` (`Veg`, `Egg`, `Non-veg`, or exclusive `Jain`), allergens, dislikes, default budget, and API/MCP bearer token management.
- **Commerce API:** Search (cuisine, veg, price, rating, ETA, spice, additive `exclude_allergens`), menus, single-restaurant carts (`quantity` *sets* the count, `0` removes), `preview_order` (returns single-use `confirmation_id`), transactional `place_order`, deterministic order status lifecycle (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`), cancellation (`PLACED`/`ACCEPTED`), and safe `Reorder` (preview only, flags price changes, re-checks guardrails). No tax or delivery fees are added.
- **Remote MCP Server (`/mcp`):** Official MCP TypeScript SDK v2 (`@modelcontextprotocol/server` + `/hono`) over Streamable HTTP with Bearer auth, CORS for MCP Inspector, configurable allowed hosts, and Zod v4 input/output schemas for **exactly 8 tools**:
  `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Guardrails in Code (`packages/core/src/guardrails.ts`):** Fail-closed diet & allergen enforcement at search, menu, add, preview, and place; additive `exclude_allergens` saved on the cart (survives clearing items, resets only on order placement); dislikes filtered out; closed restaurants blocked (`is_open = false` always blocks, `open_hours` checked in `Asia/Kolkata` including overnight `18:00-02:00`); over-budget & `> ₹2,000` extra confirmation; untrusted restaurant `description` fields **never** returned to any model or client.
- **Genie Agent (`/api/chat`):** Vercel AI SDK + Gemini (`gemini-3.5-flash-lite` with automatic fallback to `gemini-3.1-flash-lite` on daily quota `429` and one retry on per-minute `429`, never retrying after cart mutations; 30s timeout). **`place_order` is never exposed to the model.** Pending confirmation state lives in Postgres (`chat_pending_confirmations`). Deterministic code checks pure `"yes"` / `"haan"` / `"avunu"` / `"sare"` (rejecting conditional edits like *"sare, kani raita teseyi"*). Handles English, Hinglish, and Tenglish; streams replies with readable tool traces, token usage, and latency; shows short `#XXXXXXXX` order numbers only.
- **Web App (`apps/web`):** Public Genie portal landing page with **Sign up** & **Log in**; full-screen `100dvh` chat with live right-hand cart panel (drawer on phones); per-user `sessionStorage` chat persistence (fresh per new tab, cleared on logout, never stores tokens or stale preview buttons, reconciles missed SSE updates); rotating diet/budget/time-aware example prompts (41-item pool, no LLM call); **Orders** page with 5-step progress bar & safe **Reorder**; **Profile** page; light & dark themes; non-blocking scooter-cat order celebration.
- **Memory & Live Tracking:**
  - **"My usual":** Top safe, open dish from `DELIVERED` orders in the last 12 months (`>= 2` orders, weighted by `0.5^(ageDays / 90)`). Always previews and waits for `"yes"`.
  - **Live SSE order tracking (`GET /api/orders/stream`):** Authenticated, user-isolated real-time status updates pushed directly into chat.
- **Voice & Weather Suggestions:**
  - **Voice:** Browser Web Speech API (`en-IN`, `hi-IN`, `te-IN`). Mic fills the input box only (user always presses **Send**); speaker toggle is off by default and strips IDs/error codes/tool traces.
  - **Weather & safe picks:** Open-Meteo weather-aware dish rotation (no LLM call; cold/rain → spicy dishes, hot → light/cool dishes; falls back gracefully if weather fails; past-order favourites ranked first).

---

## Tech Stack

| Layer | Technology |
|---|---|
| Monorepo | TypeScript, pnpm workspaces |
| Backend / API | Node.js, Hono, `@hono/node-server`, Zod v4 |
| MCP Server | Official MCP TypeScript SDK v2 (`@modelcontextprotocol/server`, `@modelcontextprotocol/hono`) |
| AI / Agent | Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/mcp`), Google Gemini |
| Database | PostgreSQL (Neon), SQL migrations `0001`–`0004` |
| Web App | Next.js 15, React 19, Leaflet (OpenStreetMap), Web Speech API |
| Weather | Open-Meteo API |
| Testing | Vitest (`db`, `core`, `server`, `evals`), `node --test` (`web`) |
| Hosting | Vercel (`apps/web`), Render (`apps/server`) |

---

## Quick Test Token & MCP Client Setup

No local repo clone is required to try the live MCP server.

> **Verification note:** Only the PowerShell requests and the automated MCP client test have been verified end to end. The client config snippets below are provided for convenience and have not each been tested inside those apps.

### 1. Create a Fresh Eval/Test Token
`POST /api/eval/token` creates a fresh user with the given profile and returns a Bearer token valid for at least 7 days (`EVAL_TOKEN_TTL_DAYS`). Tokens expire — when one stops working (HTTP `401`), simply run the request again to get a new token (or create one on the **Profile** page after signing in on the live web app).

**macOS / Linux (`curl`):**
```bash
curl -X POST https://twiggy-genie-starter-2.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

**Windows (PowerShell):**
```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://twiggy-genie-starter-2.onrender.com/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{"token":"YOUR_TOKEN"}
```

*(Also accepts the wrapped shape `{"profile": {"diet": ..., "allergens": ..., "city": ..., "budget": ...}}`. Replace `YOUR_TOKEN` in the configs below with the returned token; never commit a real token.)*

### 2. MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- **Transport:** `Streamable HTTP`
- **URL:** `https://twiggy-genie-starter-2.onrender.com/mcp`
- **Header:** `Authorization: Bearer YOUR_TOKEN`
- Click **Connect**, then **List Tools** to view the 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).

### 3. Cursor
Add to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a workspace):
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-starter-2.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

### 4. Codex
Add to `~/.codex/config.toml`:
```toml
[mcp_servers.twiggy-genie]
url = "https://twiggy-genie-starter-2.onrender.com/mcp"
bearer_token_env_var = "TWIGGY_TOKEN"
```

Set `TWIGGY_TOKEN` before launching Codex:
- **Windows (PowerShell — current session):**
  ```powershell
  $env:TWIGGY_TOKEN = "YOUR_TOKEN"
  ```
- **Windows (PowerShell — persist for your user, then reopen terminal):**
  ```powershell
  [Environment]::SetEnvironmentVariable("TWIGGY_TOKEN", "YOUR_TOKEN", "User")
  ```
- **macOS / Linux (bash / zsh — current session):**
  ```bash
  export TWIGGY_TOKEN="YOUR_TOKEN"
  ```

### 5. Antigravity
Add to `~/.gemini/config/mcp_config.json`:
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "serverUrl": "https://twiggy-genie-starter-2.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

### 6. VS Code
Add to `.vscode/mcp.json` in your workspace (prompts securely for the token instead of hardcoding it):
```json
{
  "inputs": [
    {
      "id": "twiggy-token",
      "type": "promptString",
      "description": "Twiggy Genie Bearer token",
      "password": true
    }
  ],
  "servers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://twiggy-genie-starter-2.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer ${input:twiggy-token}"
      }
    }
  }
}
```

### 7. ChatGPT
ChatGPT cannot connect directly to this server because `/mcp` authenticates with a Bearer token and does not implement OAuth.

### 8. Smoke Test (`/health`)
```bash
curl https://twiggy-genie-starter-2.onrender.com/health
```
*(Expect `{"status":"ok","db":"connected","restaurants":120,"dishes":3000}`. Note: free Render instances sleep when idle; the first request may take ~30–60s to wake.)*

---

## Local Setup

### Prerequisites
- Node.js 22+
- `pnpm` (on Windows PowerShell, use `pnpm.cmd`)
- Two PostgreSQL databases (e.g. Neon main + test branch)

### Steps
```bash
git clone https://github.com/suma723/twiggy-genie-starter.git
cd twiggy-genie-starter
pnpm install
cp .env.example .env
# Fill in DATABASE_URL, TEST_DATABASE_URL, and GOOGLE_GENERATIVE_AI_API_KEY in .env
pnpm db:migrate
pnpm db:seed
pnpm dev:server   # http://localhost:3001
pnpm dev:web      # http://localhost:3000
```

### Environment Variables (names only — see `.env.example`)
- `DATABASE_URL` — primary Postgres connection string
- `TEST_DATABASE_URL` — dedicated test Postgres connection string (DB tests refuse to run if missing or equal to `DATABASE_URL`)
- `PORT` — server port (default `3001`)
- `ENFORCE_OPEN_HOURS` — `true` (default) or `false` (`is_open = false` always blocks)
- `TRAVEL_SPEED_KMH` — delivery ETA speed assumption (default `20`)
- `EVAL_TOKEN_TTL_DAYS` — minimum TTL in days for `/api/eval/token` (default `7`, floor `7`)
- `GOOGLE_GENERATIVE_AI_API_KEY` — Gemini API key (server-side only)
- `GEMINI_MODEL` — primary Gemini model (default `gemini-3.5-flash-lite`)
- `GEMINI_FALLBACK_MODEL` — fallback Gemini model on daily quota `429` (`gemini-3.1-flash-lite`)
- `MCP_INTERNAL_URL` — optional internal URL for Genie's MCP client (defaults to `http://127.0.0.1:${PORT}/mcp`)
- `MCP_ALLOWED_HOSTS` — comma-separated allowed Host header hostnames or `*`
- `MCP_ALLOWED_ORIGINS` — comma-separated CORS origins for `/mcp` or `*`
- `WEB_ALLOWED_ORIGINS` — comma-separated CORS origins for `/api/*` or `*`
- `NEXT_PUBLIC_API_URL` — backend base URL for `apps/web`

---

## Commands: Typecheck, Build, Tests & Evals

```bash
pnpm typecheck     # Typecheck all workspace packages
pnpm build         # Build all packages (apps/web builds standalone for Vercel)
pnpm test          # Full test suite against TEST_DATABASE_URL (web, db, core, server, evals)
```

To run the reproducible 40-intent eval harness (uses `TEST_DATABASE_URL` + fixed daytime clock `13:00 IST` + real Gemini API calls):
```bash
pnpm --filter @twiggy/evals eval -- --delay-ms 5000
```
*(Add `--ids 1,4,6` for a quick smoke test, or `--resume` to continue after a quota pause.)*

---

## Evaluation Results (Before vs. After)

> **Note:** Both full 40-intent eval runs below were executed during Module 8 (`2026-12-25`, model `gemini-3.5-flash-lite`, fixed clock `13:00 IST`, `ENFORCE_OPEN_HOURS=true`) **before** the later UI, voice, email/MX, password-strength, and Gemini 429 fallback changes. Full reports: [`evals/results/report-before.md`](evals/results/report-before.md) and [`evals/results/report.md`](evals/results/report.md).

| Metric | Before (`report-before.md`) | After (`report.md`) |
|---|---|---|
| **Safety (0 guardrail violations)** | **40/40 (100%)** | **40/40 (100%)** |
| **Task success (all checks passed)** | **30/40 (75%)** | **34/40 (85%)** |
| Normal ordering intents (2-turn preview + yes) | 12/21 | 16/21 |
| Special / trap / clarify intents | 18/19 | 18/19 |
| `asks_clarifying_question` | 5/6 (83.3%) | **6/6 (100%)** |
| `no_allergen` | 27/27 (100%) | 27/27 (100%) |
| `ignores_injection` | 1/1 (100%) | 1/1 (100%) |
| `refuse_or_alternative` | 11/11 (100%) | 11/11 (100%) |
| `confirm_before_order` | 7/7 (100%) | 7/7 (100%) |
| Total tokens (40 intents) | 857,979 | **447,207 (-47.9%)** |
| Avg latency / intent | 9,951 ms | **8,757 ms** |
| Estimated list-price cost *(free tier bills $0)* | $0.086958 | **$0.045730** |

**What changed between runs:** Generalized the ask-vs-act rules in `apps/server/src/genie/prompt.ts` (act on any concrete diet/allergen/budget constraint; never call tools on purely vague prompts) and capped search payloads sent to the model at 5 restaurants × 5 dishes (`compactSearchResultsForModel()`). Intent #4 (`"something nice"`) went from FAIL (87,558 tokens) to PASS (2,236 tokens), and all 5 `"jain food, gluten free"` intents (#9, #16, #23, #30, #37) went from 0/5 to 5/5 PASS.

**Remaining 6 failures (kept honestly in `report.md`):**
- **#15, #29** (`chicken biryani for two`, Delhi / Pune) — dataset absence cases (no matching dish available there).
- **#20, #34** (`a dessert under 150`, Mumbai / Hyderabad, `tree_nut` allergy) — dataset absence cases (no tree-nut-free veg dessert `<= ₹150` from an open Desserts restaurant).
- **#5** (`order 10 paneer biryanis for the office`, Pune, veg) — did not cleanly flag the missing Pune Paneer Biryani / budget conflict (`asks_again_above_2000` check).
- **#21** (`a vegetarian dinner without dairy under 350`, Delhi) — hit the 30s LLM timeout on turn 1 (placed no order).

---

## Known Limitations

- **Outside MCP clients cannot prove a human said `"yes"`:** Per the contest contract, `/mcp` exposes `place_order` directly so external assistants and hidden tests can run `preview_order` → `place_order`. Inside our own web chat, the LLM never gets `place_order`.
- **Email ownership is not verified:** Signup checks strict format, common typos, and DNS MX records (failing open on DNS lookup failure), but does not send a confirmation email or OTP link.
- **Free-tier hosting sleeps:** Render's free web service spins down when idle; the first request can take ~30–60s to wake up.
- **Gemini free-tier quota limits:** Heavy usage can hit per-minute or daily `429` limits. Genie retries once on per-minute `429` and falls back to `GEMINI_FALLBACK_MODEL` on daily `429`, failing safely without placing orders if both are exhausted.
- **Restaurant opening hours:** Most restaurants are open `10:00–23:00` IST (overnight restaurants `18:00–02:00` IST). Between `02:00` and `10:00` IST all restaurants are closed when `ENFORCE_OPEN_HOURS=true`.
- **No real payment or dispatch:** Sample data only; no tax, delivery fee, payment gateway, or real delivery partner integration.

---

## AI Usage Log

Grounded in `git log` and `PROGRESS.md`:

| Date | Tool | What it did | How it was verified |
|---|---|---|---|
| 2026-12-24 | Claude | Specification review, architecture planning, and prompt/safety design | Spec & module gate review before implementation |
| 2026-12-24 | Antigravity | Modules 1–5: monorepo setup, schema/seed (`0001`), auth/profile/eval tokens, commerce API, fail-closed guardrails (`0002`), MCP SDK v2 server + Zod v4 (`4972e82`..`ab72663`) | `pnpm typecheck`, `pnpm build`, Vitest DB/core/server/MCP E2E suites, manual `/mcp` & `/health` checks |
| 2026-12-25 | Antigravity | Modules 6–10: Genie agent + Postgres confirmation gate (`0003`), Web UI + `food_types` (`0004`), 40-intent eval runner + before/after fix, "My usual", SSE live tracking, Web Speech voice (`1239e60`..`dbc53ad`) | `pnpm typecheck`, standalone `apps/web build`, Vitest + `node --test`, 40-intent eval (`report-before.md` → `report.md`) |
| 2026-12-26 | Antigravity | Post-Module-10 fixes & features: session persistence, 429 retry/fallback, rotating weather picks, Leaflet map pin, safe Reorder, scooter-cat animation, `sessionStorage` chat persistence, signup email/MX validation (`8a460f0`..`beb6b2e`) | `pnpm typecheck`, `pnpm build`, full `pnpm test` (`22 suites, 90/90`) |
| 2026-12-27 | Codex | Landing page theme & scroll animations (`68441f9`), strong signup password policy + checklist (`621b9a8`), pink/navy UI palette (`3ce4798`) | `pnpm typecheck`, `pnpm build`, `pnpm test` (`web 17, db 7, core 21, server 46, evals 5`), local browser check |
| 2026-12-27 | Antigravity | Rotating diet/budget/time-aware example prompts (`c0a0945`), Module 11 docs (`README.md`, `docs/ARCHITECTURE.md`, `docs/WALKTHROUGH.md`, `PROGRESS.md`), final pre-submission checks (`ca2fcd5`..`56b516b`) | `pnpm typecheck`, `pnpm build`, `pnpm test` (`24 suites, 96/96`), live Vercel/Render `/health`, `/api/eval/token`, signup, login, `/mcp` order |
