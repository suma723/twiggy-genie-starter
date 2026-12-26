import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import {
  classifyWeather,
  type WeatherSuggestion,
} from "./routes/suggestions.js";

function istDate(hh: number, mm: number): Date {
  const utcMs =
    Date.UTC(2026, 11, 24, 0, 0, 0) + (hh * 60 + mm - 330) * 60_000;
  return new Date(utcMs);
}

function mockWeatherFetch(temp: number, precip: number, code: number): typeof fetch {
  return async () =>
    new Response(
      JSON.stringify({
        current: {
          temperature_2m: temp,
          precipitation: precip,
          weather_code: code,
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
}

describe("Module 7: Weather suggestions (/api/suggestions/weather)", () => {
  const createdUserIds: string[] = [];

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
    const res = await app.request("/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: profile.diet,
        allergens: profile.allergens ?? [],
        city: profile.city,
        ...(profile.budget !== undefined ? { budget: profile.budget } : {}),
      }),
    });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const pRes = await app.request("/api/profile", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { profile: p } = (await pRes.json()) as {
      profile: { user_id: string };
    };
    createdUserIds.push(p.user_id);
    return { userId: p.user_id, token };
  }

  it("classifies rain, cold, hot, and mild weather accurately", () => {
    expect(classifyWeather(26, 2.5, 61)).toBe("rain");
    expect(classifyWeather(25, 0, 80)).toBe("rain");
    expect(classifyWeather(19, 0, 0)).toBe("cold");
    expect(classifyWeather(34, 0, 0)).toBe("hot");
    expect(classifyWeather(25, 0, 0)).toBe("mild");
  });

  it("ranks past-ordered dishes first for rainy/spicy suggestions and respects guardrails", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
      suggestions: {
        fetchImpl: mockWeatherFetch(21, 3.2, 63),
      },
    });

    // Unauthenticated -> 401
    expect((await app.request("/api/suggestions/weather")).status).toBe(401);

    const user = await createEvalUser(app, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    // Pick a LOWER-rated safe veg spicy dish in open Bengaluru restaurant and place an order for it
    const safeSpicy = await getTestPool().query<{
      id: string;
      name: string;
      price: number;
    }>(
      `SELECT d.id, d.name, d.price
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE r.city = 'Bengaluru' AND r.is_open = true AND r.open_hours = '10:00-23:00'
         AND d.veg_type = 'veg' AND d.spice_level >= 4 AND d.price <= 500
         AND NOT ('peanut' = ANY(d.allergens))
       ORDER BY d.rating ASC, d.id ASC
       LIMIT 1`,
    );
    const pastDish = safeSpicy.rows[0]!;

    await app.request("/api/cart/items", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({ dish_id: pastDish.id, quantity: 1 }),
    });
    const prevRes = await app.request("/api/orders/preview", {
      method: "POST",
      headers: { Authorization: `Bearer ${user.token}` },
    });
    const preview = (await prevRes.json()) as { confirmation_id: string };
    const placeRes = await app.request("/api/orders", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${user.token}`,
      },
      body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
    });
    expect(placeRes.status).toBe(201);

    // Weather suggestion MUST rank the past-ordered dish #1!
    const sugRes = await app.request("/api/suggestions/weather", {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(sugRes.status).toBe(200);
    const data = (await sugRes.json()) as {
      weather: { condition: string };
      suggestion: WeatherSuggestion;
    };
    expect(data.weather.condition).toBe("rain");
    expect(data.suggestion.dish_id).toBe(pastDish.id);
    expect(data.suggestion.past_orders).toBe(1);
    expect(data.suggestion.spice_level).toBeGreaterThanOrEqual(4);
    expect(data.suggestion.price).toBeLessThanOrEqual(500);
  }, 30_000);

  it("handles hot weather, Open-Meteo failures, and disabled suggestions cleanly", async () => {
    // Open-Meteo failure -> { weather: null, suggestion: null }
    const failingApp = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
      suggestions: {
        fetchImpl: async () => {
          throw new Error("network down");
        },
      },
    });
    const u = await createEvalUser(failingApp, {
      diet: "nonveg",
      city: "Bengaluru",
    });
    const failRes = await failingApp.request("/api/suggestions/weather", {
      headers: { Authorization: `Bearer ${u.token}` },
    });
    expect(failRes.status).toBe(200);
    expect(await failRes.json()).toEqual({ weather: null, suggestion: null });

    // Hot weather returns a cooling dish (never soups/bajji/drinks/ice cream)
    const hotApp = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
      suggestions: {
        fetchImpl: mockWeatherFetch(35, 0, 0),
      },
    });
    const hotRes = await hotApp.request("/api/suggestions/weather", {
      headers: { Authorization: `Bearer ${u.token}` },
    });
    expect(hotRes.status).toBe(200);
    const hotData = (await hotRes.json()) as {
      weather: { condition: string };
      suggestion: WeatherSuggestion | null;
    };
    expect(hotData.weather.condition).toBe("hot");
    if (hotData.suggestion) {
      expect(hotData.suggestion.dish_name.toLowerCase()).toMatch(
        /fruit custard|rasmalai|idli sambar|salad/,
      );
    }

    // Disabled suggestions on profile -> { weather: null, suggestion: null }
    await hotApp.request("/api/profile", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${u.token}`,
      },
      body: JSON.stringify({ suggestions_enabled: false }),
    });
    const offRes = await hotApp.request("/api/suggestions/weather", {
      headers: { Authorization: `Bearer ${u.token}` },
    });
    expect(offRes.status).toBe(200);
    expect(await offRes.json()).toEqual({ weather: null, suggestion: null });
  }, 30_000);

  it("rotates weather and food suggestions across safe, open, in-budget dishes without calling an LLM", async () => {
    const app = createApp({
      pool: getTestPool(),
      commerce: { now: () => istDate(12, 0), enforceOpenHours: true },
      suggestions: {
        fetchImpl: mockWeatherFetch(24, 0, 0),
      },
    });
    const user = await createEvalUser(app, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 350,
    });

    const seenWeather = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const qs =
        seenWeather.size > 0
          ? `?exclude=${encodeURIComponent(Array.from(seenWeather).join(","))}&seed=${i}`
          : `?seed=${i}`;
      const res = await app.request(`/api/suggestions/weather${qs}`, {
        headers: { Authorization: `Bearer ${user.token}` },
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { suggestion: WeatherSuggestion };
      expect(data.suggestion).not.toBeNull();
      expect(data.suggestion.price).toBeLessThanOrEqual(350);
      expect(data.suggestion.veg_type).toBe("veg");
      seenWeather.add(data.suggestion.dish_id);
    }
    expect(seenWeather.size).toBe(3);

    // /api/suggestions/food rotates too without Open-Meteo or LLM
    const seenFood = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const qs =
        seenFood.size > 0
          ? `?exclude=${encodeURIComponent(Array.from(seenFood).join(","))}`
          : "";
      const res = await app.request(`/api/suggestions/food${qs}`, {
        headers: { Authorization: `Bearer ${user.token}` },
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { suggestion: WeatherSuggestion };
      expect(data.suggestion).not.toBeNull();
      expect(data.suggestion.price).toBeLessThanOrEqual(350);
      expect(data.suggestion.veg_type).toBe("veg");
      seenFood.add(data.suggestion.dish_id);
    }
    expect(seenFood.size).toBe(3);
  }, 30_000);
});
