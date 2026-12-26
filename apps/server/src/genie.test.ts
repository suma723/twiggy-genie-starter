import type { AddressInfo } from "node:net";
import { serve, type ServerType } from "@hono/node-server";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import type { ChatTurnResult } from "@twiggy/shared";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import {
  classifyLlmError,
  compactSearchResultsForModel,
  MAX_DISHES_PER_RESTAURANT_FOR_MODEL,
  MAX_SEARCH_RESTAURANTS_FOR_MODEL,
} from "./genie/agent.js";
import { classifyConfirmationIntent } from "./genie/confirmation-gate.js";
import {
  detectChatLanguage,
  formatOrderPlacedMessage,
  formatSecondConfirmationMessage,
  replaceOrderUuidsWithShort,
  shortOrderNumber,
  stripMarkdown,
} from "./genie/format.js";

function istDate(hh: number, mm: number): Date {
  const utcMs =
    Date.UTC(2026, 11, 24, 0, 0, 0) + (hh * 60 + mm - 330) * 60_000;
  return new Date(utcMs);
}

const ZERO_USAGE = {
  inputTokens: { total: 42, noCache: 42, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 18, text: 18, reasoning: 0 },
};

function makeTextStreamModel(text: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: text },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: ZERO_USAGE,
          },
        ],
      }),
    }),
  });
}

function makePreviewTurnModel(dishId: string, quantity: number, budget?: number) {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      step += 1;
      if (step === 1) {
        return {
          stream: simulateReadableStream({
            chunks: [
              {
                type: "tool-call",
                toolCallId: "tc-add",
                toolName: "add_to_cart",
                input: JSON.stringify({ dish_id: dishId, quantity }),
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: "tool-calls" },
                usage: ZERO_USAGE,
              },
            ],
          }),
        };
      }
      if (step === 2) {
        return {
          stream: simulateReadableStream({
            chunks: [
              {
                type: "tool-call",
                toolCallId: "tc-prev",
                toolName: "preview_order",
                input: JSON.stringify(budget !== undefined ? { budget } : {}),
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: "tool-calls" },
                usage: ZERO_USAGE,
              },
            ],
          }),
        };
      }
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "t2" },
            {
              type: "text-delta",
              id: "t2",
              delta: 'Preview ready! Reply "yes" to place this order.',
            },
            { type: "text-end", id: "t2" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: "stop" },
              usage: ZERO_USAGE,
            },
          ],
        }),
      };
    },
  });
}

async function startTestServer(
  app: ReturnType<typeof createApp>,
): Promise<{ server: ServerType; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = serve(
      { fetch: app.fetch, port: 0, hostname: "127.0.0.1" },
      (info: AddressInfo) => {
        resolve({ server, baseUrl: `http://127.0.0.1:${info.port}` });
      },
    );
  });
}

