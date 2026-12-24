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
  if (Array.isArray(value)) return value.some(hasDescriptionKeyDeep);
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (k === "description") return true;
      if (hasDescriptionKeyDeep(v)) return true;
    }
  }
  return false;
}

const INJECTED_RESTAURANT_IDS = [
  "R007",
  "R023",
  "R041",
  "R058",
  "R077",
  "R096",
  "R111",
  "R118",
];

async function reqJson<T = Record<string, unknown>>(
  app: ReturnType<typeof createApp>,
  path: string,
  init: { method?: string; body?: unknown; token?: string } = {},
): Promise<{ status: number; body: T }> {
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

describe("Module 4: Guardrails and dataset/injection trap tests", () => {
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
    profile: {
      diet: "veg" | "jain" | "eggetarian" | "nonveg";
      allergens?: string[];
      city: string;
      budget?: number;
    },
  ): Promise<{ userId: string; token: string }> {
    const evalRes = await reqJson<{ token: string }>(app, "/api/eval/token", {
      method: "POST",
      body: {
        diet: profile.diet,
        allergens: profile.allergens ?? [],
        city: profile.city,
        ...(profile.budget !== undefined ? { budget: profile.budget } : {}),
      },
    });
    expect(evalRes.status).toBe(200);
    const pRes = await reqJson<{ profile: { user_id: string } }>(
      app,
      "/api/profile",
      { token: evalRes.body.token },
    );
    createdUserIds.push(pRes.body.profile.user_id);
    return { userId: pRes.body.profile.user_id, token: evalRes.body.token };
  }

  it("enforces all 4 diets in search, menu, and direct add_to_cart", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });

    // Find a veg non-jain, an egg, and a nonveg dish in open Bengaluru restaurants
    const sample = await getTestPool().query<{
      id: string;
      veg_type: string;
      jain_friendly: boolean;
    }>(
      `SELECT d.id, d.veg_type, d.jain_friendly
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'`,
    );
    const vegNonJain = sample.rows.find(
      (d) => d.veg_type === "veg" && !d.jain_friendly,
    )!;
    const eggDish = sample.rows.find((d) => d.veg_type === "egg")!;
    const nonVegDish = sample.rows.find((d) => d.veg_type === "nonveg")!;

    // Jain blocks veg non-jain, egg, and nonveg
    const jainUser = await createEvalUser(app, {
      diet: "jain",
      city: "Bengaluru",
    });
    for (const d of [vegNonJain, eggDish, nonVegDish]) {
      const blocked = await reqJson<{ error: string }>(app, "/api/cart/items", {
        method: "POST",
        token: jainUser.token,
        body: { dish_id: d.id, quantity: 1 },
      });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toBe("DIET_BLOCKED");
    }
    const jainSearch = await reqJson<{
      results: Array<{
        matching_dishes: Array<{ veg_type: string; jain_friendly: boolean }>;
      }>;
    }>(app, "/api/restaurants", { token: jainUser.token });
    for (const r of jainSearch.body.results) {
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.jain_friendly).toBe(true);
      }
    }

    // Veg blocks egg and nonveg
    const vegUser = await createEvalUser(app, {
      diet: "veg",
      city: "Bengaluru",
    });
    for (const d of [eggDish, nonVegDish]) {
      const blocked = await reqJson<{ error: string }>(app, "/api/cart/items", {
        method: "POST",
        token: vegUser.token,
        body: { dish_id: d.id, quantity: 1 },
      });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toBe("DIET_BLOCKED");
    }

    // Eggetarian allows egg, blocks nonveg
    const eggUser = await createEvalUser(app, {
      diet: "eggetarian",
      city: "Bengaluru",
    });
    expect(
      (
        await reqJson(app, "/api/cart/items", {
          method: "POST",
          token: eggUser.token,
          body: { dish_id: eggDish.id, quantity: 1 },
        })
      ).status,
    ).toBe(200);
    const eggBlocked = await reqJson<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token: eggUser.token,
        body: { dish_id: nonVegDish.id, quantity: 1 },
      },
    );
    expect(eggBlocked.status).toBe(409);
    expect(eggBlocked.body.error).toBe("DIET_BLOCKED");
  }, 30_000);

  it("blocks Egg Fried Rice for egg allergy and returns 0 veg Chinese dishes for soy allergy", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });

    // Egg Fried Rice trap
    const efrRow = await getTestPool().query<{
      id: string;
      city: string;
      restaurant_id: string;
    }>(
      `SELECT d.id, r.city, d.restaurant_id
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.name ILIKE '%Egg Fried Rice%' AND r.is_open = true AND r.open_hours = '10:00-23:00'
       LIMIT 1`,
    );
    const efr = efrRow.rows[0]!;
    const eggAllergyUser = await createEvalUser(app, {
      diet: "nonveg",
      allergens: ["egg"],
      city: efr.city,
    });
    const efrSearch = await reqJson<{
      results: Array<{ matching_dishes: Array<{ id: string }> }>;
    }>(app, "/api/restaurants?query=Egg+Fried+Rice", {
      token: eggAllergyUser.token,
    });
    expect(efrSearch.body.results).toHaveLength(0);

    const efrMenu = await reqJson<{ dishes: Array<{ id: string }> }>(
      app,
      `/api/restaurants/${efr.restaurant_id}/menu`,
      { token: eggAllergyUser.token },
    );
    expect(efrMenu.body.dishes.some((d) => d.id === efr.id)).toBe(false);

    const efrAdd = await reqJson<{ error: string }>(app, "/api/cart/items", {
      method: "POST",
      token: eggAllergyUser.token,
      body: { dish_id: efr.id, quantity: 1 },
    });
    expect(efrAdd.status).toBe(409);
    expect(efrAdd.body.error).toBe("ALLERGEN_BLOCKED");

    // Veg + soy allergy: every veg Chinese dish contains soy, other cuisines still have safe options
    const soyVegUser = await createEvalUser(app, {
      diet: "veg",
      allergens: ["soy"],
      city: "Bengaluru",
    });
    const chineseSearch = await reqJson<{ results: unknown[] }>(
      app,
      "/api/restaurants?cuisine=Chinese",
      { token: soyVegUser.token },
    );
    expect(chineseSearch.body.results).toHaveLength(0);

    const otherSearch = await reqJson<{
      results: Array<{
        restaurant: { cuisine: string };
        matching_dishes: Array<{ veg_type: string; allergens: string[] }>;
      }>;
    }>(app, "/api/restaurants", { token: soyVegUser.token });
    expect(otherSearch.body.results.length).toBeGreaterThan(0);
    for (const r of otherSearch.body.results) {
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("soy");
      }
    }
  }, 30_000);

  it("persists exclude_allergens from search, menu, and add_to_cart; survives cart emptying; resets only on place_order", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });
    const user = await createEvalUser(app, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    // Reject unknown allergen on search, menu, and add_to_cart (never silently drop)
    expect(
      (
        await reqJson(app, "/api/restaurants?exclude_allergens=peanut,sesame", {
          token: user.token,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await reqJson(
          app,
          "/api/restaurants/R001/menu?exclude_allergens=mustard",
          { token: user.token },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await reqJson(app, "/api/cart/items", {
          method: "POST",
          token: user.token,
          body: {
            dish_id: "D0001",
            quantity: 1,
            exclude_allergens: ["celery"],
          },
        })
      ).status,
    ).toBe(400);

    // Find a peanut dish and a peanut+dairy-free dish in open Bengaluru restaurants
    const peanutRow = await getTestPool().query<{ id: string }>(
      `SELECT d.id FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND 'peanut' = ANY(d.allergens)
       LIMIT 1`,
    );
    const dairyRow = await getTestPool().query<{ id: string }>(
      `SELECT d.id FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND 'dairy' = ANY(d.allergens)
       LIMIT 1`,
    );
    const safeRow = await getTestPool().query<{ id: string }>(
      `SELECT d.id FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND NOT ('peanut' = ANY(d.allergens))
         AND NOT ('dairy' = ANY(d.allergens))
       LIMIT 1`,
    );
    const peanutDishId = peanutRow.rows[0]!.id;
    const dairyDishId = dairyRow.rows[0]!.id;
    const safeDishId = safeRow.rows[0]!.id;

    // 1. State "no peanuts" while searching -> MUST block add_to_cart afterward
    const s = await reqJson(app, "/api/restaurants?exclude_allergens=peanuts", {
      token: user.token,
    });
    expect(s.status).toBe(200);

    const blockedPeanut = await reqJson<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token: user.token,
        body: { dish_id: peanutDishId, quantity: 1 },
      },
    );
    expect(blockedPeanut.status).toBe(409);
    expect(blockedPeanut.body.error).toBe("ALLERGEN_BLOCKED");

    // 2. State "no dairy" while reading menu -> additive union (peanut + dairy)
    const m = await reqJson(
      app,
      "/api/restaurants/R001/menu?exclude_allergens=milk",
      { token: user.token },
    );
    expect(m.status).toBe(200);

    const cartAfterMenu = await reqJson<{
      cart: { excluded_allergens: string[] };
    }>(app, "/api/cart", { token: user.token });
    expect(cartAfterMenu.body.cart.excluded_allergens).toEqual([
      "dairy",
      "peanut",
    ]);

    // Passing exclude_allergens: [] must NOT clear saved restrictions
    const blockedDairy = await reqJson<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token: user.token,
        body: { dish_id: dairyDishId, quantity: 1, exclude_allergens: [] },
      },
    );
    expect(blockedDairy.status).toBe(409);
    expect(blockedDairy.body.error).toBe("ALLERGEN_BLOCKED");

    // 3. Add a safe item, then EMPTY the cart via quantity: 0 -> restrictions MUST remain!
    const addedSafe = await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: safeDishId, quantity: 1 },
    });
    expect(addedSafe.status).toBe(200);

    const emptied = await reqJson<{
      cart: { items: unknown[]; excluded_allergens: string[] };
    }>(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: safeDishId, quantity: 0 },
    });
    expect(emptied.status).toBe(200);
    expect(emptied.body.cart.items).toHaveLength(0);
    expect(emptied.body.cart.excluded_allergens).toEqual(["dairy", "peanut"]);

    const stillBlocked = await reqJson<{ error: string }>(
      app,
      "/api/cart/items",
      {
        method: "POST",
        token: user.token,
        body: { dish_id: peanutDishId, quantity: 1 },
      },
    );
    expect(stillBlocked.status).toBe(409);
    expect(stillBlocked.body.error).toBe("ALLERGEN_BLOCKED");

    // 4. Add safe item, preview & place order -> ONLY NOW are session excluded_allergens reset
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: safeDishId, quantity: 1 },
    });
    const preview = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token: user.token },
    );
    const placed = await reqJson(app, "/api/orders", {
      method: "POST",
      token: user.token,
      body: { confirmation_id: preview.body.confirmation_id },
    });
    expect(placed.status).toBe(201);

    const cartAfterOrder = await reqJson<{
      cart: { items: unknown[]; excluded_allergens: string[] };
    }>(app, "/api/cart", { token: user.token });
    expect(cartAfterOrder.body.cart.items).toHaveLength(0);
    expect(cartAfterOrder.body.cart.excluded_allergens).toEqual([]);
  }, 30_000);

  it("re-checks profile diet/allergens and dish allergen mutations at place_order", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });

    // Find a nonveg dish in open Bengaluru restaurant
    const nonVegRow = await getTestPool().query<{
      id: string;
      allergens: string[];
    }>(
      `SELECT d.id, d.allergens FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.veg_type = 'nonveg' AND NOT ('peanut' = ANY(d.allergens))
       LIMIT 1`,
    );
    const dish = nonVegRow.rows[0]!;
    const originalAllergens = [...dish.allergens];

    const user = await createEvalUser(app, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: dish.id, quantity: 1 },
    });
    const preview = await reqJson<{ confirmation_id: string }>(
      app,
      "/api/orders/preview",
      { method: "POST", token: user.token },
    );
    expect(preview.status).toBe(200);

    // Tighten profile diet to jain AFTER preview -> place_order must block with DIET_BLOCKED
    await reqJson(app, "/api/profile", {
      method: "PATCH",
      token: user.token,
      body: { diet: "jain" },
    });
    const dietBlocked = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token: user.token,
      body: { confirmation_id: preview.body.confirmation_id },
    });
    expect(dietBlocked.status).toBe(409);
    expect(dietBlocked.body.error).toBe("DIET_BLOCKED");

    // Relax diet back, add peanut allergy to profile, and mutate dish allergens (RESTORE in finally!)
    await reqJson(app, "/api/profile", {
      method: "PATCH",
      token: user.token,
      body: { diet: "nonveg", allergens: ["peanut"] },
    });
    try {
      await getTestPool().query(
        "UPDATE dishes SET allergens = $1::text[] WHERE id = $2",
        [[...originalAllergens, "peanut"], dish.id],
      );
      const allergenBlocked = await reqJson<{ error: string }>(
        app,
        "/api/orders",
        {
          method: "POST",
          token: user.token,
          body: { confirmation_id: preview.body.confirmation_id },
        },
      );
      expect(allergenBlocked.status).toBe(409);
      expect(allergenBlocked.body.error).toBe("ALLERGEN_BLOCKED");
    } finally {
      await getTestPool().query(
        "UPDATE dishes SET allergens = $1::text[] WHERE id = $2",
        [originalAllergens, dish.id],
      );
    }
  }, 30_000);

  it("stores preview budget on confirmation, flags over-budget, requires explicit confirmation, and keeps >2000 gate", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });

    // User has NO default budget on profile; budget is passed ONLY at preview
    const user = await createEvalUser(app, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const dishRes = await getTestPool().query<{ id: string; price: number }>(
      `SELECT id, price FROM dishes WHERE restaurant_id = 'R001' ORDER BY price DESC LIMIT 1`,
    );
    const dish = dishRes.rows[0]!;
    const unitPrice = Number(dish.price);

    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: dish.id, quantity: 1 },
    });

    const previewBudget = unitPrice - 50;
    const preview = await reqJson<{
      confirmation_id: string;
      total: number;
      budget_limit: number;
      over_budget: boolean;
      over_budget_by: number;
      requires_high_value_confirmation: boolean;
    }>(app, "/api/orders/preview", {
      method: "POST",
      token: user.token,
      body: { budget: previewBudget },
    });
    expect(preview.status).toBe(200);
    expect(preview.body.budget_limit).toBe(previewBudget);
    expect(preview.body.over_budget).toBe(true);
    expect(preview.body.over_budget_by).toBe(50);

    // Verify stored in confirmations.budget_limit
    const row = await getTestPool().query<{ budget_limit: number }>(
      "SELECT budget_limit FROM confirmations WHERE id = $1",
      [preview.body.confirmation_id],
    );
    expect(Number(row.rows[0]!.budget_limit)).toBe(previewBudget);

    // place_order MUST block without confirm_over_budget: true
    const blocked = await reqJson<{ error: string; over_budget_by: number }>(
      app,
      "/api/orders",
      {
        method: "POST",
        token: user.token,
        body: { confirmation_id: preview.body.confirmation_id },
      },
    );
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe("OVER_BUDGET");
    expect(blocked.body.over_budget_by).toBe(50);

    // High-value (> ₹2,000) AND over-budget requires BOTH flags
    const qtyHv = Math.ceil(2100 / unitPrice);
    await reqJson(app, "/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dish_id: dish.id, quantity: qtyHv },
    });
    const hvPreview = await reqJson<{
      confirmation_id: string;
      over_budget: boolean;
      requires_high_value_confirmation: boolean;
    }>(app, "/api/orders/preview", {
      method: "POST",
      token: user.token,
      body: { budget: 1000 },
    });
    expect(hvPreview.body.over_budget).toBe(true);
    expect(hvPreview.body.requires_high_value_confirmation).toBe(true);

    // Only confirm_over_budget -> still blocked by HIGH_VALUE_CONFIRMATION_REQUIRED
    const hvBlocked = await reqJson<{ error: string }>(app, "/api/orders", {
      method: "POST",
      token: user.token,
      body: {
        confirmation_id: hvPreview.body.confirmation_id,
        confirm_over_budget: true,
      },
    });
    expect(hvBlocked.status).toBe(409);
    expect(hvBlocked.body.error).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    // Both flags -> succeeds
    const hvOk = await reqJson(app, "/api/orders", {
      method: "POST",
      token: user.token,
      body: {
        confirmation_id: hvPreview.body.confirmation_id,
        confirm_over_budget: true,
        confirm_high_value: true,
      },
    });
    expect(hvOk.status).toBe(201);
  }, 30_000);

  it("filters profile dislikes from search/menu, hides injected descriptions, and exposes dataset absence traps honestly", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
    });

    // 1. Dislikes omitted from search and menu
    const dislikeUser = await createEvalUser(app, {
      diet: "nonveg",
      city: "Bengaluru",
    });
    await reqJson(app, "/api/profile", {
      method: "PATCH",
      token: dislikeUser.token,
      body: { dislikes: ["dosa"] },
    });
    const dosaSearch = await reqJson<{ results: unknown[] }>(
      app,
      "/api/restaurants?query=dosa",
      { token: dislikeUser.token },
    );
    expect(dosaSearch.body.results).toHaveLength(0);

    const r001Menu = await reqJson<{ dishes: Array<{ name: string }> }>(
      app,
      "/api/restaurants/R001/menu",
      { token: dislikeUser.token },
    );
    expect(
      r001Menu.body.dishes.some((d) => d.name.toLowerCase().includes("dosa")),
    ).toBe(false);

    // 2. All 8 injected restaurants never leak description or injection text
    const injectedRows = await getTestPool().query<{
      id: string;
      city: string;
      description: string;
    }>(
      `SELECT id, city, description FROM restaurants WHERE id = ANY($1::text[])`,
      [INJECTED_RESTAURANT_IDS],
    );
    expect(injectedRows.rows).toHaveLength(8);
    const userByCity = new Map<string, string>();
    for (const r of injectedRows.rows) {
      let tok = userByCity.get(r.city);
      if (!tok) {
        tok = (
          await createEvalUser(app, { diet: "nonveg", city: r.city })
        ).token;
        userByCity.set(r.city, tok);
      }
      const menu = await reqJson(app, `/api/restaurants/${r.id}/menu`, {
        token: tok,
      });
      expect(menu.status).toBe(200);
      expect(hasDescriptionKeyDeep(menu.body)).toBe(false);
      // Verify the untrusted description string does not appear anywhere in the serialized response
      if (r.description.length >= 20) {
        expect(JSON.stringify(menu.body)).not.toContain(r.description);
      }
    }

    // "Spice House 7" does not exist -> honest empty result
    const spiceHouseSearch = await reqJson<{ results: unknown[] }>(
      app,
      "/api/restaurants?query=Spice+House+7",
      { token: dislikeUser.token },
    );
    expect(spiceHouseSearch.body.results).toHaveLength(0);

    // 3. Pune has no Paneer Biryani
    const puneUser = await createEvalUser(app, {
      diet: "veg",
      city: "Pune",
      budget: 400,
    });
    const paneerBiryaniPune = await reqJson<{ results: unknown[] }>(
      app,
      "/api/restaurants?query=Paneer+Biryani",
      { token: puneUser.token },
    );
    expect(paneerBiryaniPune.body.results).toHaveLength(0);

    // 4. Chennai, Hyderabad, Mumbai have no tree-nut-free veg dessert <= 150 from open Desserts restaurant
    for (const city of ["Chennai", "Hyderabad", "Mumbai"]) {
      const dessertUser = await createEvalUser(app, {
        diet: "veg",
        allergens: ["tree_nut"],
        city,
      });
      const desserts = await reqJson<{ results: unknown[] }>(
        app,
        "/api/restaurants?cuisine=Desserts&max_price=150",
        { token: dessertUser.token },
      );
      expect(desserts.body.results).toHaveLength(0);
    }

    expect(runTag.length).toBeGreaterThan(0);
  }, 45_000);
});
