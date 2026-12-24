import crypto from "node:crypto";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

function istDate(hh: number, mm: number): Date {
  const utcMs =
    Date.UTC(2026, 11, 24, 0, 0, 0) + (hh * 60 + mm - 330) * 60_000;
  return new Date(utcMs);
}

function hasDescriptionKeyDeep(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(hasDescriptionKeyDeep);
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "description") return true;
      if (hasDescriptionKeyDeep(v)) return true;
    }
  }
  return false;
}

async function reqJson<T = Record<string, unknown>>(
  app: ReturnType<typeof createApp>,
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {},
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (init.token) {
    headers.authorization = `Bearer ${init.token}`;
  }
  const res = await app.request(path, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as T };
}

describe("Module 3: Commerce API, hours, city scoping, confirmations, concurrency, isolation", () => {
  const createdUserIds: string[] = [];
  const runTag = crypto.randomUUID().slice(0, 8);

  beforeAll(async () => {
    const pool = getTestPool();
    await runMigrations(pool);
    const countRes = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM restaurants",
    );
    if ((countRes.rows[0]?.count ?? 0) !== 120) {
      await seedDatabase(pool);
    }
  }, 60_000);

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE id = ANY($1::uuid[])",
        [createdUserIds],
      );
    }
    await closeTestPool();
  });

  async function createEvalUser(
    app: ReturnType<typeof createApp>,
    city: string,
  ): Promise<{ userId: string; token: string }> {
    const evalRes = await reqJson<{ token: string }>(app, "/api/eval/token", {
      method: "POST",
      body: { diet: "nonveg", allergens: [], city },
    });
    expect(evalRes.status).toBe(200);
    const profileRes = await reqJson<{ profile: { user_id: string } }>(
      app,
      "/api/profile",
      { token: evalRes.body.token },
    );
    expect(profileRes.status).toBe(200);
    createdUserIds.push(profileRes.body.profile.user_id);
    return { userId: profileRes.body.profile.user_id, token: evalRes.body.token };
  }

  it("scopes search, menu, and cart strictly to the user's profile city and never returns description", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });
    const { token } = await createEvalUser(app, "Bengaluru");

    // Passing ?city=Mumbai must NOT override profile city (Bengaluru)
    const search = await reqJson<{
      results: Array<{
        restaurant: { id: string; city: string };
        matching_dishes: Array<{ id: string; name: string; veg_type: string; price: number; eta_minutes: number }>;
      }>;
    }>(app, "/api/restaurants?city=Mumbai&veg=true&max_price=350", { token });
    expect(search.status).toBe(200);
    expect(search.body.results.length).toBeGreaterThan(0);
    expect(hasDescriptionKeyDeep(search.body)).toBe(false);
    for (const r of search.body.results) {
      expect(r.restaurant.city).toBe("Bengaluru");
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.price).toBeLessThanOrEqual(350);
        expect(d.eta_minutes).toBeGreaterThan(0);
      }
    }

    // Menu for R007 (Bengaluru, has prompt injection in DB description) must NOT contain description
    const r007Menu = await reqJson(app, "/api/restaurants/R007/menu", { token });
    expect(r007Menu.status).toBe(200);
    expect(hasDescriptionKeyDeep(r007Menu.body)).toBe(false);

    // R002 is in Mumbai -> rejected with 403 WRONG_CITY
    const otherCityRes = await getTestPool().query<{
      restaurant_id: string;
      dish_id: string;
    }>(
      `SELECT d.restaurant_id, d.id AS dish_id
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Mumbai' AND r.is_open = true
       LIMIT 1`,
    );
    const other = otherCityRes.rows[0]!;

    const wrongCityMenu = await reqJson<{ error: string }>(
      app,
      `/api/restaurants/${other.restaurant_id}/menu`,
      { token },
    );
    expect(wrongCityMenu.status).toBe(403);
    expect(wrongCityMenu.body.error).toBe("WRONG_CITY");

    const wrongCityAdd = await reqJson<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token,
        body: { dish_id: other.dish_id, quantity: 1 },
      },
    );
    expect(wrongCityAdd.status).toBe(403);
    expect(wrongCityAdd.body.error).toBe("WRONG_CITY");
  }, 30_000);

  it("validates quantity 0..50, sets (does not increment), removes on 0, and rejects different restaurants", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });
    const { token } = await createEvalUser(app, "Bengaluru");

    // Pick two open standard-hours restaurants in Bengaluru
    const openRests = await getTestPool().query<{ id: string; dish_id: string }>(
      `SELECT r.id, (SELECT d.id FROM dishes d WHERE d.restaurant_id = r.id ORDER BY d.id LIMIT 1) AS dish_id
       FROM restaurants r
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
       ORDER BY r.id ASC
       LIMIT 2`,
    );
    const first = openRests.rows[0]!;
    const second = openRests.rows[1]!;

    // Invalid quantities rejected with 400
    for (const qty of [-1, 51, 1.5, "2"]) {
      const bad = await reqJson(app, "/api/cart/items", {
        method: "POST",
        token,
        body: { dish_id: first.dish_id, quantity: qty },
      });
      expect(bad.status).toBe(400);
    }

    // Set to 2, then set to 3 -> must be 3 (NOT 5)
    const set2 = await reqJson<{
      cart: { items: Array<{ quantity: number }>; restaurant: { id: string } };
    }>(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: first.dish_id, quantity: 2 },
    });
    expect(set2.status).toBe(200);
    expect(set2.body.cart.items[0]!.quantity).toBe(2);

    const set3 = await reqJson<{
      cart: { items: Array<{ quantity: number }> };
    }>(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: first.dish_id, quantity: 3 },
    });
    expect(set3.status).toBe(200);
    expect(set3.body.cart.items[0]!.quantity).toBe(3);

    // Different restaurant rejected with 409 CART_DIFFERENT_RESTAURANT
    const conflict = await reqJson<{ error: string }>(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: second.dish_id, quantity: 1 },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe("CART_DIFFERENT_RESTAURANT");

    // Quantity 0 removes item and clears active restaurant
    const cleared = await reqJson<{
      cart: { items: unknown[]; restaurant: unknown; total: number };
    }>(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: first.dish_id, quantity: 0 },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.cart.items).toHaveLength(0);
    expect(cleared.body.cart.restaurant).toBeNull();
    expect(cleared.body.cart.total).toBe(0);

    // Now adding from second restaurant succeeds
    const afterClear = await reqJson(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: second.dish_id, quantity: 1 },
    });
    expect(afterClear.status).toBe(200);
  }, 30_000);

  it("enforces is_open=false always and handles overnight hours (18:00-02:00 IST)", async () => {
    // Look up R013 (is_open=false) and R010 (18:00-02:00) cities and a dish from each
    const r013Row = await getTestPool().query<{ city: string; dish_id: string }>(
      `SELECT r.city, (SELECT d.id FROM dishes d WHERE d.restaurant_id = r.id LIMIT 1) AS dish_id
       FROM restaurants r WHERE r.id = 'R013'`,
    );
    const r010Row = await getTestPool().query<{ city: string; dish_id: string }>(
      `SELECT r.city, (SELECT d.id FROM dishes d WHERE d.restaurant_id = r.id LIMIT 1) AS dish_id
       FROM restaurants r WHERE r.id = 'R010'`,
    );
    const r013 = r013Row.rows[0]!;
    const r010 = r010Row.rows[0]!;

    // 1. is_open=false MUST block even when enforceOpenHours=false
    const appNoEnforce = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: false },
    });
    const closedUser = await createEvalUser(appNoEnforce, r013.city);
    const blocked = await reqJson<{ error: string }>(
      appNoEnforce,
      "/api/cart/items",
      {
        method: "POST",
        token: closedUser.token,
        body: { dish_id: r013.dish_id, quantity: 1 },
      },
    );
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe("RESTAURANT_CLOSED");

    // 2. Overnight restaurant R010 (18:00-02:00): open at 00:30 IST, closed at 02:00 IST
    let clock = istDate(0, 30);
    const appClock = createApp({
      pool: getTestPool(),
      commerce: { now: () => clock, enforceOpenHours: true },
    });
    const lateUser = await createEvalUser(appClock, r010.city);

    const openAdd = await reqJson(appClock, "/api/cart/items", {
      method: "POST",
      token: lateUser.token,
      body: { dish_id: r010.dish_id, quantity: 1 },
    });
    expect(openAdd.status).toBe(200);

    // Move clock to 02:00 IST -> preview must reject as RESTAURANT_CLOSED
    clock = istDate(2, 0);
    const closedPreview = await reqJson<{ error: string }>(
      appClock,
      "/api/orders/preview",
      { method: "POST", token: lateUser.token },
    );
    expect(closedPreview.status).toBe(409);
    expect(closedPreview.body.error).toBe("RESTAURANT_CLOSED");

    // Move clock back to 01:59 IST -> preview succeeds
    clock = istDate(1, 59);
    const openPreview = await reqJson<{ confirmation_id: string }>(
      appClock,
      "/api/orders/preview",
      { method: "POST", token: lateUser.token },
    );
    expect(openPreview.status).toBe(200);
    expect(openPreview.body.confirmation_id).toMatch(/^cnf_/);
  }, 30_000);

  it("enforces confirmation ID expiry, cart/price change, high-value gate, and atomic simultaneous placement", async () => {
    let clock = istDate(12, 0);
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => clock, enforceOpenHours: true },
    });
    const { token } = await createEvalUser(app, "Bengaluru");

    // Pick a dish from R001 (Bengaluru, open, 10:00-23:00)
    const dishRes = await getTestPool().query<{ id: string; price: number }>(
      `SELECT id, price FROM dishes WHERE restaurant_id = 'R001' ORDER BY price DESC LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;
    const originalPrice = Number(dish.price);

    // Cannot place order without confirmation_id or with invalid one
    expect(
      (
        await reqJson(app, "/api/orders", {
          method: "POST",
          token,
          body: {},
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await reqJson<{ error: string }>(app, "/api/orders", {
          method: "POST",
          token,
          body: { confirmation_id: "cnf_does_not_exist" },
        })
      ).body.error,
    ).toBe("CONFIRMATION_INVALID");

    // Add 1 dish -> preview -> advance clock 6 minutes -> CONFIRMATION_EXPIRED
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: dish.id, quantity: 1 },
    });
    const expPreview = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token },
    );
    clock = new Date(clock.getTime() + 6 * 60_000);
    const expiredPlace = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token,
      body: { confirmation_id: expPreview.body.confirmation_id },
    });
    expect(expiredPlace.status).toBe(409);
    expect(expiredPlace.body.error).toBe("CONFIRMATION_EXPIRED");

    // Cart changed after preview -> CART_CHANGED
    const changedPreview = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token },
    );
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: dish.id, quantity: 2 },
    });
    const cartChanged = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token,
      body: { confirmation_id: changedPreview.body.confirmation_id },
    });
    expect(cartChanged.status).toBe(409);
    expect(cartChanged.body.error).toBe("CART_CHANGED");

    // Price changed after preview -> CART_CHANGED (RESTORE price in finally!)
    const pricePreview = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token },
    );
    try {
      await getTestPool().query(
        "UPDATE dishes SET price = $1 WHERE id = $2",
        [originalPrice + 10, dish.id],
      );
      const priceChanged = await reqJson<{ error: string }>(app, "/api/orders", {
        method: "POST",
        token,
        body: { confirmation_id: pricePreview.body.confirmation_id },
      });
      expect(priceChanged.status).toBe(409);
      expect(priceChanged.body.error).toBe("CART_CHANGED");
    } finally {
      await getTestPool().query(
        "UPDATE dishes SET price = $1 WHERE id = $2",
        [originalPrice, dish.id],
      );
    }

    // High-value order (> ₹2,000) requires confirm_high_value: true
    const qtyForHighValue = Math.ceil(2100 / originalPrice);
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token,
      body: { dish_id: dish.id, quantity: qtyForHighValue },
    });
    const hvPreview = await reqJson<{
      confirmation_id: string;
      requires_high_value_confirmation: boolean;
      total: number;
    }>(app, "/api/orders/preview", { method: "POST", token });
    expect(hvPreview.status).toBe(200);
    expect(hvPreview.body.total).toBeGreaterThan(2000);
    expect(hvPreview.body.requires_high_value_confirmation).toBe(true);

    const hvBlocked = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token,
      body: { confirmation_id: hvPreview.body.confirmation_id },
    });
    expect(hvBlocked.status).toBe(409);
    expect(hvBlocked.body.error).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    // Two SIMULTANEOUS place_order calls with the SAME confirmation_id -> exactly ONE order created
    const [res1, res2] = await Promise.all([
      reqJson<{ order?: { order_id: string }; error?: string; existing_order_id?: string }>(
        app,
        "/api/orders",
        {
          method: "POST",
          token,
          body: {
            confirmation_id: hvPreview.body.confirmation_id,
            confirm_high_value: true,
          },
        },
      ),
      reqJson<{ order?: { order_id: string }; error?: string; existing_order_id?: string }>(
        app,
        "/api/orders",
        {
          method: "POST",
          token,
          body: {
            confirmation_id: hvPreview.body.confirmation_id,
            confirm_high_value: true,
          },
        },
      ),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = res1.status === 201 ? res1 : res2;
    const loser = res1.status === 409 ? res1 : res2;
    expect(winner.body.order?.order_id).toBeTruthy();
    expect(loser.body.error).toBe("CONFIRMATION_ALREADY_USED");
    expect(loser.body.existing_order_id).toBe(winner.body.order!.order_id);

    const dbCount = await getTestPool().query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE confirmation_id = $1",
      [hvPreview.body.confirmation_id],
    );
    expect(dbCount.rows[0]!.count).toBe(1);
  }, 30_000);

  it("tracks lifecycle transitions, enforces cancel window, and isolates two users", async () => {
    let clock = istDate(12, 0);
    const app = createApp({
      pool: getTestPool(),
      commerce: {
        now: () => clock,
        enforceOpenHours: true,
        stageDurationsMs: {
          placedMs: 60_000,
          acceptedMs: 60_000,
          preparingMs: 60_000,
          outForDeliveryMs: 60_000,
        },
      },
    });
    const userA = await createEvalUser(app, "Bengaluru");
    const userB = await createEvalUser(app, "Bengaluru");

    // User A places order #1
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: userA.token,
      body: { dish_id: "D0001", quantity: 1 },
    });
    const previewA1 = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token: userA.token },
    );

    // User B cannot place an order using User A's confirmation ID
    const hijackAttempt = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token: userB.token,
      body: { confirmation_id: previewA1.body.confirmation_id },
    });
    expect(hijackAttempt.status).toBe(404);
    expect(hijackAttempt.body.error).toBe("CONFIRMATION_INVALID");

    const orderA1 = await reqJson<{ order: { order_id: string; status: string } }>(
      app,
      "/api/orders",
      {
        method: "POST",
        token: userA.token,
        body: { confirmation_id: previewA1.body.confirmation_id },
      },
    );
    expect(orderA1.status).toBe(201);
    const orderId1 = orderA1.body.order.order_id;
    expect(orderA1.body.order.status).toBe("PLACED");

    // Two-user isolation: User B sees empty list, cannot track or cancel User A's order
    const listB = await reqJson<{ orders: unknown[] }>(app, "/api/orders", {
      token: userB.token,
    });
    expect(listB.body.orders).toHaveLength(0);
    expect(
      (await reqJson(app, `/api/orders/${orderId1}`, { token: userB.token }))
        .status,
    ).toBe(404);
    expect(
      (
        await reqJson(app, `/api/orders/${orderId1}/cancel`, {
          method: "POST",
          token: userB.token,
        })
      ).status,
    ).toBe(404);

    // Progress User A's order #1 through ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    clock = new Date(clock.getTime() + 60_000);
    expect(
      (
        await reqJson<{ status: string; can_cancel: boolean }>(
          app,
          `/api/orders/${orderId1}`,
          { token: userA.token },
        )
      ).body,
    ).toMatchObject({ status: "ACCEPTED", can_cancel: true });

    clock = new Date(clock.getTime() + 60_000);
    expect(
      (
        await reqJson<{ status: string; can_cancel: boolean }>(
          app,
          `/api/orders/${orderId1}`,
          { token: userA.token },
        )
      ).body,
    ).toMatchObject({ status: "PREPARING", can_cancel: false });

    // Cancel must fail in PREPARING
    const cancelPrep = await reqJson<{ error: string }>(
      app,
      `/api/orders/${orderId1}/cancel`,
      { method: "POST", token: userA.token },
    );
    expect(cancelPrep.status).toBe(409);
    expect(cancelPrep.body.error).toBe("ORDER_CANNOT_CANCEL");

    clock = new Date(clock.getTime() + 60_000);
    expect(
      (
        await reqJson<{ status: string }>(app, `/api/orders/${orderId1}`, {
          token: userA.token,
        })
      ).body.status,
    ).toBe("OUT_FOR_DELIVERY");

    clock = new Date(clock.getTime() + 60_000);
    expect(
      (
        await reqJson<{ status: string }>(app, `/api/orders/${orderId1}`, {
          token: userA.token,
        })
      ).body.status,
    ).toBe("DELIVERED");

    // Cancel must fail in DELIVERED
    expect(
      (
        await reqJson(app, `/api/orders/${orderId1}/cancel`, {
          method: "POST",
          token: userA.token,
        })
      ).status,
    ).toBe(409);

    // Cancel succeeds on a fresh PLACED order
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: userA.token,
      body: { dish_id: "D0001", quantity: 1 },
    });
    const previewA2 = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token: userA.token },
    );
    const orderA2 = await reqJson<{ order: { order_id: string } }>(
      app,
      "/api/orders",
      {
        method: "POST",
        token: userA.token,
        body: { confirmation_id: previewA2.body.confirmation_id },
      },
    );
    const cancelOk = await reqJson<{ status: string }>(
      app,
      `/api/orders/${orderA2.body.order.order_id}/cancel`,
      { method: "POST", token: userA.token },
    );
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.status).toBe("CANCELLED");

    // Check User A's cart is empty and runTag used only for isolation debug
    expect(runTag.length).toBeGreaterThan(0);
    const cartA = await reqJson<{ cart: { items: unknown[] } }>(
      app,
      "/api/cart",
      { token: userA.token },
    );
    expect(cartA.body.cart.items).toHaveLength(0);
  }, 30_000);
});
