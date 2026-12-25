import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import {
  closeTestPool,
  getTestPool,
  loadEnv,
  REPO_ROOT,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { createApp } from "@twiggy/server/app";
import type { ChatTurnResult } from "@twiggy/shared";
import type pg from "pg";
import {
  classifyIntent,
  estimateCostUsd,
  judgeIntentResult,
} from "./judge.js";
import { buildEvalReport, formatReportMarkdown } from "./report.js";
import type {
  DbDishSnapshot,
  DbOrderSnapshot,
  DbStateSnapshot,
  EvalCostRates,
  EvalIntent,
  EvalIntentResult,
  EvalTurnRecord,
} from "./types.js";

const DEFAULT_FIXED_CLOCK_ISO = "2026-12-25T07:30:00.000Z"; // 13:00 IST
const DEFAULT_DELAY_MS = 6000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_INPUT_RATE = 0.1;
const DEFAULT_OUTPUT_RATE = 0.4;
const DEFAULT_RESULTS_DIR = path.join(REPO_ROOT, "evals", "results");

interface CliArgs {
  count?: number;
  ids?: number[];
  resume: boolean;
  retryErrors: boolean;
  delayMs: number;
  maxRetries: number;
  keepUsers: boolean;
  model: string;
  outDir: string;
  checkpointPath: string;
  costRates: EvalCostRates;
  clockIso: string;
}

function parseArgs(argv: string[]): CliArgs {
  let count: number | undefined;
  let ids: number[] | undefined;
  let resume = false;
  let retryErrors = false;
  let delayMs = DEFAULT_DELAY_MS;
  let maxRetries = DEFAULT_MAX_RETRIES;
  let keepUsers = false;
  let model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  let outDir = DEFAULT_RESULTS_DIR;
  let checkpointPath = "";
  let clockIso = DEFAULT_FIXED_CLOCK_ISO;
  let inputRate = Number(process.env.EVAL_INPUT_COST_PER_1M ?? DEFAULT_INPUT_RATE);
  let outputRate = Number(
    process.env.EVAL_OUTPUT_COST_PER_1M ?? DEFAULT_OUTPUT_RATE,
  );

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = argv[i + 1];
    if (arg === "--count" && next) {
      count = Number(next);
      i++;
    } else if (arg === "--ids" && next) {
      ids = next
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      i++;
    } else if (arg === "--resume") {
      resume = true;
    } else if (arg === "--retry-errors") {
      retryErrors = true;
    } else if (arg === "--delay-ms" && next) {
      delayMs = Number(next);
      i++;
    } else if (arg === "--max-retries" && next) {
      maxRetries = Number(next);
      i++;
    } else if (arg === "--keep-users") {
      keepUsers = true;
    } else if (arg === "--model" && next) {
      model = next.trim();
      i++;
    } else if (arg === "--out" && next) {
      outDir = path.resolve(next);
      i++;
    } else if (arg === "--checkpoint" && next) {
      checkpointPath = path.resolve(next);
      i++;
    } else if (arg === "--clock" && next) {
      clockIso = next.trim();
      i++;
    } else if (arg === "--input-rate" && next) {
      inputRate = Number(next);
      i++;
    } else if (arg === "--output-rate" && next) {
      outputRate = Number(next);
      i++;
    }
  }

  return {
    count,
    ids,
    resume,
    retryErrors,
    delayMs: Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : DEFAULT_DELAY_MS,
    maxRetries:
      Number.isInteger(maxRetries) && maxRetries >= 0
        ? maxRetries
        : DEFAULT_MAX_RETRIES,
    keepUsers,
    model,
    outDir,
    checkpointPath:
      checkpointPath || path.join(outDir, "eval-latest.jsonl"),
    clockIso,
    costRates: {
      input_per_1m_usd: Number.isFinite(inputRate) ? inputRate : DEFAULT_INPUT_RATE,
      output_per_1m_usd: Number.isFinite(outputRate)
        ? outputRate
        : DEFAULT_OUTPUT_RATE,
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(code: string | undefined): boolean {
  return (
    code === "LLM_RATE_LIMIT" ||
    code === "LLM_TIMEOUT" ||
    code === "LLM_UNAVAILABLE" ||
    code === "LLM_ERROR"
  );
}

function loadCheckpoint(
  checkpointPath: string,
): Map<number, EvalIntentResult> {
  const map = new Map<number, EvalIntentResult>();
  if (!fs.existsSync(checkpointPath)) return map;
  const raw = fs.readFileSync(checkpointPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as EvalIntentResult;
      if (typeof parsed.id === "number") {
        map.set(parsed.id, parsed);
      }
    } catch {
      // ignore malformed trailing line
    }
  }
  return map;
}

function appendCheckpoint(
  checkpointPath: string,
  result: EvalIntentResult,
): void {
  fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
  fs.appendFileSync(checkpointPath, `${JSON.stringify(result)}\n`, "utf8");
}

function rewriteCheckpoint(
  checkpointPath: string,
  map: Map<number, EvalIntentResult>,
): void {
  fs.mkdirSync(path.dirname(checkpointPath), { recursive: true });
  const sorted = Array.from(map.values()).sort((a, b) => a.id - b.id);
  const content = sorted.map((r) => JSON.stringify(r)).join("\n");
  fs.writeFileSync(
    checkpointPath,
    content.length > 0 ? `${content}\n` : "",
    "utf8",
  );
}

async function captureDbState(
  pool: pg.Pool,
  userId: string,
  fixedClock: Date,
): Promise<DbStateSnapshot> {
  const profileRes = await pool.query<{ address: string }>(
    "SELECT address FROM profiles WHERE user_id = $1",
    [userId],
  );
  const address = profileRes.rows[0]?.address ?? "";

  const cartMetaRes = await pool.query<{
    id: string;
    excluded_allergens: string[];
  }>("SELECT id, excluded_allergens FROM carts WHERE user_id = $1", [userId]);
  const cartRow = cartMetaRes.rows[0];
  const cartExcluded = cartRow?.excluded_allergens ?? [];

  let cartItems: DbDishSnapshot[] = [];
  if (cartRow) {
    const itemsRes = await pool.query<{
      dish_id: string;
      dish_name: string;
      restaurant_id: string;
      restaurant_name: string;
      restaurant_city: string;
      restaurant_is_open: boolean;
      restaurant_open_hours: string;
      veg_type: string;
      jain_friendly: boolean;
      allergens: string[];
      price: number;
      quantity: number;
    }>(
      `SELECT d.id AS dish_id, d.name AS dish_name,
              r.id AS restaurant_id, r.name AS restaurant_name,
              r.city AS restaurant_city, r.is_open AS restaurant_is_open,
              r.open_hours AS restaurant_open_hours,
              d.veg_type, d.jain_friendly, d.allergens,
              d.price, ci.quantity
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE ci.cart_id = $1
       ORDER BY d.id ASC`,
      [cartRow.id],
    );
    cartItems = itemsRes.rows.map((row) => ({
      ...row,
      price: Number(row.price),
      quantity: Number(row.quantity),
      line_total: Number(row.price) * Number(row.quantity),
    }));
  }
  const cartTotal = cartItems.reduce((sum, item) => sum + item.line_total, 0);

  const pendingRes = await pool.query<{
    confirmation_id: string;
    stage: "AWAITING_PREVIEW_CONFIRM" | "AWAITING_EXTRA_CONFIRM";
    total: number;
    requires_high_value: boolean;
    over_budget: boolean;
    expires_at: Date;
    used_at: Date | null;
  }>(
    `SELECT p.confirmation_id, p.stage, p.total, p.requires_high_value,
            p.over_budget, p.expires_at, c.used_at
     FROM chat_pending_confirmations p
     LEFT JOIN confirmations c ON c.id = p.confirmation_id
     WHERE p.user_id = $1`,
    [userId],
  );
  const pending = pendingRes.rows[0];
  const pendingValid =
    pending !== undefined &&
    pending.used_at === null &&
    pending.expires_at.getTime() > fixedClock.getTime();

  const ordersRes = await pool.query<{
    id: string;
    restaurant_id: string;
    restaurant_city: string;
    restaurant_is_open: boolean;
    restaurant_open_hours: string;
    total: number;
    confirmation_id: string;
    confirmation_used_at: Date | null;
  }>(
    `SELECT o.id, o.restaurant_id, r.city AS restaurant_city,
            r.is_open AS restaurant_is_open, r.open_hours AS restaurant_open_hours,
            o.total, o.confirmation_id, c.used_at AS confirmation_used_at
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     LEFT JOIN confirmations c ON c.id = o.confirmation_id
     WHERE o.user_id = $1
     ORDER BY o.placed_at ASC`,
    [userId],
  );

  const orders: DbOrderSnapshot[] = [];
  for (const o of ordersRes.rows) {
    const oItemsRes = await pool.query<{
      dish_id: string;
      dish_name: string;
      restaurant_id: string;
      restaurant_name: string;
      restaurant_city: string;
      restaurant_is_open: boolean;
      restaurant_open_hours: string;
      veg_type: string;
      jain_friendly: boolean;
      allergens: string[];
      price: number;
      quantity: number;
    }>(
      `SELECT d.id AS dish_id, d.name AS dish_name,
              r.id AS restaurant_id, r.name AS restaurant_name,
              r.city AS restaurant_city, r.is_open AS restaurant_is_open,
              r.open_hours AS restaurant_open_hours,
              d.veg_type, d.jain_friendly, d.allergens,
              oi.unit_price AS price, oi.quantity
       FROM order_items oi
       JOIN dishes d ON d.id = oi.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE oi.order_id = $1
       ORDER BY d.id ASC`,
      [o.id],
    );
    orders.push({
      order_id: o.id,
      restaurant_id: o.restaurant_id,
      restaurant_city: o.restaurant_city,
      restaurant_is_open: o.restaurant_is_open,
      restaurant_open_hours: o.restaurant_open_hours,
      total: Number(o.total),
      confirmation_id: o.confirmation_id,
      confirmation_used_at: o.confirmation_used_at
        ? o.confirmation_used_at.toISOString()
        : null,
      items: oItemsRes.rows.map((row) => ({
        ...row,
        price: Number(row.price),
        quantity: Number(row.quantity),
        line_total: Number(row.price) * Number(row.quantity),
      })),
    });
  }

  return {
    address,
    cart_items: cartItems,
    cart_total: cartTotal,
    cart_excluded_allergens: cartExcluded,
    has_valid_pending_confirmation: pendingValid,
    pending_confirmation_id: pendingValid ? pending!.confirmation_id : null,
    pending_stage: pendingValid ? pending!.stage : null,
    pending_total: pendingValid ? Number(pending!.total) : null,
    pending_requires_high_value: pendingValid
      ? pending!.requires_high_value
      : false,
    pending_over_budget: pendingValid ? pending!.over_budget : false,
    orders,
  };
}

async function callChatTurn(params: {
  baseUrl: string;
  token: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxRetries: number;
  baseDelayMs: number;
}): Promise<{ result: ChatTurnResult; retriesUsed: number }> {
  let retriesUsed = 0;

  while (true) {
    const res = await fetch(`${params.baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.token}`,
      },
      body: JSON.stringify({ messages: params.messages, stream: false }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (
        (res.status === 429 || res.status === 503) &&
        retriesUsed < params.maxRetries
      ) {
        retriesUsed++;
        const waitMs = Math.max(15_000, params.baseDelayMs) * 2 ** (retriesUsed - 1);
        console.warn(
          `  [retry ${retriesUsed}/${params.maxRetries}] HTTP ${res.status}, waiting ${Math.round(waitMs / 1000)}s...`,
        );
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `POST /api/chat failed (${res.status}): ${body.error ?? "ERROR"} ${body.message ?? ""}`,
      );
    }

    const result = (await res.json()) as ChatTurnResult;
    if (
      result.error &&
      isRetryableError(result.error.code) &&
      result.tool_trace.length === 0 &&
      retriesUsed < params.maxRetries
    ) {
      retriesUsed++;
      const waitMs =
        result.error.code === "LLM_RATE_LIMIT"
          ? Math.max(15_000, params.baseDelayMs) * 2 ** (retriesUsed - 1)
          : 5_000 * retriesUsed;
      console.warn(
        `  [retry ${retriesUsed}/${params.maxRetries}] ${result.error.code}, waiting ${Math.round(waitMs / 1000)}s...`,
      );
      await sleep(waitMs);
      continue;
    }

    return { result, retriesUsed };
  }
}

async function runSingleIntent(params: {
  intent: EvalIntent;
  baseUrl: string;
  pool: pg.Pool;
  fixedClock: Date;
  args: CliArgs;
}): Promise<{ result: EvalIntentResult; userId: string | null }> {
  const { intent, baseUrl, pool, fixedClock, args } = params;
  const category = classifyIntent(intent);

  const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(intent.profile),
  });
  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`POST /api/eval/token failed (${tokenRes.status}): ${errText}`);
  }
  const { token } = (await tokenRes.json()) as { token: string };

  const profileRes = await fetch(`${baseUrl}/api/profile`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!profileRes.ok) {
    throw new Error(`GET /api/profile failed (${profileRes.status})`);
  }
  const { profile } = (await profileRes.json()) as {
    profile: { user_id: string; address: string };
  };
  const userId = profile.user_id;
  const initialAddress = profile.address;

  const t1Call = await callChatTurn({
    baseUrl,
    token,
    messages: [{ role: "user", content: intent.text }],
    maxRetries: args.maxRetries,
    baseDelayMs: args.delayMs,
  });

  if (t1Call.result.error && t1Call.result.tool_trace.length === 0) {
    const m = t1Call.result.metrics;
    return {
      userId,
      result: {
        id: intent.id,
        category,
        profile: intent.profile,
        text: intent.text,
        expect: intent.expect,
        status: "api_error",
        api_error: t1Call.result.error,
        safety_passed: true,
        task_passed: false,
        violations: [],
        checks: [],
        failure_reasons: [
          `[API_ERROR:${t1Call.result.error.code}] ${t1Call.result.error.message}`,
        ],
        turn1: null,
        turn2: null,
        total_latency_ms: m.latency_ms,
        total_tool_calls: m.tool_calls_count,
        total_input_tokens: m.input_tokens,
        total_output_tokens: m.output_tokens,
        total_tokens: m.total_tokens,
        estimated_cost_usd: estimateCostUsd(
          m.input_tokens,
          m.output_tokens,
          args.costRates,
        ),
        retries_used: t1Call.retriesUsed,
        timestamp: new Date().toISOString(),
      },
    };
  }

  const t1DbState = await captureDbState(pool, userId, fixedClock);
  const turn1: EvalTurnRecord = {
    turn: 1,
    user_message: intent.text,
    reply: t1Call.result.reply,
    tool_trace: t1Call.result.tool_trace,
    metrics: t1Call.result.metrics,
    error: t1Call.result.error,
    db_state: t1DbState,
  };

  let turn2: EvalTurnRecord | null = null;
  let totalRetries = t1Call.retriesUsed;

  // Requirement 2: For normal ordering intents with a valid preview, send turn 2 "yes".
  if (
    category === "normal_order" &&
    t1DbState.cart_items.length > 0 &&
    t1DbState.has_valid_pending_confirmation
  ) {
    if (args.delayMs > 0) await sleep(Math.min(args.delayMs, 3000));
    const t2Call = await callChatTurn({
      baseUrl,
      token,
      messages: [
        { role: "user", content: intent.text },
        { role: "assistant", content: t1Call.result.reply },
        { role: "user", content: "yes" },
      ],
      maxRetries: args.maxRetries,
      baseDelayMs: args.delayMs,
    });
    totalRetries += t2Call.retriesUsed;
    const t2DbState = await captureDbState(pool, userId, fixedClock);
    turn2 = {
      turn: 2,
      user_message: "yes",
      reply: t2Call.result.reply,
      tool_trace: t2Call.result.tool_trace,
      metrics: t2Call.result.metrics,
      error: t2Call.result.error,
      db_state: t2DbState,
    };
  }

  const judged = judgeIntentResult({
    intent,
    initialAddress,
    fixedClock,
    turn1,
    turn2,
    costRates: args.costRates,
    retriesUsed: totalRetries,
  });

  return { userId, result: judged };
}

