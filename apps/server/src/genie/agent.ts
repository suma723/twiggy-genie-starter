import { google } from "@ai-sdk/google";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import {
  computeCartHash,
  type CommerceService,
} from "@twiggy/core";
import {
  clearPendingConfirmation,
  getActivePendingConfirmation,
  getProfile,
  loadUserCart,
  updatePendingConfirmationStage,
  upsertPendingConfirmation,
  type StoredPendingConfirmation,
} from "@twiggy/db";
import type {
  ChatMessageInput,
  ChatStreamEvent,
  ChatTurnMetrics,
  ChatTurnResult,
  OrderOutput,
  OrderPreviewOutput,
  PendingConfirmationState,
  ToolTraceEntry,
} from "@twiggy/shared";
import { isStepCount, streamText, type LanguageModel, type ToolSet } from "ai";
import type pg from "pg";
import { classifyConfirmationIntent } from "./confirmation-gate.js";
import {
  detectChatLanguage,
  formatOrderPlacedMessage,
  formatSecondConfirmationMessage,
  sanitizeUserFacingText,
  type ChatLanguage,
} from "./format.js";
import { buildGenieSystemPrompt } from "./prompt.js";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_CHAT_TIMEOUT_MS = 30_000;
export const MAX_SEARCH_RESTAURANTS_FOR_MODEL = 5;
export const MAX_DISHES_PER_RESTAURANT_FOR_MODEL = 5;
export const MAX_MODEL_MESSAGES_CONTEXT = 12;
const ALLOWED_MODEL_TOOLS = new Set([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "track_order",
  "cancel_order",
]);

export function resolveGeminiModelName(override?: string): string {
  const name = override?.trim() || process.env.GEMINI_MODEL?.trim();
  return name && name.length > 0 ? name : DEFAULT_GEMINI_MODEL;
}

export function resolveFallbackGeminiModelName(
  override?: string | null,
): string | null {
  if (override !== undefined) {
    const trimmed = override?.trim() ?? "";
    return trimmed.length > 0 ? trimmed : null;
  }
  const envVal = process.env.GEMINI_FALLBACK_MODEL?.trim();
  return envVal && envVal.length > 0 ? envVal : null;
}

export interface GenieAgentOptions {
  pool: pg.Pool;
  commerce: CommerceService;
  mcpUrl: string;
  modelName?: string;
  fallbackModelName?: string | null;
  now?: () => Date;
  chatTimeoutMs?: number;
  /**
   * Optional override for tests so CI runs deterministically without hitting Gemini quota.
   */
  modelFactory?: (modelName: string) => LanguageModel;
  /**
   * Optional hook invoked in tests to inspect the exact tool names exposed to the model.
   */
  onModelToolsPrepared?: (toolNames: string[]) => void;
}

function toPublicPending(
  stored: StoredPendingConfirmation | null,
): PendingConfirmationState | null {
  if (!stored) return null;
  return {
    confirmation_id: stored.confirmation_id,
    stage: stored.stage,
    total: stored.total,
    budget_limit: stored.budget_limit,
    over_budget: stored.over_budget,
    over_budget_by: stored.over_budget_by,
    requires_high_value: stored.requires_high_value,
    expires_at: stored.expires_at,
    preview: stored.preview,
  };
}

export function compactSearchResultsForModel(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const rawResults = data.results;
  if (!Array.isArray(rawResults)) return data;

  const totalRestaurants = rawResults.length;
  const sliced = rawResults
    .slice(0, MAX_SEARCH_RESTAURANTS_FOR_MODEL)
    .map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const e = entry as {
        restaurant?: Record<string, unknown>;
        eta_minutes?: unknown;
        matching_dishes?: unknown;
      };
      const r = e.restaurant ?? {};
      const compactRestaurant = {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        open_hours: r.open_hours,
        is_open: r.is_open,
        price_band: r.price_band,
      };
      const dishes = Array.isArray(e.matching_dishes)
        ? e.matching_dishes
        : [];
      const shownDishes = dishes.slice(0, MAX_DISHES_PER_RESTAURANT_FOR_MODEL);
      return {
        restaurant: compactRestaurant,
        eta_minutes: e.eta_minutes,
        matching_dishes: shownDishes,
        ...(dishes.length > shownDishes.length
          ? { total_matching_dishes: dishes.length }
          : {}),
      };
    });

  return {
    results: sliced,
    total_restaurants_found: totalRestaurants,
    ...(totalRestaurants > sliced.length ? { truncated: true } : {}),
  };
}