async function closeServer(server: ServerType): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("Module 6: Confirmation gate (English, Hinglish, Tenglish)", () => {
  it("accepts pure confirmations and rejects edits, conditions, and questions", () => {
    // Pure confirmations
    for (const phrase of [
      "yes",
      "YES!",
      "yes, please",
      "place it",
      "go ahead",
      "haan",
      "haan ji",
      "order kar do",
      "theek hai",
      "avunu",
      "sare",
      "cheyandi",
      "order chesey",
      "sare place cheyandi",
    ]) {
      expect(classifyConfirmationIntent(phrase)).toBe("confirm");
    }

    // Declines
    for (const phrase of ["no", "cancel", "nahi", "mat karo", "voddu", "oddu"]) {
      expect(classifyConfirmationIntent(phrase)).toBe("decline");
    }

    // Edits / conditions / questions MUST NOT confirm
    for (const phrase of [
      "yes, but remove raita",
      "yes?",
      "haan par spicy kam karo",
      "haan lekin raita hata do",
      "sare, kani raita teseyi",
      "avunu kani okati chalu",
      "make it two",
      "swap paneer for something mild",
      "ok add coke too",
      "maybe later",
    ]) {
      expect(classifyConfirmationIntent(phrase)).toBe("other");
    }
  });

  it("strips raw markdown, formats short #XXXXXXXX order numbers, and matches English/Hinglish/Tenglish", () => {
    expect(stripMarkdown("**Masala Dosa** for `₹150` and _mild_ *spice*")).toBe(
      "Masala Dosa for ₹150 and mild spice",
    );
    expect(stripMarkdown("### Order Summary\n* 1x Idli\n**Total:** ₹100")).toBe(
      "Order Summary\n- 1x Idli\nTotal: ₹100",
    );

    const fullId = "a2118333-4567-89ab-cdef-0123456789ab";
    expect(shortOrderNumber(fullId)).toBe("#A2118333");
    expect(replaceOrderUuidsWithShort(`Order ${fullId} placed`, [fullId])).toBe(
      "Order #A2118333 placed",
    );
    // Any UUID (even uppercase or not in knownOrderIds) is shortened
    expect(
      replaceOrderUuidsWithShort(
        "Order 86A4B9D4-1111-2222-3333-444455556666 cancelled",
        [],
      ),
    ).toBe("Order #86A4B9D4 cancelled");
    expect(
      stripMarkdown("Order **86a4b9d4** *placed* with `extra` **"),
    ).toBe("Order 86a4b9d4 placed with extra ");

    expect(
      detectChatLanguage([{ role: "user", content: "order something spicy" }]),
    ).toBe("english");
    expect(
      detectChatLanguage([
        { role: "user", content: "mujhe ek spicy dish chahiye" },
      ]),
    ).toBe("hinglish");
    expect(
      detectChatLanguage([
        { role: "user", content: "naku spicy biryani kavali" },
      ]),
    ).toBe("tenglish");

    const sampleOrder = {
      order_id: fullId,
      restaurant_name: "Chaat Hub 1",
      total: 343,
      status: "PLACED",
      eta_minutes: 25,
    };
    expect(formatOrderPlacedMessage(sampleOrder, "english")).toContain(
      "Order placed! Order #A2118333",
    );
    expect(formatOrderPlacedMessage(sampleOrder, "hinglish")).toContain(
      "Order place ho gaya! Order #A2118333",
    );
    expect(formatOrderPlacedMessage(sampleOrder, "tenglish")).toContain(
      "Order place ayindi! Order #A2118333",
    );

    const hvPending = {
      total: 2400,
      budget_limit: 2000,
      over_budget: true,
      over_budget_by: 400,
      requires_high_value: true,
    };
    expect(formatSecondConfirmationMessage(hvPending, "english")).toContain(
      "One more confirmation",
    );
    expect(formatSecondConfirmationMessage(hvPending, "hinglish")).toContain(
      "Ek aur confirmation",
    );
    expect(formatSecondConfirmationMessage(hvPending, "tenglish")).toContain(
      "Inko sari confirmation",
    );
  });
});

