import { computeCartHash, CommerceError, type CommerceService } from "@twiggy/core";
import { upsertPendingConfirmation } from "@twiggy/db";
import {
  AddToCartRequestSchema,
  MenuQuerySchema,
  PlaceOrderRequestSchema,
  PreviewOrderRequestSchema,
  SearchQuerySchema,
} from "@twiggy/shared";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import type pg from "pg";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { shortOrderNumber } from "../genie/format.js";
import { formatZodError, parseJsonBody } from "../http.js";
import type { AppEnv } from "../types.js";

const DEFAULT_ORDER_STREAM_POLL_MS = 5_000;
const DEFAULT_ORDER_STREAM_MAX_DURATION_MS = 5 * 60_000;

export interface CommerceRouteOptions {
  orderStream?: {
    pollIntervalMs?: number;
    maxDurationMs?: number;
  };
}

const UuidSchema = z.string().uuid();

function handleCommerceError(c: Context, err: unknown): Response {
  if (err instanceof CommerceError) {
    return c.json(
      {
        error: err.code,
        message: err.message,
        ...(err.details ?? {}),
      },
      err.status,
    );
  }
  throw err;
}

function parseOptionalNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  return Number(raw);
}

function parseOptionalBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return undefined;
}

function parseExcludeAllergensQuery(
  values: string[] | undefined,
): string[] | undefined {
  if (!values || values.length === 0) return undefined;
  const items: string[] = [];
  for (const val of values) {
    for (const part of val.split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        items.push(trimmed);
      }
    }
  }
  return items.length > 0 ? items : undefined;
}