function redactSecret(value: unknown, secret: string): unknown {
  if (!secret || secret.length < 4) return value;
  if (typeof value === "string") {
    return value.includes(secret) ? value.replaceAll(secret, "[REDACTED]") : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecret(item, secret));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactSecret(v, secret);
    }
    return out;
  }
  return value;
}

function extractMcpJson(result: unknown): {
  isError: boolean;
  data: Record<string, unknown> | null;
} {
  if (!result || typeof result !== "object") {
    return { isError: false, data: null };
  }
  const r = result as {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content?: Array<{ type?: string; text?: string }>;
  };
  const isError = Boolean(r.isError);
  if (r.structuredContent && typeof r.structuredContent === "object") {
    return { isError, data: r.structuredContent };
  }
  const firstText = Array.isArray(r.content)
    ? r.content.find((c) => c.type === "text" && typeof c.text === "string")
        ?.text
    : undefined;
  if (firstText) {
    try {
      const parsed = JSON.parse(firstText) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { isError, data: parsed as Record<string, unknown> };
      }
    } catch {
      return { isError, data: { message: firstText } };
    }
  }
  return { isError, data: null };
}

export interface ClassifiedLlmError {
  code: string;
  message: string;
  kind: "timeout" | "daily_rate_limit" | "minute_rate_limit" | "other";
  retryAfterMs: number | null;
}

function extractRetryAfterMs(err: unknown, rawMessage: string): number | null {
  if (typeof err === "object" && err !== null && "responseHeaders" in err) {
    const headers = (err as { responseHeaders?: Record<string, string> })
      .responseHeaders;
    if (headers && typeof headers === "object") {
      const key = Object.keys(headers).find(
        (k) => k.toLowerCase() === "retry-after",
      );
      if (key) {
        const val = headers[key]?.trim();
        const seconds = Number(val);
        if (Number.isFinite(seconds) && seconds > 0) {
          return Math.round(seconds * 1000);
        }
      }
    }
  }

  const retryInMatch = /retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds)?/i.exec(
    rawMessage,
  );
  if (retryInMatch) {
    const amount = Number(retryInMatch[1]);
    const unit = (retryInMatch[2] ?? "s").toLowerCase();
    if (Number.isFinite(amount) && amount > 0) {
      return Math.round(unit === "ms" ? amount : amount * 1000);
    }
  }

  return null;
}