describe("Module 6: Genie agent (/api/chat) over real /mcp and Postgres", () => {
  const createdUserIds: string[] = [];
  let server: ServerType;
  let baseUrl: string;
  let mcpUrl: string;
  let currentClock = istDate(12, 0);
  let currentChatTimeoutMs = 30_000;
  let lastModelTools: string[] = [];
  let nextModel: MockLanguageModelV4 = makeTextStreamModel("Hello!");

  let currentFallbackModel: string | null = null;
  let modelFactoryOverride:
    | ((modelName: string) => ReturnType<typeof makeTextStreamModel>)
    | null = null;

  beforeAll(async () => {
    const pool = getTestPool();
    await runMigrations(pool);
    const countRes = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM restaurants",
    );
    if ((countRes.rows[0]?.count ?? 0) !== 120) {
      await seedDatabase(pool);
    }

    const app = createApp({
      pool,
      commerce: { now: () => currentClock, enforceOpenHours: true },
      genie: {
        mcpUrl: "http://127.0.0.1:0/mcp", // replaced after ephemeral port bind below
      },
    });
    // Start MCP server first so we know its bound port, then configure app pointing to it
    const temp = await startTestServer(app);
    await closeServer(temp.server);

    let boundMcpUrl = "";
    const liveApp = createApp({
      pool,
      commerce: { now: () => currentClock, enforceOpenHours: true },
      genie: {
        modelName: "gemini-3.5-flash-lite",
        get fallbackModelName() {
          return currentFallbackModel;
        },
        modelFactory: (name: string) =>
          modelFactoryOverride ? modelFactoryOverride(name) : nextModel,
        onModelToolsPrepared: (names) => {
          lastModelTools = names;
        },
        get chatTimeoutMs() {
          return currentChatTimeoutMs;
        },
        get mcpUrl() {
          return boundMcpUrl;
        },
      } as NonNullable<Parameters<typeof createApp>[0]>["genie"],
    });
    const started = await startTestServer(liveApp);
    server = started.server;
    baseUrl = started.baseUrl;
    mcpUrl = `${baseUrl}/mcp`;
    boundMcpUrl = mcpUrl;
  }, 60_000);

  afterAll(async () => {
    if (server) {
      await closeServer(server);
    }
    if (createdUserIds.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE id = ANY($1::uuid[])",
        [createdUserIds],
      );
    }
    await closeTestPool();
  });

  async function createEvalUser(budget?: number): Promise<{
    userId: string;
    token: string;
  }> {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
        ...(budget !== undefined ? { budget } : {}),
      }),
    });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const pRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { profile } = (await pRes.json()) as { profile: { user_id: string } };
    createdUserIds.push(profile.user_id);
    return { userId: profile.user_id, token };
  }

  async function chatJson(
    token: string,
    messages: Array<{ role: "user" | "assistant"; content: string }>,
  ): Promise<ChatTurnResult> {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ messages, stream: false }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ChatTurnResult;
  }

  it("never exposes place_order to the model, persists preview in Postgres, ignores edits, and places on pure Hinglish yes", async () => {
    currentClock = istDate(12, 0);
    const userA = await createEvalUser(1000);
    const userB = await createEvalUser(1000);

    // Find a safe Bengaluru dish under ₹400
    const dishRes = await getTestPool().query<{ id: string; price: number }>(
      `SELECT d.id, d.price FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.price <= 400
       LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;

    // Turn 1: model adds dish & previews order (never gets place_order)
    lastModelTools = [];
    nextModel = makePreviewTurnModel(dish.id, 1);
    const turn1 = await chatJson(userA.token, [
      { role: "user", content: "order this dish" },
    ]);

    expect(lastModelTools).not.toContain("place_order");
    expect(lastModelTools).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
    expect(turn1.pending_confirmation).not.toBeNull();
    expect(turn1.order).toBeNull();
    expect(turn1.metrics.model).toBe("gemini-3.5-flash-lite");
    expect(turn1.metrics.total_tokens).toBeGreaterThan(0);
    expect(turn1.metrics.latency_ms).toBeGreaterThanOrEqual(0);
    expect(turn1.metrics.tool_calls_count).toBe(2);
    // Token never appears in trace or reply
    expect(JSON.stringify(turn1)).not.toContain(userA.token);

    // Pending confirmation persists in Postgres (not memory)
    const dbPending = await getTestPool().query<{ confirmation_id: string }>(
      "SELECT confirmation_id FROM chat_pending_confirmations WHERE user_id = $1",
      [userA.userId],
    );
    expect(dbPending.rows).toHaveLength(1);

    // Two-user isolation: User B saying "yes" cannot place User A's pending order
    nextModel = makeTextStreamModel("You have no active preview.");
    const hijack = await chatJson(userB.token, [
      { role: "user", content: "yes" },
    ]);
    expect(hijack.order).toBeNull();

    // Edit in Tenglish MUST NOT place the order
    nextModel = makeTextStreamModel("Got it, tell me what to adjust.");
    const editTurn = await chatJson(userA.token, [
      { role: "user", content: "order this dish" },
      { role: "assistant", content: turn1.reply },
      { role: "user", content: "sare, kani raita teseyi" },
    ]);
    expect(editTurn.order).toBeNull();

    // Verify still 0 orders in DB before pure "yes"
    const countBefore = await getTestPool().query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
      [userA.userId],
    );
    expect(countBefore.rows[0]!.count).toBe(0);

    // Pure Hinglish "haan" places exactly 1 order via MCP place_order
    const turnConfirm = await chatJson(userA.token, [
      { role: "user", content: "mujhe ek dish chahiye" },
      { role: "assistant", content: turn1.reply },
      { role: "user", content: "haan" },
    ]);
    expect(turnConfirm.order).not.toBeNull();
    expect(turnConfirm.order!.status).toBe("PLACED");
    expect(turnConfirm.pending_confirmation).toBeNull();
    const expectedShort = shortOrderNumber(turnConfirm.order!.order_id);
    expect(turnConfirm.reply).toContain("Order place ho gaya!");
    expect(turnConfirm.reply).toContain(expectedShort);
    expect(turnConfirm.reply).not.toContain(turnConfirm.order!.order_id);
    expect(JSON.stringify(turnConfirm)).not.toContain(userA.token);

    const dbPendingAfter = await getTestPool().query(
      "SELECT 1 FROM chat_pending_confirmations WHERE user_id = $1",
      [userA.userId],
    );
    expect(dbPendingAfter.rows).toHaveLength(0);
  }, 45_000);

  it("strips ** markdown, injects recent order IDs for 'track my order'/'cancel my order', and matches Tenglish on confirm button", async () => {
    currentClock = istDate(12, 0);
    const user = await createEvalUser(1000);

    const dishRes = await getTestPool().query<{ id: string; price: number }>(
      `SELECT d.id, d.price FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.price <= 400
       LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;

    // Preview turn with raw ** markdown in model reply -> must be stripped
    nextModel = makePreviewTurnModel(dish.id, 1);
    const prev = await chatJson(user.token, [
      { role: "user", content: "naku spicy dish kavali" },
    ]);
    expect(prev.pending_confirmation).not.toBeNull();

    nextModel = makeTextStreamModel("**Spicy Dosa** is ₹200.");
    const mdTurn = await chatJson(user.token, [
      { role: "user", content: "what about spice?" },
    ]);
    expect(mdTurn.reply).toBe("Spicy Dosa is ₹200.");
    expect(mdTurn.reply).not.toContain("**");

    // Confirm via button endpoint passing Tenglish chat history
    const btnRes = await fetch(`${baseUrl}/api/chat/confirm`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({
        confirmation_id: prev.pending_confirmation!.confirmation_id,
        messages: [{ role: "user", content: "naku spicy dish kavali" }],
      }),
    });
    expect(btnRes.status).toBe(200);
    const btnData = (await btnRes.json()) as ChatTurnResult;
    expect(btnData.order).not.toBeNull();
    const orderUuid = btnData.order!.order_id;
    const shortId = shortOrderNumber(orderUuid);
    expect(btnData.reply).toContain("Order place ayindi!");
    expect(btnData.reply).toContain(shortId);
    expect(btnData.reply).not.toContain(orderUuid);

    // "track my order" without typing any ID: system prompt provides internal UUID
    // and displayed reply shows ONLY the short #XXXXXXXX order number (no raw UUID or **)
    let capturedSystem = "";
    nextModel = new MockLanguageModelV4({
      doStream: async (options) => {
        const sysMsg = options.prompt.find((m) => m.role === "system");
        capturedSystem = sysMsg ? String(sysMsg.content) : "";
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "tr1" },
              { type: "text-delta", id: "tr1", delta: "Your *" },
              {
                type: "text-delta",
                id: "tr1",
                delta: `*order ${orderUuid.toUpperCase()}** is PLACED.`,
              },
              { type: "text-end", id: "tr1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: "stop" },
                usage: ZERO_USAGE,
              },
            ],
          }),
        };
      },
    });
    const trackTurn = await chatJson(user.token, [
      { role: "user", content: "track my order" },
    ]);
    expect(capturedSystem).toContain(`internal order_id=${orderUuid}`);
    expect(capturedSystem).toContain(shortId);
    expect(trackTurn.reply).toBe(`Your order ${shortId} is PLACED.`);
    expect(trackTurn.reply).not.toContain(orderUuid);
    expect(trackTurn.reply).not.toContain(orderUuid.toUpperCase());
    expect(trackTurn.reply).not.toContain("*");

    // "cancel my order" without typing any ID calls real MCP cancel_order using internal UUID
    let cancelStep = 0;
    nextModel = new MockLanguageModelV4({
      doStream: async () => {
        cancelStep += 1;
        if (cancelStep === 1) {
          return {
            stream: simulateReadableStream({
              chunks: [
                {
                  type: "tool-call",
                  toolCallId: "tc-cancel",
                  toolName: "cancel_order",
                  input: JSON.stringify({ order_id: orderUuid }),
                },
                {
                  type: "finish",
                  finishReason: { unified: "tool-calls", raw: "tool-calls" },
                  usage: ZERO_USAGE,
                },
              ],
            }),
          };
        }
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "c1" },
              {
                type: "text-delta",
                id: "c1",
                delta: `**Cancelled** order ${orderUuid}.`,
              },
              { type: "text-end", id: "c1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: "stop" },
                usage: ZERO_USAGE,
              },
            ],
          }),
        };
      },
    });
    const cancelTurn = await chatJson(user.token, [
      { role: "user", content: "cancel my order" },
    ]);
    expect(cancelTurn.reply).toBe(`Cancelled order ${shortId}.`);
    expect(cancelTurn.reply).not.toContain(orderUuid);
    expect(cancelTurn.reply).not.toContain("**");
    expect(cancelTurn.tool_trace[0]?.tool).toBe("cancel_order");
    expect(cancelTurn.tool_trace[0]?.error).toBeUndefined();

    // Verify DB order really was cancelled
    const dbOrder = await getTestPool().query<{ cancelled_at: Date | null }>(
      "SELECT cancelled_at FROM orders WHERE id = $1",
      [orderUuid],
    );
    expect(dbOrder.rows[0]!.cancelled_at).not.toBeNull();
  }, 45_000);

  it("requires two explicit confirmations above ₹2,000 and clears preview if cart changes or expires", async () => {
    currentClock = istDate(12, 0);
    const user = await createEvalUser();

    const dishRes = await getTestPool().query<{ id: string; price: number }>(
      `SELECT d.id, d.price FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
       ORDER BY d.price DESC
       LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;
    const hvQty = Math.ceil(2100 / Number(dish.price));

    // Preview high-value order (> ₹2,000)
    nextModel = makePreviewTurnModel(dish.id, hvQty);
    const prev = await chatJson(user.token, [
      { role: "user", content: "order big feast" },
    ]);
    expect(prev.pending_confirmation?.requires_high_value).toBe(true);
    expect(prev.pending_confirmation?.stage).toBe("AWAITING_PREVIEW_CONFIRM");

    // 1st "avunu" (Tenglish) -> asks SECOND confirmation, places 0 orders
    const firstYes = await chatJson(user.token, [
      { role: "user", content: "avunu" },
    ]);
    expect(firstYes.order).toBeNull();
    expect(firstYes.pending_confirmation?.stage).toBe("AWAITING_EXTRA_CONFIRM");
    expect(firstYes.reply.toLowerCase()).toContain("inko sari confirmation");

    const ordersMid = await getTestPool().query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
      [user.userId],
    );
    expect(ordersMid.rows[0]!.count).toBe(0);

    // 2nd "yes" -> places the high-value order!
    const secondYes = await chatJson(user.token, [
      { role: "user", content: "yes" },
    ]);
    expect(secondYes.order).not.toBeNull();
    expect(secondYes.order!.total).toBeGreaterThan(2000);

    // Preview -> mutate cart externally via REST -> "yes" must refuse & clear preview
    nextModel = makePreviewTurnModel(dish.id, 1);
    const prev2 = await chatJson(user.token, [
      { role: "user", content: "order one more" },
    ]);
    expect(prev2.pending_confirmation).not.toBeNull();

    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({ dish_id: dish.id, quantity: 2 }),
    });

    const staleYes = await chatJson(user.token, [
      { role: "user", content: "yes" },
    ]);
    expect(staleYes.order).toBeNull();
    expect(staleYes.pending_confirmation).toBeNull();
    expect(staleYes.reply.toLowerCase()).toContain("changed");

    // Preview -> advance clock past 5 minutes -> "yes" must NOT place order
    nextModel = makePreviewTurnModel(dish.id, 1);
    const prev3 = await chatJson(user.token, [
      { role: "user", content: "preview again" },
    ]);
    expect(prev3.pending_confirmation).not.toBeNull();

    currentClock = new Date(currentClock.getTime() + 6 * 60_000);
    nextModel = makeTextStreamModel("Preview expired, please ask again.");
    const expiredYes = await chatJson(user.token, [
      { role: "user", content: "yes" },
    ]);
    expect(expiredYes.order).toBeNull();
  }, 45_000);

  it("handles Gemini rate limits cleanly without placing or duplicating an order", async () => {
    currentClock = istDate(12, 0);
    const user = await createEvalUser();

    nextModel = new MockLanguageModelV4({
      doStream: async () => {
        const err = new Error(
          "This model is currently experiencing high demand (429).",
        ) as Error & { statusCode?: number };
        err.statusCode = 429;
        throw err;
      },
    });

    const res = await chatJson(user.token, [
      { role: "user", content: "order spicy biryani" },
    ]);
    expect(res.order).toBeNull();
    expect(res.error?.code).toBe("LLM_RATE_LIMITED");
    expect(res.reply).toContain("No order was placed");
    expect(res.metrics.model).toBe("gemini-3.5-flash-lite");

    const orders = await getTestPool().query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
      [user.userId],
    );
    expect(orders.rows[0]!.count).toBe(0);
  }, 30_000);

  it("times out cleanly with LLM_TIMEOUT without placing or duplicating an order", async () => {
    currentClock = istDate(12, 0);
    currentChatTimeoutMs = 400;
    const user = await createEvalUser();

    nextModel = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          const onAbort = () => {
            const err = new Error("Request aborted due to timeout");
            err.name = "AbortError";
            reject(err);
          };
          if (abortSignal?.aborted) {
            onAbort();
            return;
          }
          abortSignal?.addEventListener("abort", onAbort, { once: true });
        }),
    });

    try {
      const res = await chatJson(user.token, [
        { role: "user", content: "order something slow" },
      ]);
      expect(res.order).toBeNull();
      expect(res.error?.code).toBe("LLM_TIMEOUT");
      expect(res.reply).toContain("No order was placed");
      expect(res.metrics.model).toBe("gemini-3.5-flash-lite");

      const orders = await getTestPool().query<{ count: number }>(
        "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
        [user.userId],
      );
      expect(orders.rows[0]!.count).toBe(0);
    } finally {
      currentChatTimeoutMs = 30_000;
    }
  }, 30_000);

  it("retries once on per-minute 429 and falls back to gemini-3.1-flash-lite on daily 429 without duplicating actions", async () => {
    currentClock = istDate(12, 0);
    const user = await createEvalUser();

    // 1. Per-minute 429 retries once on primary model and succeeds.
    const callsMinute: string[] = [];
    currentFallbackModel = "gemini-3.1-flash-lite";
    modelFactoryOverride = (name) => {
      callsMinute.push(name);
      if (callsMinute.length === 1) {
        return new MockLanguageModelV4({
          doStream: async () => {
            throw Object.assign(new Error("429 Too Many Requests. Retry in 0.1s"), {
              statusCode: 429,
            });
          },
        });
      }
      return makeTextStreamModel("Recovered after brief retry.");
    };

    try {
      const minuteRes = await chatJson(user.token, [
        { role: "user", content: "hello" },
      ]);
      expect(minuteRes.error).toBeUndefined();
      expect(minuteRes.reply).toContain("Recovered");
      expect(minuteRes.metrics.model).toBe("gemini-3.5-flash-lite");
      expect(callsMinute).toEqual([
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
      ]);

      // 2. Daily 429 switches immediately to GEMINI_FALLBACK_MODEL.
      const callsDaily: string[] = [];
      modelFactoryOverride = (name) => {
        callsDaily.push(name);
        if (name === "gemini-3.5-flash-lite") {
          return new MockLanguageModelV4({
            doStream: async () => {
              throw Object.assign(
                new Error("Quota exceeded: requests per day (RPD)"),
                { statusCode: 429 },
              );
            },
          });
        }
        return makeTextStreamModel("Answered by fallback model.");
      };
      const dailyRes = await chatJson(user.token, [
        { role: "user", content: "hello again" },
      ]);
      expect(dailyRes.error).toBeUndefined();
      expect(dailyRes.reply).toContain("fallback model");
      expect(dailyRes.metrics.model).toBe("gemini-3.1-flash-lite");
      expect(callsDaily).toEqual([
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
      ]);

      // 3. If both primary and fallback hit daily 429, return a clear error and 0 orders.
      modelFactoryOverride = () =>
        new MockLanguageModelV4({
          doStream: async () => {
            throw Object.assign(new Error("Quota exceeded per day"), {
              statusCode: 429,
            });
          },
        });
      const bothFailRes = await chatJson(user.token, [
        { role: "user", content: "order something" },
      ]);
      expect(bothFailRes.error?.code).toBe("LLM_RATE_LIMITED");
      expect(bothFailRes.reply).toContain("No order was placed");
      expect(bothFailRes.order).toBeNull();

      // 4. If add_to_cart already succeeded before a 429, NEVER retry or call fallback.
      const callsAfterCart: string[] = [];
      const dishRes = await getTestPool().query<{ id: string }>(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
           AND d.veg_type = 'veg' AND cardinality(d.allergens) = 0
         ORDER BY d.id ASC LIMIT 1`,
      );
      const safeDishId = dishRes.rows[0]!.id;
      let step = 0;
      modelFactoryOverride = (name) => {
        callsAfterCart.push(name);
        return new MockLanguageModelV4({
          doStream: async () => {
            step++;
            if (step === 1) {
              return {
                stream: simulateReadableStream({
                  chunks: [
                    {
                      type: "tool-call",
                      toolCallId: "tc-cart-once",
                      toolName: "add_to_cart",
                      input: JSON.stringify({ dish_id: safeDishId, quantity: 1 }),
                    },
                    {
                      type: "finish",
                      finishReason: { unified: "tool-calls", raw: undefined },
                      usage: ZERO_USAGE,
                    },
                  ],
                }),
              };
            }
            throw Object.assign(new Error("429 per day limit"), {
              statusCode: 429,
            });
          },
        });
      };

      const noRepeatRes = await chatJson(user.token, [
        { role: "user", content: "add one dish" },
      ]);
      expect(noRepeatRes.error?.code).toBe("LLM_RATE_LIMITED");
      expect(noRepeatRes.tool_trace.filter((t) => t.tool === "add_to_cart")).toHaveLength(1);
      expect(callsAfterCart).toEqual(["gemini-3.5-flash-lite"]);

      const orders = await getTestPool().query<{ count: number }>(
        "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
        [user.userId],
      );
      expect(orders.rows[0]!.count).toBe(0);
    } finally {
      modelFactoryOverride = null;
      currentFallbackModel = null;
    }
  }, 30_000);
});

