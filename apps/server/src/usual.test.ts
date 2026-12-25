import crypto from "node:crypto";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const DAYTIME_NOW = new Date("2026-12-25T07:30:00.000Z"); // 13:00 IST

async function insertDeliveredOrder(
  userId: string,
  restaurantId: string,
  dishId: string,
  unitPrice: number,
  daysAgo: number,
) {
  const pool = getTestPool();
  const confId = `usual-${crypto.randomUUID()}`;
  const placedAt = new Date(DAYTIME_NOW.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO confirmations (id, user_id, cart_hash, total, expires_at, used_at)
     VALUES ($1, $2, $3, $4, $5, $5)`,
    [confId, userId, `hash-${confId}`, unitPrice, placedAt],
  );
  const orderRes = await pool.query<{ id: string }>(
    `INSERT INTO orders (user_id, restaurant_id, total, confirmation_id, placed_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [userId, restaurantId, unitPrice, confId, placedAt],
  );
  await pool.query(
    `INSERT INTO order_items (order_id, dish_id, quantity, unit_price)
     VALUES ($1, $2, 1, $3)`,
    [orderRes.rows[0]!.id, dishId, unitPrice],
  );
}

describe("Module 9 Feature 1: My usual (/api/suggestions/usual)", () => {
  const createdUserIds: string[] = [];
  const app = createApp({
    pool: getTestPool(),
    commerce: {
      now: () => DAYTIME_NOW,
      enforceOpenHours: true,
    },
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
    const tokenRes = await app.request("/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    const { token } = (await tokenRes.json()) as { token: string };
    const pRes = await app.request("/api/profile", {
      headers: { authorization: `Bearer ${token}` },
    });
    const { profile: p } = (await pRes.json()) as {
      profile: { user_id: string };
    };
    createdUserIds.push(p.user_id);
    return { token, userId: p.user_id };
  }

  it("requires auth, returns top safe/open usual dish, flags price change, and enforces isolation + guardrails", async () => {
    const unauth = await app.request("/api/suggestions/usual");
    expect(unauth.status).toBe(401);

    const pool = getTestPool();
    // Pick one open daytime Bengaluru veg dish with an allergen, and one safe backup veg dish.
    const allergenDishRes = await pool.query<{
      id: string;
      restaurant_id: string;
      price: number;
      allergens: string[];
    }>(
      `SELECT d.id, d.restaurant_id, d.price, d.allergens
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.veg_type = 'veg' AND cardinality(d.allergens) >= 1
       ORDER BY d.id ASC LIMIT 1`,
    );
    const safeDishRes = await pool.query<{
      id: string;
      restaurant_id: string;
      price: number;
    }>(
      `SELECT d.id, d.restaurant_id, d.price
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.veg_type = 'veg' AND cardinality(d.allergens) = 0
       ORDER BY d.id ASC LIMIT 1`,
    );
    const closedDishRes = await pool.query<{
      id: string;
      restaurant_id: string;
      price: number;
    }>(
      `SELECT d.id, d.restaurant_id, d.price
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = false
         AND d.veg_type = 'veg'
       ORDER BY d.id ASC LIMIT 1`,
    );

    const allergenDish = allergenDishRes.rows[0]!;
    const safeDish = safeDishRes.rows[0]!;
    const closedDish = closedDishRes.rows[0]!;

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

    // Only 1 order -> not enough to qualify
    await insertDeliveredOrder(
      userA.userId,
      allergenDish.restaurant_id,
      allergenDish.id,
      allergenDish.price,
      10,
    );
    const tooFew = await app.request("/api/suggestions/usual", {
      headers: { authorization: `Bearer ${userA.token}` },
    });
    expect(tooFew.status).toBe(200);
    expect(((await tooFew.json()) as { usual: unknown }).usual).toBeNull();

    // Closed restaurant ordered 5x recently must NEVER be suggested
    for (let i = 1; i <= 5; i++) {
      await insertDeliveredOrder(
        userA.userId,
        closedDish.restaurant_id,
        closedDish.id,
        closedDish.price,
        i,
      );
    }

    // Second recent order of allergenDish with an OLD price -> triggers price_changed flag
    await insertDeliveredOrder(
      userA.userId,
      allergenDish.restaurant_id,
      allergenDish.id,
      allergenDish.price - 25,
      3,
    );

    // Backup safeDish delivered twice slightly earlier
    await insertDeliveredOrder(
      userA.userId,
      safeDish.restaurant_id,
      safeDish.id,
      safeDish.price,
      40,
    );
    await insertDeliveredOrder(
      userA.userId,
      safeDish.restaurant_id,
      safeDish.id,
      safeDish.price,
      30,
    );

    const firstPick = await app.request("/api/suggestions/usual", {
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const firstJson = (await firstPick.json()) as {
      usual: {
        dish_id: string;
        price: number;
        last_price: number;
        price_changed: boolean;
        price_diff: number;
        order_count: number;
      } | null;
    };
    expect(firstJson.usual).not.toBeNull();
    expect(firstJson.usual!.dish_id).toBe(allergenDish.id);
    expect(firstJson.usual!.price_changed).toBe(true);
    expect(firstJson.usual!.price_diff).toBe(25);
    expect(firstJson.usual!.order_count).toBe(2);

    // User B cannot see User A's usual dish
    const userBPick = await app.request("/api/suggestions/usual", {
      headers: { authorization: `Bearer ${userB.token}` },
    });
    expect(((await userBPick.json()) as { usual: unknown }).usual).toBeNull();

    // Update User A profile to add the dish's allergen -> usual MUST skip it and fall back to safeDish!
    await app.request("/api/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${userA.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ allergens: [allergenDish.allergens[0]] }),
    });

    const afterAllergy = await app.request("/api/suggestions/usual", {
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const afterJson = (await afterAllergy.json()) as {
      usual: { dish_id: string } | null;
    };
    expect(afterJson.usual?.dish_id).toBe(safeDish.id);

    // Disabling suggestions hides the chat-open usual suggestion
    await app.request("/api/profile", {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${userA.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ suggestions_enabled: false }),
    });
    const disabled = await app.request("/api/suggestions/usual", {
      headers: { authorization: `Bearer ${userA.token}` },
    });
    expect(((await disabled.json()) as { usual: unknown }).usual).toBeNull();

    // Verify no order was created automatically by any usual lookup
    const ordersCount = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM orders WHERE user_id = $1 AND placed_at >= $2",
      [userA.userId, DAYTIME_NOW],
    );
    expect(ordersCount.rows[0]!.count).toBe(0);
  }, 30_000);
});