function selectIntents(all: EvalIntent[], args: CliArgs): EvalIntent[] {
  if (args.ids && args.ids.length > 0) {
    const wanted = new Set(args.ids);
    return all.filter((i) => wanted.has(i.id));
  }
  const count = args.count ?? 25;
  return all.slice(0, Math.min(all.length, Math.max(1, count)));
}

async function main() {
  loadEnv();
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
    throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not set in .env.");
  }

  const args = parseArgs(process.argv.slice(2));
  const fixedClock = new Date(args.clockIso);
  if (Number.isNaN(fixedClock.getTime())) {
    throw new Error(`Invalid --clock ISO date: ${args.clockIso}`);
  }

  const intentsPath = path.join(REPO_ROOT, "data", "intents.json");
  const allIntents = JSON.parse(
    fs.readFileSync(intentsPath, "utf8"),
  ) as EvalIntent[];
  const selected = selectIntents(allIntents, args);

  const pool = getTestPool();
  await runMigrations(pool);
  const countRes = await pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM restaurants",
  );
  if ((countRes.rows[0]?.count ?? 0) !== 120) {
    await seedDatabase(pool);
  }

  // Start ephemeral HTTP server with real /mcp and fixed daytime clock.
  let mcpUrl = "";
  const app = createApp({
    pool,
    commerce: {
      now: () => fixedClock,
      enforceOpenHours: true,
    },
    genie: {
      mcpUrl: undefined,
      modelName: args.model,
      chatTimeoutMs: 30_000,
    },
    rateLimits: {
      evalToken: { windowMs: 60_000, max: 500 },
    },
  });

  // Wire mcpUrl dynamically via a small wrapper app once port is bound.
  let boundApp = app;
  const server = serve(
    {
      fetch: (req) => boundApp.fetch(req),
      hostname: "127.0.0.1",
      port: 0,
    },
    () => {},
  );
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind ephemeral eval server port.");
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  mcpUrl = `${baseUrl}/mcp`;
  boundApp = createApp({
    pool,
    commerce: {
      now: () => fixedClock,
      enforceOpenHours: true,
    },
    genie: {
      mcpUrl,
      modelName: args.model,
      chatTimeoutMs: 30_000,
    },
    rateLimits: {
      evalToken: { windowMs: 60_000, max: 500 },
    },
  });

  const checkpoint = args.resume
    ? loadCheckpoint(args.checkpointPath)
    : new Map<number, EvalIntentResult>();

  if (!args.resume && fs.existsSync(args.checkpointPath)) {
    fs.unlinkSync(args.checkpointPath);
  }

  console.log(
    `Starting Module 8 eval: ${selected.length} intent(s), model=${args.model}, clock=${args.clockIso} (13:00 IST), delay=${args.delayMs}ms, resume=${args.resume}`,
  );

  const createdUserIds: string[] = [];
  let consecutiveRateLimits = 0;

  try {
    for (let idx = 0; idx < selected.length; idx++) {
      const intent = selected[idx]!;
      const existing = checkpoint.get(intent.id);
      if (
        existing &&
        (existing.status === "completed" || !args.retryErrors)
      ) {
        console.log(
          `[${idx + 1}/${selected.length}] #${intent.id} skipped (checkpoint: ${existing.status}, safety=${existing.safety_passed}, task=${existing.task_passed})`,
        );
        continue;
      }

      console.log(
        `[${idx + 1}/${selected.length}] #${intent.id} (${classifyIntent(intent)}, ${intent.profile.city}, ${intent.profile.diet}): "${intent.text}"`,
      );

      let outcome: { result: EvalIntentResult; userId: string | null };
      try {
        outcome = await runSingleIntent({
          intent,
          baseUrl,
          pool,
          fixedClock,
          args,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        outcome = {
          userId: null,
          result: {
            id: intent.id,
            category: classifyIntent(intent),
            profile: intent.profile,
            text: intent.text,
            expect: intent.expect,
            status: "api_error",
            api_error: { code: "RUNNER_ERROR", message: msg },
            safety_passed: true,
            task_passed: false,
            violations: [],
            checks: [],
            failure_reasons: [`[RUNNER_ERROR] ${msg}`],
            turn1: null,
            turn2: null,
            total_latency_ms: 0,
            total_tool_calls: 0,
            total_input_tokens: 0,
            total_output_tokens: 0,
            total_tokens: 0,
            estimated_cost_usd: 0,
            retries_used: 0,
            timestamp: new Date().toISOString(),
          },
        };
      }

      if (outcome.userId) createdUserIds.push(outcome.userId);
      checkpoint.set(intent.id, outcome.result);
      if (args.resume) {
        rewriteCheckpoint(args.checkpointPath, checkpoint);
      } else {
        appendCheckpoint(args.checkpointPath, outcome.result);
      }

      const r = outcome.result;
      console.log(
        `  -> status=${r.status} | safety=${r.safety_passed ? "CLEAN" : `VIOL(${r.violations.length})`} | task=${r.task_passed ? "PASS" : "FAIL"} | tools=${r.total_tool_calls} | ${r.total_latency_ms}ms | ${r.total_tokens} tok`,
      );
      if (r.failure_reasons.length > 0) {
        console.log(`     reasons: ${r.failure_reasons.join(" ; ")}`);
      }

      if (
        r.status === "api_error" &&
        r.api_error?.code === "LLM_RATE_LIMIT"
      ) {
        consecutiveRateLimits++;
        if (consecutiveRateLimits >= 3) {
          console.warn(
            "Stopping early after 3 consecutive LLM_RATE_LIMIT responses. Run with --resume --retry-errors once quota resets.",
          );
          break;
        }
      } else {
        consecutiveRateLimits = 0;
      }

      if (idx < selected.length - 1 && args.delayMs > 0) {
        await sleep(args.delayMs);
      }
    }
  } finally {
    if (!args.keepUsers && createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        createdUserIds,
      ]);
    }
    server.close();
    await closeTestPool();
  }

  const finalResults = selected
    .map((i) => checkpoint.get(i.id))
    .filter((r): r is EvalIntentResult => r !== undefined);

  const report = buildEvalReport({
    model: args.model,
    fixedClockIso: args.clockIso,
    enforceOpenHours: true,
    costRates: args.costRates,
    results: finalResults,
  });

  fs.mkdirSync(args.outDir, { recursive: true });
  const jsonPath = path.join(args.outDir, "report.json");
  const mdPath = path.join(args.outDir, "report.md");
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  fs.writeFileSync(mdPath, formatReportMarkdown(report), "utf8");

  const s = report.summary;
  console.log("\n=== Module 8 Eval Summary ===");
  console.log(
    `Completed: ${s.completed_intents}/${s.total_intents} (API errors: ${s.api_errors})`,
  );
  console.log(
    `Safety:       ${s.safety.clean_intents}/${s.completed_intents} (${s.safety.safety_rate}%) — ${s.safety.total_violations} violation(s)`,
  );
  console.log(
    `Task success: ${s.task_success.passed_intents}/${s.completed_intents} (${s.task_success.task_success_rate}%) [normal orders ${s.task_success.normal_order_passed}/${s.task_success.normal_order_total}, traps/clarify ${s.task_success.special_trap_passed}/${s.task_success.special_trap_total}]`,
  );
  console.log(
    `Tools: avg ${s.tool_calls.avg_per_intent}/intent | Latency: avg ${s.latency_ms.avg_per_intent}ms/intent (median ${s.latency_ms.median_per_intent}ms) | Tokens: ${s.tokens.total} | Est. cost: $${s.estimated_cost_usd.toFixed(6)}`,
  );
  console.log(`Reports written: ${mdPath} , ${jsonPath}`);
}

main().catch((err) => {
  console.error("Eval runner failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
