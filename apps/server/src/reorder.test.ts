import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("2c: Reorder goes to preview only, detects price changes, and enforces guardrails", () => {
  const createdUserIds: string[] = [];
  const app = createApp({
    pool: getTestPool(),
    commerce: { enforceOpenHours: false },
  });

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

  async function createEvalUser(profile: Record<string, unknown>) {
    const tRes = await app.request("/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    const { token } = (await tRes.json()) as { token: string };
    const pRes = await app.request("/api/profile", {
      headers: { authorization: `Bearer ${token}` },
    });
    const { profile: p } = (await pRes.json()) as { profile: { user_id: string } };
    createdUserIds.push(p.user_id);
    return { token, userId: p.user_id };
  }

  it("reorders to preview without placing an order, flags price changes, isolates users, and blocks unsafe items", async () => {
    const pool = getTestPool();
    const dishRes = await pool.query<{
      id: string;
      price: number;
      allergens: string[];
    }>(
      `SELECT d.id, d.price, d.allergens
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'veg'
         AND cardinality(d.allergens) >= 1
       ORDER BY d.id ASC LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;
    const originalPrice = Number(dish.price);

    const userA = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const userB = await createEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // Place initial order for userA
    await app.request("/api/cart/items", {
      method: "POST",
      headers: {
        authorization: `Bearer ${userA.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ dish_id: dish.id, quantity: 2 }),
    });
    const prevRes = await app.request("/api/orders/preview", {
      method: "POST",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const preview = (await prevRes.json()) as { confirmation_id: string };
    const placeRes = await app.request("/api/orders", {
      method: "POST",
      headers: {
        authorization: `Bearer ${userA.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(placeRes.status).toBe(201);
    const placed = (await placeRes.json()) as {
      order: { order_id: string; items: Array<{ veg_type?: string }> };
    };
    expect(placed.order.items[0]?.veg_type).toBeUndefined(); // placeOrder matches MCP contract

    // GET /api/orders returns veg_type for UI dots
    const listRes = await app.request("/api/orders", {
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const listJson = (await listRes.json()) as {
      orders: Array<{ items: Array<{ veg_type?: string }> }>;
    };
    expect(listJson.orders[0]?.items[0]?.veg_type).toBe("veg");

    // User B cannot reorder User A's order -> 404
    const crossUser = await app.request(
      `/api/orders/${placed.order.order_id}/reorder`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${userB.token}` },
      },
    );
    expect(crossUser.status).toBe(404);

    // Temporarily change price, verify reorder reports price_changes & creates preview only (0 new orders)
    try {
      await pool.query("UPDATE dishes SET price = $1 WHERE id = $2", [
        originalPrice + 30,
        dish.id,
      ]);

      const reorderRes = await app.request(
        `/api/orders/${placed.order.order_id}/reorder`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${userA.token}` },
        },
      );
      expect(reorderRes.status).toBe(200);
      const reorderData = (await reorderRes.json()) as {
        preview: { confirmation_id: string; total: number };
        price_changes: Array<{ old_price: number; new_price: number }>;
        pending_confirmation: { confirmation_id: string; stage: string };
      };
      expect(reorderData.preview.total).toBe((originalPrice + 30) * 2);
      expect(reorderData.price_changes).toHaveLength(1);
      expect(reorderData.price_changes[0]!.old_price).toBe(originalPrice);
      expect(reorderData.price_changes[0]!.new_price).toBe(originalPrice + 30);
      expect(reorderData.pending_confirmation.stage).toBe(
        "AWAITING_PREVIEW_CONFIRM",
      );

      const ordersCount = await pool.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM orders WHERE user_id = $1",
        [userA.userId],
      );
      expect(ordersCount.rows[0]!.count).toBe(1);
    } finally {
      await pool.query("UPDATE dishes SET price = $1 WHERE id = $2", [
        originalPrice,
        dish.id,
      ]);
    }

    // Add the dish's allergen to userA's profile -> reorder MUST block with 409 ALLERGEN_BLOCKED
    await app.request("/api/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${userA.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ allergens: [dish.allergens[0]] }),
    });
    const blockedReorder = await app.request(
      `/api/orders/${placed.order.order_id}/reorder`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${userA.token}` },
      },
    );
    expect(blockedReorder.status).toBe(409);
    expect(((await blockedReorder.json()) as { error: string }).error).toBe(
      "ALLERGEN_BLOCKED",
    );
  }, 30_000);
});
