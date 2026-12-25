import crypto from "node:crypto";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

async function req<T = Record<string, unknown>>(
  app: ReturnType<typeof createApp>,
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await app.request(path, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as T };
}

describe("Module 7: multi-select food_types migration, validation, and enforcement", () => {
  const userIds: string[] = [];
  const runTag = crypto.randomUUID().slice(0, 8);
  const app = createApp({ pool: getTestPool(), enforceOpenHours: false });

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
    if (userIds.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE id = ANY($1::uuid[])",
        [userIds],
      );
    }
    await closeTestPool();
  });

  it("validates food_types exclusivity on signup and leaves /api/eval/token contract unchanged", async () => {
    // Reject empty array
    const emptyRes = await req(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `empty-${runTag}@test.local`,
        password: "StrongPassword!123",
        city: "Bengaluru",
        food_types: [],
      },
    });
    expect(emptyRes.status).toBe(400);

    // Reject Jain combined with Veg
    const comboRes = await req(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `combo-${runTag}@test.local`,
        password: "StrongPassword!123",
        city: "Bengaluru",
        food_types: ["jain", "veg"],
      },
    });
    expect(comboRes.status).toBe(400);

    // /api/eval/token still uses strict diet-only schema and rejects food_types
    const evalRejected = await req(app, "/api/eval/token", {
      method: "POST",
      body: {
        diet: "veg",
        city: "Bengaluru",
        food_types: ["veg"],
      },
    });
    expect(evalRejected.status).toBe(400);

    // Standard /api/eval/token still succeeds
    const evalOk = await req<{ token: string }>(app, "/api/eval/token", {
      method: "POST",
      body: { diet: "veg", city: "Bengaluru", allergens: [] },
    });
    expect(evalOk.status).toBe(200);
    const evalProfile = await req<{
      profile: { user_id: string; diet: string; food_types: string[] | null };
    }>(app, "/api/profile", { token: evalOk.body.token });
    expect(evalProfile.status).toBe(200);
    userIds.push(evalProfile.body.profile.user_id);
    expect(evalProfile.body.profile.diet).toBe("veg");
    expect(evalProfile.body.profile.food_types).toBeNull();
  });

  it("enforces selected veg_types, blocks egg allergen when Egg is omitted, and clears food_types on legacy diet patch", async () => {
    const pool = getTestPool();

    // Find one open restaurant's veg, egg, and nonveg dishes in Bengaluru
    const vegRes = await pool.query<{ id: string; restaurant_id: string; allergens: string[] }>(
      `SELECT d.id, d.restaurant_id, d.allergens
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'veg'
       ORDER BY d.id ASC LIMIT 1`,
    );
    const eggRes = await pool.query<{ id: string }>(
      `SELECT d.id
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'egg'
       ORDER BY d.id ASC LIMIT 1`,
    );
    const nonVegRes = await pool.query<{ id: string }>(
      `SELECT d.id
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND d.veg_type = 'nonveg'
       ORDER BY d.id ASC LIMIT 1`,
    );

    const vegDish = vegRes.rows[0]!;
    const eggDish = eggRes.rows[0]!;
    const nonVegDish = nonVegRes.rows[0]!;

    // Sign up with Veg + Non-veg (no Egg)
    const signup = await req<{
      user: { id: string };
      profile: { diet: string; food_types: string[] | null };
      token: string;
    }>(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `ft-${runTag}@test.local`,
        password: "StrongPassword!123",
        city: "Bengaluru",
        food_types: ["nonveg", "veg"],
      },
    });
    expect(signup.status).toBe(201);
    userIds.push(signup.body.user.id);
    expect(signup.body.profile.food_types).toEqual(["veg", "nonveg"]);
    expect(signup.body.profile.diet).toBe("nonveg");

    // Veg allowed, non-veg allowed, egg dish blocked
    const addVeg = await req(app, "/api/cart/items", {
      method: "POST",
      token: signup.body.token,
      body: { dish_id: vegDish.id, quantity: 1 },
    });
    expect(addVeg.status).toBe(200);

    await req(app, "/api/cart/items", {
      method: "POST",
      token: signup.body.token,
      body: { dish_id: vegDish.id, quantity: 0 },
    });

    const addNonVeg = await req(app, "/api/cart/items", {
      method: "POST",
      token: signup.body.token,
      body: { dish_id: nonVegDish.id, quantity: 1 },
    });
    expect(addNonVeg.status).toBe(200);

    await req(app, "/api/cart/items", {
      method: "POST",
      token: signup.body.token,
      body: { dish_id: nonVegDish.id, quantity: 0 },
    });

    const addEgg = await req<{ error: string }>(app, "/api/cart/items", {
      method: "POST",
      token: signup.body.token,
      body: { dish_id: eggDish.id, quantity: 1 },
    });
    expect(addEgg.status).toBe(409);
    expect(addEgg.body.error).toBe("DIET_BLOCKED");

    // Temporarily add 'egg' allergen to vegDish to prove Egg-omitted blocks egg allergen even on veg dishes
    const originalAllergens = vegDish.allergens;
    try {
      const nextAllergens = Array.from(new Set([...originalAllergens, "egg"]));
      await pool.query("UPDATE dishes SET allergens = $1 WHERE id = $2", [
        nextAllergens,
        vegDish.id,
      ]);

      const blockedVegEggAllergen = await req<{ error: string }>(
        app,
        "/api/cart/items",
        {
          method: "POST",
          token: signup.body.token,
          body: { dish_id: vegDish.id, quantity: 1 },
        },
      );
      expect(blockedVegEggAllergen.status).toBe(409);
      expect(blockedVegEggAllergen.body.error).toBe("ALLERGEN_BLOCKED");
    } finally {
      await pool.query("UPDATE dishes SET allergens = $1 WHERE id = $2", [
        originalAllergens,
        vegDish.id,
      ]);
    }

    // Legacy diet-only PATCH clears food_types so legacy diet is honored
    const legacyPatch = await req<{
      profile: { diet: string; food_types: string[] | null };
    }>(app, "/api/profile", {
      method: "PATCH",
      token: signup.body.token,
      body: { diet: "veg" },
    });
    expect(legacyPatch.status).toBe(200);
    expect(legacyPatch.body.profile.diet).toBe("veg");
    expect(legacyPatch.body.profile.food_types).toBeNull();

    const nonVegNowBlocked = await req<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token: signup.body.token,
        body: { dish_id: nonVegDish.id, quantity: 1 },
      },
    );
    expect(nonVegNowBlocked.status).toBe(409);
    expect(nonVegNowBlocked.body.error).toBe("DIET_BLOCKED");
  }, 30_000);
});