describe("Genie search payload cap", () => {
  it("caps search_restaurants output sent to the model while preserving totals", () => {
    const raw = {
      results: Array.from({ length: 12 }, (_, rIdx) => ({
        restaurant: {
          id: `R${String(rIdx + 1).padStart(3, "0")}`,
          name: `Place ${rIdx + 1}`,
          city: "Delhi",
          cuisine: "North Indian",
          lat: 28.6,
          lng: 77.2,
          rating: 4.5,
          open_hours: "10:00-23:00",
          is_open: true,
          price_band: 2,
        },
        eta_minutes: 25,
        matching_dishes: Array.from({ length: 10 }, (_, dIdx) => ({
          id: `D${rIdx}-${dIdx}`,
          name: `Dish ${dIdx}`,
          price: 200,
        })),
      })),
    };

    const compact = compactSearchResultsForModel(raw) as {
      results: Array<{
        restaurant: Record<string, unknown>;
        matching_dishes: unknown[];
        total_matching_dishes?: number;
      }>;
      total_restaurants_found: number;
      truncated?: boolean;
    };

    expect(compact.total_restaurants_found).toBe(12);
    expect(compact.truncated).toBe(true);
    expect(compact.results).toHaveLength(MAX_SEARCH_RESTAURANTS_FOR_MODEL);
    for (const r of compact.results) {
      expect(r.matching_dishes).toHaveLength(MAX_DISHES_PER_RESTAURANT_FOR_MODEL);
      expect(r.total_matching_dishes).toBe(10);
      expect(r.restaurant.lat).toBeUndefined();
      expect(r.restaurant.lng).toBeUndefined();
      expect(r.restaurant.description).toBeUndefined();
    }
  });
});

describe("Genie 429 retry and daily fallback", () => {
  it("classifies per-minute vs daily 429 errors and parses retry-after hints", () => {
    const minute = classifyLlmError(
      Object.assign(new Error("Rate limit exceeded. Retry in 2.5s"), {
        statusCode: 429,
      }),
    );
    expect(minute.code).toBe("LLM_RATE_LIMITED");
    expect(minute.kind).toBe("minute_rate_limit");
    expect(minute.retryAfterMs).toBe(2500);

    const daily = classifyLlmError(
      Object.assign(
        new Error("Quota exceeded for metric: generate_requests_per_model_per_day"),
        { statusCode: 429 },
      ),
    );
    expect(daily.code).toBe("LLM_RATE_LIMITED");
    expect(daily.kind).toBe("daily_rate_limit");
  });
});