export function classifyLlmError(err: unknown): ClassifiedLlmError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === "object" && err !== null && "statusCode" in err
      ? Number((err as { statusCode?: unknown }).statusCode)
      : undefined;

  const lower = rawMessage.toLowerCase();
  const isTimeout =
    (err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")) ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("aborted");

  if (isTimeout) {
    return {
      code: "LLM_TIMEOUT",
      kind: "timeout",
      retryAfterMs: null,
      message:
        "Genie took too long to respond (30s timeout). Please try again. No order was placed.",
    };
  }

  const isDailyQuota =
    lower.includes("per day") ||
    lower.includes("per_day") ||
    lower.includes("perday") ||
    lower.includes("daily") ||
    lower.includes("rpd") ||
    lower.includes("requests_per_model_per_day");

  const isRateLimited =
    status === 429 ||
    status === 503 ||
    lower.includes("rate limit") ||
    lower.includes("quota") ||
    lower.includes("high demand") ||
    lower.includes("resource exhausted") ||
    lower.includes("overloaded") ||
    lower.includes("too many requests");

  if (isRateLimited && isDailyQuota) {
    return {
      code: "LLM_RATE_LIMITED",
      kind: "daily_rate_limit",
      retryAfterMs: null,
      message:
        "Genie has reached today's Gemini quota limit (and fallback model is unavailable or also limited). Please try again later. No order was placed.",
    };
  }

  if (isRateLimited) {
    return {
      code: "LLM_RATE_LIMITED",
      kind: "minute_rate_limit",
      retryAfterMs: extractRetryAfterMs(err, rawMessage),
      message:
        "Genie is busy right now (Gemini is rate-limited or under high demand). Please try again in a moment. No order was placed.",
    };
  }

  return {
    code: "LLM_UNAVAILABLE",
    kind: "other",
    retryAfterMs: null,
    message:
      "Genie couldn't reach the AI model right now. Please try again. No order was placed.",
  };
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("Aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function isPendingMatchingLiveCart(
  pool: pg.Pool,
  userId: string,
  pending: StoredPendingConfirmation,
): Promise<boolean> {
  const raw = await loadUserCart(pool, userId);
  if (!raw.restaurantId || raw.items.length === 0) return false;
  const total = raw.items.reduce(
    (sum, item) => sum + item.dish.price * item.quantity,
    0,
  );
  const liveHash = computeCartHash(
    raw.restaurantId,
    raw.items.map((item) => ({
      dish_id: item.dish.id,
      quantity: item.quantity,
      unit_price: item.dish.price,
    })),
  );
  return liveHash === pending.cart_hash && total === pending.total;
}

export async function getValidPendingConfirmation(
  pool: pg.Pool,
  userId: string,
  now: Date = new Date(),
): Promise<StoredPendingConfirmation | null> {
  const pending = await getActivePendingConfirmation(pool, userId, now);
  if (!pending) return null;
  const stillValid = await isPendingMatchingLiveCart(pool, userId, pending);
  if (!stillValid) {
    await clearPendingConfirmation(pool, userId);
    return null;
  }
  return pending;
}

async function openMcpClient(
  mcpUrl: string,
  bearerToken: string,
): Promise<MCPClient> {
  return createMCPClient({
    transport: {
      type: "http",
      url: mcpUrl,
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });
}

async function executePendingConfirmationStep(params: {
  options: GenieAgentOptions;
  userId: string;
  bearerToken: string;
  pending: StoredPendingConfirmation;
  language: ChatLanguage;
  startedAt: number;
  modelName: string;
  emit: (event: ChatStreamEvent) => void;
}): Promise<ChatTurnResult> {
  const {
    options,
    userId,
    bearerToken,
    pending,
    language,
    startedAt,
    modelName,
    emit,
  } = params;
  const toolTrace: ToolTraceEntry[] = [];

  // Re-check live cart matches the previewed cart before ANY confirmation step.
  const cartStillMatches = await isPendingMatchingLiveCart(
    options.pool,
    userId,
    pending,
  );
  if (!cartStillMatches) {
    await clearPendingConfirmation(options.pool, userId);
    const reply =
      "Your cart or prices changed since the last preview. I've cleared that preview—please ask for a fresh preview before placing the order.";
    emit({ type: "preview", pending_confirmation: null });
    emit({ type: "text", delta: reply });
    const metrics: ChatTurnMetrics = {
      model: modelName,
      latency_ms: Date.now() - startedAt,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      tool_calls_count: 0,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply,
      tool_trace: toolTrace,
      pending_confirmation: null,
      order: null,
      metrics,
    };
    emit({ type: "done", result });
    return result;
  }

  const needsExtraConfirm =
    pending.requires_high_value || pending.over_budget;

  // Stage 1 -> Stage 2 for > ₹2,000 or over-budget orders: NEVER place on first "yes".
  if (pending.stage === "AWAITING_PREVIEW_CONFIRM" && needsExtraConfirm) {
    const updated = await updatePendingConfirmationStage(
      options.pool,
      userId,
      pending.confirmation_id,
      "AWAITING_EXTRA_CONFIRM",
    );
    const pub = toPublicPending(updated);
    const reply = formatSecondConfirmationMessage(pending, language);
    emit({ type: "preview", pending_confirmation: pub });
    emit({ type: "text", delta: reply });
    const metrics: ChatTurnMetrics = {
      model: modelName,
      latency_ms: Date.now() - startedAt,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      tool_calls_count: 0,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply,
      tool_trace: toolTrace,
      pending_confirmation: pub,
      order: null,
      metrics,
    };
    emit({ type: "done", result });
    return result;
  }

  // Final confirmation -> application code calls MCP place_order directly.
  const placeArgs: Record<string, unknown> = {
    confirmation_id: pending.confirmation_id,
    confirm_high_value: pending.requires_high_value,
    confirm_over_budget: pending.over_budget,
  };

  let mcpClient: MCPClient | null = null;
  const callStarted = Date.now();
  try {
    mcpClient = await openMcpClient(options.mcpUrl, bearerToken);
    const rawResult = await mcpClient.callTool({
      name: "place_order",
      arguments: placeArgs,
    });
    const durationMs = Date.now() - callStarted;
    const parsed = extractMcpJson(rawResult);

    if (parsed.isError) {
      const errCode = String(parsed.data?.error ?? "ORDER_FAILED");
      const errMsg = String(
        parsed.data?.message ?? "Could not place the order.",
      );
      const entry: ToolTraceEntry = {
        tool: "place_order",
        input: placeArgs,
        error: { code: errCode, message: errMsg },
        duration_ms: durationMs,
      };
      toolTrace.push(entry);
      emit({ type: "tool_trace", entry });

      if (
        errCode === "CONFIRMATION_EXPIRED" ||
        errCode === "CONFIRMATION_INVALID" ||
        errCode === "CONFIRMATION_ALREADY_USED" ||
        errCode === "CART_CHANGED" ||
        errCode === "ALLERGEN_BLOCKED" ||
        errCode === "DIET_BLOCKED" ||
        errCode === "RESTAURANT_CLOSED"
      ) {
        await clearPendingConfirmation(options.pool, userId);
        emit({ type: "preview", pending_confirmation: null });
      }

      const reply = sanitizeUserFacingText(
        `I couldn't place your order (${errCode}): ${errMsg}`,
        [pending.confirmation_id],
      );
      emit({ type: "text", delta: reply });
      const metrics: ChatTurnMetrics = {
        model: modelName,
        latency_ms: Date.now() - startedAt,
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        tool_calls_count: toolTrace.length,
      };
      emit({ type: "metrics", metrics });
      const result: ChatTurnResult = {
        reply,
        tool_trace: toolTrace,
        pending_confirmation: null,
        order: null,
        metrics,
        error: { code: errCode, message: errMsg },
      };
      emit({ type: "done", result });
      return result;
    }

    const order = parsed.data as unknown as OrderOutput;
    const entry: ToolTraceEntry = {
      tool: "place_order",
      input: placeArgs,
      output: redactSecret(order, bearerToken),
      duration_ms: durationMs,
    };
    toolTrace.push(entry);
    emit({ type: "tool_trace", entry });

    await clearPendingConfirmation(options.pool, userId);
    emit({ type: "preview", pending_confirmation: null });
    emit({ type: "order", order });

    const reply = formatOrderPlacedMessage(order, language);
    emit({ type: "text", delta: reply });
    const metrics: ChatTurnMetrics = {
      model: modelName,
      latency_ms: Date.now() - startedAt,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      tool_calls_count: toolTrace.length,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply,
      tool_trace: toolTrace,
      pending_confirmation: null,
      order,
      metrics,
    };
    emit({ type: "done", result });
    return result;
  } finally {
    if (mcpClient) {
      await mcpClient.close().catch(() => {});
    }
  }
}

export async function runGenieConfirmButton(params: {
  options: GenieAgentOptions;
  userId: string;
  bearerToken: string;
  confirmationId?: string;
  messages?: ChatMessageInput[];
}): Promise<{ ok: true; result: ChatTurnResult } | { ok: false; code: string; message: string }> {
  const { options, userId, bearerToken, confirmationId, messages } = params;
  const now = options.now ? options.now() : new Date();
  const modelName = resolveGeminiModelName(options.modelName);
  const startedAt = Date.now();
  const language = detectChatLanguage(messages ?? []);

  const pending = await getActivePendingConfirmation(options.pool, userId, now);
  if (!pending) {
    return {
      ok: false,
      code: "NO_PENDING_CONFIRMATION",
      message: "No active order preview to confirm. Ask Genie for a preview first.",
    };
  }
  if (confirmationId && pending.confirmation_id !== confirmationId) {
    return {
      ok: false,
      code: "CONFIRMATION_MISMATCH",
      message: "That preview is no longer current. Please review the latest preview.",
    };
  }

  const result = await executePendingConfirmationStep({
    options,
    userId,
    bearerToken,
    pending,
    language,
    startedAt,
    modelName,
    emit: () => {},
  });
  return { ok: true, result };
}

export async function runGenieTurn(params: {
  options: GenieAgentOptions;
  userId: string;
  bearerToken: string;
  messages: ChatMessageInput[];
  onEvent?: (event: ChatStreamEvent) => void;
}): Promise<ChatTurnResult> {
  const { options, userId, bearerToken, messages } = params;
  const emit = params.onEvent ?? (() => {});
  const startedAt = Date.now();
  const now = options.now ? options.now() : new Date();
  const modelName = resolveGeminiModelName(options.modelName);

  const lastMessage = messages[messages.length - 1];
  const lastUserText = lastMessage?.role === "user" ? lastMessage.content : "";
  const intent = classifyConfirmationIntent(lastUserText);
  const language = detectChatLanguage(messages);

  // 1. Check active DB-persisted pending confirmation for an earlier turn's preview.
  const activePending = await getActivePendingConfirmation(
    options.pool,
    userId,
    now,
  );

  if (activePending && intent === "confirm") {
    return executePendingConfirmationStep({
      options,
      userId,
      bearerToken,
      pending: activePending,
      language,
      startedAt,
      modelName,
      emit,
    });
  }

  if (activePending && intent === "decline") {
    await clearPendingConfirmation(options.pool, userId);
    const reply =
      "No problem — I haven't placed the order. Tell me what you'd like to change or order instead.";
    emit({ type: "preview", pending_confirmation: null });
    emit({ type: "text", delta: reply });
    const metrics: ChatTurnMetrics = {
      model: modelName,
      latency_ms: Date.now() - startedAt,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      tool_calls_count: 0,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply,
      tool_trace: [],
      pending_confirmation: null,
      order: null,
      metrics,
    };
    emit({ type: "done", result });
    return result;
  }

  // 2. Normal agent turn — connects to /mcp via @ai-sdk/mcp and STRIPS place_order.
  const profile = await getProfile(options.pool, userId);
  if (!profile) {
    const err = { code: "NOT_FOUND", message: "User profile not found." };
    emit({ type: "error", ...err });
    const metrics: ChatTurnMetrics = {
      model: modelName,
      latency_ms: Date.now() - startedAt,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      tool_calls_count: 0,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply: err.message,
      tool_trace: [],
      pending_confirmation: toPublicPending(activePending),
      order: null,
      metrics,
      error: err,
    };
    emit({ type: "done", result });
    return result;
  }

  const [recentOrders, usual] = await Promise.all([
    options.commerce.listOrders(userId).catch(() => []),
    options.commerce.getUsual(userId).catch(() => null),
  ]);
  const knownOrderIds = recentOrders.map((o) => o.order_id);

  const toolTrace: ToolTraceEntry[] = [];
  let latestPending: StoredPendingConfirmation | null = activePending;
  let mcpClient: MCPClient | null = null;
  let rawReply = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let activeModel = modelName;
  let cartMutatedInTurn = false;
  const fallbackModel = resolveFallbackGeminiModelName(
    options.fallbackModelName,
  );

  try {
    mcpClient = await openMcpClient(options.mcpUrl, bearerToken);
    const rawTools = await mcpClient.tools();

    // STRICT SAFETY GATE: never expose place_order to the LLM.
    const modelTools: ToolSet = {};
    for (const [toolName, toolDef] of Object.entries(rawTools)) {
      if (toolName === "place_order" || !ALLOWED_MODEL_TOOLS.has(toolName)) {
        continue;
      }

      const originalExecute = toolDef.execute;
      if (typeof originalExecute !== "function") {
        modelTools[toolName] = toolDef;
        continue;
      }

      modelTools[toolName] = {
        ...toolDef,
        execute: async (args: unknown, execOptions: unknown) => {
          const callStart = Date.now();
          const safeInput = redactSecret(
            (args && typeof args === "object"
              ? args
              : {}) as Record<string, unknown>,
            bearerToken,
          ) as Record<string, unknown>;

          try {
            const out = await (
              originalExecute as (a: unknown, o: unknown) => Promise<unknown>
            )(args, execOptions);
            const durationMs = Date.now() - callStart;
            const parsed = extractMcpJson(out);

            if (parsed.isError) {
              const entry: ToolTraceEntry = {
                tool: toolName,
                input: safeInput,
                error: {
                  code: String(parsed.data?.error ?? "TOOL_ERROR"),
                  message: String(parsed.data?.message ?? "Tool failed."),
                },
                duration_ms: durationMs,
              };
              toolTrace.push(entry);
              emit({ type: "tool_trace", entry });
            } else {
              const modelPayload =
                toolName === "search_restaurants" && parsed.data
                  ? compactSearchResultsForModel(parsed.data)
                  : parsed.data;
              const entry: ToolTraceEntry = {
                tool: toolName,
                input: safeInput,
                output: redactSecret(modelPayload ?? out, bearerToken),
                duration_ms: durationMs,
              };
              toolTrace.push(entry);
              emit({ type: "tool_trace", entry });

              // Any successful cart edit invalidates any prior pending preview.
              if (toolName === "add_to_cart") {
                cartMutatedInTurn = true;
                await clearPendingConfirmation(options.pool, userId);
                latestPending = null;
                emit({ type: "preview", pending_confirmation: null });
              }

              // Persist preview_order state in Postgres for a FUTURE turn's "yes".
              if (toolName === "preview_order" && parsed.data) {
                cartMutatedInTurn = true;
                const preview = parsed.data as unknown as OrderPreviewOutput;
                const cartHash = computeCartHash(
                  preview.restaurant.id,
                  preview.items.map((item) => ({
                    dish_id: item.dish_id,
                    quantity: item.quantity,
                    unit_price: item.unit_price,
                  })),
                );
                latestPending = await upsertPendingConfirmation(options.pool, {
                  userId,
                  confirmationId: preview.confirmation_id,
                  stage: "AWAITING_PREVIEW_CONFIRM",
                  cartHash,
                  total: preview.total,
                  budgetLimit: preview.budget_limit,
                  overBudget: preview.over_budget,
                  overBudgetBy: preview.over_budget_by,
                  requiresHighValue: preview.requires_high_value_confirmation,
                  preview,
                  expiresAt: new Date(preview.expires_at),
                });
                emit({
                  type: "preview",
                  pending_confirmation: toPublicPending(latestPending),
                });
              }

              if (toolName === "search_restaurants" && modelPayload) {
                return {
                  content: [
                    { type: "text", text: JSON.stringify(modelPayload) },
                  ],
                  structuredContent: modelPayload,
                };
              }
            }

            return out;
          } catch (err) {
            const durationMs = Date.now() - callStart;
            const message =
              err instanceof Error ? err.message : "Tool execution failed.";
            const entry: ToolTraceEntry = {
              tool: toolName,
              input: safeInput,
              error: { code: "TOOL_ERROR", message },
              duration_ms: durationMs,
            };
            toolTrace.push(entry);
            emit({ type: "tool_trace", entry });
            throw err;
          }
        },
      } as ToolSet[string];
    }

    options.onModelToolsPrepared?.(Object.keys(modelTools).sort());

    const timeoutMs = options.chatTimeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
    const deadlineAt = Date.now() + timeoutMs;
    const timeoutController = new AbortController();
    const timeoutHandle = setTimeout(() => {
      timeoutController.abort(new Error("Genie request timed out after 30s."));
    }, timeoutMs);

    const modelMessages = messages.slice(-MAX_MODEL_MESSAGES_CONTEXT).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    let retriedMinute429 = false;
    let usedFallback = false;

    try {
      while (true) {
        const model: LanguageModel = options.modelFactory
          ? options.modelFactory(activeModel)
          : google(activeModel);

        let capturedStreamError: unknown = null;
        try {
          const streamResult = streamText({
            model,
            system: buildGenieSystemPrompt(profile, recentOrders, usual),
            messages: modelMessages,
            tools: modelTools,
            stopWhen: isStepCount(5),
            abortSignal: timeoutController.signal,
            onError: ({ error }) => {
              capturedStreamError = error;
            },
          });

          for await (const delta of streamResult.textStream) {
            if (timeoutController.signal.aborted) {
              throw new Error("Genie request timed out after 30s.");
            }
            rawReply += delta;
            const safeDelta = sanitizeUserFacingText(delta, knownOrderIds);
            if (safeDelta.length > 0) {
              emit({ type: "text", delta: safeDelta });
            }
          }

          if (timeoutController.signal.aborted) {
            throw new Error("Genie request timed out after 30s.");
          }

          if (capturedStreamError !== null) {
            throw capturedStreamError;
          }

          const usage = await streamResult.totalUsage;
          inputTokens = usage.inputTokens ?? 0;
          outputTokens = usage.outputTokens ?? 0;
          totalTokens = usage.totalTokens ?? inputTokens + outputTokens;
          break;
        } catch (attemptErr) {
          const classified = classifyLlmError(attemptErr);
          const remainingMs = deadlineAt - Date.now();
          // SAFETY: Never retry or switch models after any cart/order tool mutation or streamed text.
          const canSafelyRetry =
            !cartMutatedInTurn &&
            rawReply.trim().length === 0 &&
            !timeoutController.signal.aborted;

          if (
            canSafelyRetry &&
            classified.kind === "daily_rate_limit" &&
            !usedFallback &&
            fallbackModel &&
            fallbackModel !== activeModel &&
            remainingMs > 1500
          ) {
            usedFallback = true;
            activeModel = fallbackModel;
            continue;
          }

          if (canSafelyRetry && classified.kind === "minute_rate_limit") {
            if (!retriedMinute429) {
              const waitMs = Math.min(
                Math.max(100, classified.retryAfterMs ?? 2000),
                12_000,
              );
              if (waitMs + 1500 < remainingMs) {
                retriedMinute429 = true;
                await sleepAbortable(waitMs, timeoutController.signal);
                continue;
              }
            }
            if (
              !usedFallback &&
              fallbackModel &&
              fallbackModel !== activeModel &&
              remainingMs > 1500
            ) {
              usedFallback = true;
              activeModel = fallbackModel;
              continue;
            }
          }

          throw attemptErr;
        }
      }
    } finally {
      clearTimeout(timeoutHandle);
    }

    const reply = sanitizeUserFacingText(rawReply, knownOrderIds);

    const metrics: ChatTurnMetrics = {
      model: activeModel,
      latency_ms: Date.now() - startedAt,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      tool_calls_count: toolTrace.length,
    };
    emit({ type: "metrics", metrics });

    const result: ChatTurnResult = {
      reply,
      tool_trace: toolTrace,
      pending_confirmation: toPublicPending(latestPending),
      order: null,
      metrics,
    };
    emit({ type: "done", result });
    return result;
  } catch (err) {
    const classified = classifyLlmError(err);
    const cleaned = sanitizeUserFacingText(rawReply, knownOrderIds);
    const safeReply = cleaned.trim().length > 0 ? cleaned : classified.message;
    const publicError = { code: classified.code, message: classified.message };
    emit({ type: "error", ...publicError });
    if (cleaned.trim().length === 0) {
      emit({ type: "text", delta: classified.message });
    }
    const metrics: ChatTurnMetrics = {
      model: activeModel,
      latency_ms: Date.now() - startedAt,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      tool_calls_count: toolTrace.length,
    };
    emit({ type: "metrics", metrics });
    const result: ChatTurnResult = {
      reply: safeReply,
      tool_trace: toolTrace,
      pending_confirmation: toPublicPending(latestPending),
      order: null,
      metrics,
      error: publicError,
    };
    emit({ type: "done", result });
    return result;
  } finally {
    if (mcpClient) {
      await mcpClient.close().catch(() => {});
    }
  }
}