export function createCommerceRoutes(
  getDb: () => pg.Pool,
  getCommerce: () => CommerceService,
  options: CommerceRouteOptions = {},
): {
  restaurants: Hono<AppEnv>;
  cart: Hono<AppEnv>;
  orders: Hono<AppEnv>;
} {
  const auth = requireAuth(getDb);

  // --- /api/restaurants ---
  const restaurants = new Hono<AppEnv>();
  restaurants.use("*", auth);

  restaurants.get("/", async (c) => {
    const rawVeg = c.req.query("veg");
    const parsedVeg = parseOptionalBool(rawVeg);
    if (
      rawVeg !== undefined &&
      rawVeg.trim() !== "" &&
      parsedVeg === undefined
    ) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: 'Query param "veg" must be true or false.',
        },
        400,
      );
    }

    // Intentionally never read a `city` query parameter:
    // search is always scoped strictly to the user's profile city.
    const parsed = SearchQuerySchema.safeParse({
      query: c.req.query("query") ?? c.req.query("q"),
      cuisine: c.req.query("cuisine"),
      veg: parsedVeg,
      max_price: parseOptionalNumber(c.req.query("max_price")),
      min_rating: parseOptionalNumber(c.req.query("min_rating")),
      max_eta: parseOptionalNumber(c.req.query("max_eta")),
      spice_level: parseOptionalNumber(c.req.query("spice_level")),
      min_spice: parseOptionalNumber(c.req.query("min_spice")),
      max_spice: parseOptionalNumber(c.req.query("max_spice")),
      exclude_allergens: parseExcludeAllergensQuery(
        c.req.queries("exclude_allergens"),
      ),
    });
    if (!parsed.success) return formatZodError(c, parsed.error);

    try {
      const results = await getCommerce().searchRestaurants(
        c.get("userId"),
        parsed.data,
      );
      return c.json({ results });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  restaurants.get("/:id/menu", async (c) => {
    const parsed = MenuQuerySchema.safeParse({
      exclude_allergens: parseExcludeAllergensQuery(
        c.req.queries("exclude_allergens"),
      ),
    });
    if (!parsed.success) return formatZodError(c, parsed.error);

    try {
      const menu = await getCommerce().getMenu(
        c.get("userId"),
        c.req.param("id"),
        parsed.data,
      );
      return c.json(menu);
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  // --- /api/cart ---
  const cart = new Hono<AppEnv>();
  cart.use("*", auth);

  cart.get("/", async (c) => {
    try {
      const data = await getCommerce().getCart(c.get("userId"));
      return c.json({ cart: data });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  // Sets the dish quantity (whole number 0..50; 0 removes). Does NOT increment.
  // Removing items or emptying the cart preserves cart excluded_allergens.
  cart.post("/items", async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = AddToCartRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    try {
      const data = await getCommerce().addToCart(c.get("userId"), parsed.data);
      return c.json({ cart: data });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  cart.delete("/items/:dishId", async (c) => {
    try {
      const data = await getCommerce().addToCart(c.get("userId"), {
        dish_id: c.req.param("dishId"),
        quantity: 0,
      });
      return c.json({ cart: data });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  // --- /api/orders ---
  const orders = new Hono<AppEnv>();
  orders.use("*", auth);

  orders.post("/preview", async (c) => {
    let rawBody: unknown = {};
    const contentLength = c.req.header("content-length");
    if (contentLength !== "0") {
      const text = await c.req.text();
      if (text.trim().length > 0) {
        try {
          rawBody = JSON.parse(text);
        } catch {
          return c.json(
            {
              error: "INVALID_JSON",
              message: "Request body must be valid JSON.",
            },
            400,
          );
        }
      }
    }

    const parsed = PreviewOrderRequestSchema.safeParse(rawBody);
    if (!parsed.success) return formatZodError(c, parsed.error);

    try {
      const preview = await getCommerce().previewOrder(
        c.get("userId"),
        parsed.data,
      );
      return c.json(preview);
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  // Only order-creation endpoint; requires a valid confirmation_id and calls core.placeOrder.
  orders.post("/", async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = PlaceOrderRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    try {
      const order = await getCommerce().placeOrder(
        c.get("userId"),
        parsed.data,
      );
      return c.json({ order }, 201);
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  orders.get("/", async (c) => {
    try {
      const list = await getCommerce().listOrders(c.get("userId"));
      return c.json({ orders: list });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  // Live order status stream (SSE). Registered BEFORE /:id so it is never parsed as a UUID.
  // Scoped strictly to the authenticated userId from the Bearer token.
  orders.get("/stream", async (c) => {
    const userId = c.get("userId");
    const pollMs = Math.max(
      50,
      options.orderStream?.pollIntervalMs ?? DEFAULT_ORDER_STREAM_POLL_MS,
    );
    const maxDurationMs = Math.max(
      pollMs,
      options.orderStream?.maxDurationMs ?? DEFAULT_ORDER_STREAM_MAX_DURATION_MS,
    );

    const serializeOrder = (o: {
      order_id: string;
      restaurant_id: string;
      restaurant_name: string;
      status: string;
      total: number;
      placed_at: string;
      cancelled_at: string | null;
      eta_minutes: number;
    }) => ({
      order_id: o.order_id,
      short_order_number: shortOrderNumber(o.order_id),
      restaurant_id: o.restaurant_id,
      restaurant_name: o.restaurant_name,
      status: o.status,
      total: o.total,
      placed_at: o.placed_at,
      cancelled_at: o.cancelled_at,
      eta_minutes: o.eta_minutes,
    });

    return streamSSE(c, async (stream) => {
      let closed = false;
      stream.onAbort(() => {
        closed = true;
      });
      c.req.raw.signal.addEventListener("abort", () => {
        closed = true;
      });

      const lastStatusByOrder = new Map<string, string>();
      const startedAt = Date.now();

      try {
        const initial = await getCommerce().listOrders(userId);
        for (const o of initial) {
          lastStatusByOrder.set(o.order_id, o.status);
        }
        await stream.writeSSE({
          event: "snapshot",
          data: JSON.stringify({
            type: "snapshot",
            orders: initial.map(serializeOrder),
          }),
        });

        while (!closed && Date.now() - startedAt < maxDurationMs) {
          await stream.sleep(pollMs);
          if (closed) break;

          const current = await getCommerce().listOrders(userId);
          let emitted = false;
          for (const o of current) {
            const prev = lastStatusByOrder.get(o.order_id);
            if (prev !== o.status) {
              lastStatusByOrder.set(o.order_id, o.status);
              emitted = true;
              await stream.writeSSE({
                event: "order_status",
                data: JSON.stringify({
                  type: "order_status",
                  previous_status: prev ?? null,
                  order: serializeOrder(o),
                }),
              });
            }
          }
          if (!emitted && !closed) {
            await stream.writeSSE({
              event: "ping",
              data: JSON.stringify({ type: "ping", ts: new Date().toISOString() }),
            });
          }
        }
      } catch {
        // Client disconnected or stream closed cleanly.
      }
    });
  });

  orders.get("/:id", async (c) => {
    const idCheck = UuidSchema.safeParse(c.req.param("id"));
    if (!idCheck.success) {
      return c.json({ error: "NOT_FOUND", message: "Order not found." }, 404);
    }
    try {
      const tracking = await getCommerce().trackOrder(
        c.get("userId"),
        idCheck.data,
      );
      return c.json(tracking);
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  orders.post("/:id/reorder", async (c) => {
    const idCheck = UuidSchema.safeParse(c.req.param("id"));
    if (!idCheck.success) {
      return c.json({ error: "NOT_FOUND", message: "Order not found." }, 404);
    }
    try {
      const userId = c.get("userId");
      const { preview, price_changes } = await getCommerce().reorder(
        userId,
        idCheck.data,
      );
      const cartHash = computeCartHash(
        preview.restaurant.id,
        preview.items.map((item) => ({
          dish_id: item.dish_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
        })),
      );
      const stored = await upsertPendingConfirmation(getDb(), {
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
      return c.json({
        preview,
        price_changes,
        pending_confirmation: {
          confirmation_id: stored.confirmation_id,
          stage: stored.stage,
          total: stored.total,
          budget_limit: stored.budget_limit,
          over_budget: stored.over_budget,
          over_budget_by: stored.over_budget_by,
          requires_high_value: stored.requires_high_value,
          expires_at: stored.expires_at,
          preview: stored.preview,
        },
      });
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  orders.post("/:id/cancel", async (c) => {
    const idCheck = UuidSchema.safeParse(c.req.param("id"));
    if (!idCheck.success) {
      return c.json({ error: "NOT_FOUND", message: "Order not found." }, 404);
    }
    try {
      const result = await getCommerce().cancelOrder(
        c.get("userId"),
        idCheck.data,
      );
      return c.json(result);
    } catch (err) {
      return handleCommerceError(c, err);
    }
  });

  return { restaurants, cart, orders };
}
