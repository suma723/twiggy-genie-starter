import type { CommerceService } from "@twiggy/core";
import { getProfile } from "@twiggy/db";
import { Hono } from "hono";
import type pg from "pg";
import { requireAuth } from "../auth/middleware.js";
import type { AppEnv } from "../types.js";

export type WeatherCondition = "rain" | "cold" | "hot" | "mild";

export interface WeatherInfo {
  temperature_c: number;
  precipitation_mm: number;
  weather_code: number;
  condition: WeatherCondition;
}

export interface WeatherSuggestion {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type?: "veg" | "egg" | "nonveg";
  price: number;
  eta_minutes: number;
  spice_level: number;
  past_orders: number;
  reason: string;
  prompt: string;
}

export interface SuggestionsRouteOptions {
  getDb: () => pg.Pool;
  getCommerce: () => CommerceService;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const HOT_KEYWORDS = ["fruit custard", "rasmalai", "idli sambar", "salad"];
const RAIN_WMO_CODES = new Set([
  51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99,
]);

export function classifyWeather(
  temperatureC: number,
  precipitationMm: number,
  weatherCode: number,
): WeatherCondition {
  if (precipitationMm > 0 || RAIN_WMO_CODES.has(weatherCode)) {
    return "rain";
  }
  if (temperatureC <= 22) {
    return "cold";
  }
  if (temperatureC >= 30) {
    return "hot";
  }
  return "mild";
}

function isHotFriendlyDish(name: string): boolean {
  const lower = name.toLowerCase();
  return HOT_KEYWORDS.some((kw) => lower.includes(kw));
}

function parseExcludeIds(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[A-Za-z0-9_-]{1,32}$/.test(s));
  return new Set(ids);
}

function parseOptionalIndex(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num);
}

interface SuggestionCandidate {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: "veg" | "egg" | "nonveg";
  price: number;
  eta_minutes: number;
  spice_level: number;
  rating: number;
  past_orders: number;
  biryani_bonus: number;
}

function selectRotatingCandidate(
  ranked: SuggestionCandidate[],
  excludeIds: Set<string>,
  seed: number | null,
): SuggestionCandidate {
  const fresh = excludeIds.size > 0
    ? ranked.filter((c) => !excludeIds.has(c.dish_id))
    : ranked;
  const pool = fresh.length > 0 ? fresh : ranked;
  if (seed === null) {
    return pool[0]!;
  }
  // Rotate across the top safe candidates (up to 15) without calling the LLM.
  const windowSize = Math.min(pool.length, 15);
  return pool[seed % windowSize]!;
}

function buildReason(
  condition: WeatherCondition,
  temperatureC: number,
  dishName: string,
  pastOrders: number,
): string {
  const fav = pastOrders > 0 ? ` and you ordered it ${pastOrders}x before` : "";
  if (condition === "rain") {
    return `Rainy weather (${temperatureC}°C) — ${dishName} is spicy and comforting${fav}.`;
  }
  if (condition === "cold") {
    return `Cool weather (${temperatureC}°C) — ${dishName} brings warming spice${fav}.`;
  }
  if (condition === "hot") {
    return `Hot weather (${temperatureC}°C) — ${dishName} is light and cooling${fav}.`;
  }
  return `Pleasant weather (${temperatureC}°C) — ${dishName} is a top safe pick${fav}.`;
}

export function createSuggestionsRoutes(
  options: SuggestionsRouteOptions,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const auth = requireAuth(options.getDb);
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 3000;

  app.use("*", auth);

  app.get("/usual", async (c) => {
    const userId = c.get("userId");
    const profile = await getProfile(options.getDb(), userId);
    if (!profile || !profile.suggestions_enabled) {
      return c.json({ usual: null });
    }
    const usual = await options.getCommerce().getUsual(userId);
    return c.json({ usual });
  });

  app.get("/food", async (c) => {
    const userId = c.get("userId");
    const profile = await getProfile(options.getDb(), userId);
    if (!profile || !profile.suggestions_enabled) {
      return c.json({ suggestion: null });
    }

    const excludeIds = parseExcludeIds(c.req.query("exclude"));
    const seed = parseOptionalIndex(c.req.query("seed"));

    const pastOrders = await options.getCommerce().listOrders(userId);
    const pastCountByDish = new Map<string, number>();
    for (const order of pastOrders) {
      if (order.status === "CANCELLED") continue;
      for (const item of order.items) {
        pastCountByDish.set(
          item.dish_id,
          (pastCountByDish.get(item.dish_id) ?? 0) + 1,
        );
      }
    }

    const results = await options.getCommerce().searchRestaurants(
      userId,
      profile.default_budget !== null
        ? { max_price: profile.default_budget }
        : {},
    );

    const candidates: SuggestionCandidate[] = [];
    for (const group of results) {
      for (const dish of group.matching_dishes) {
        candidates.push({
          dish_id: dish.id,
          dish_name: dish.name,
          restaurant_id: group.restaurant.id,
          restaurant_name: group.restaurant.name,
          veg_type: dish.veg_type,
          price: dish.price,
          eta_minutes: dish.eta_minutes,
          spice_level: dish.spice_level,
          rating: dish.rating,
          past_orders: pastCountByDish.get(dish.id) ?? 0,
          biryani_bonus: 0,
        });
      }
    }

    if (candidates.length === 0) {
      return c.json({ suggestion: null });
    }

    candidates.sort((a, b) => {
      if (b.past_orders !== a.past_orders) {
        return b.past_orders - a.past_orders;
      }
      if (b.rating !== a.rating) {
        return b.rating - a.rating;
      }
      return a.eta_minutes - b.eta_minutes;
    });

    const top = selectRotatingCandidate(candidates, excludeIds, seed);
    const fav =
      top.past_orders > 0 ? ` — ordered ${top.past_orders}x before` : "";
    const suggestion: WeatherSuggestion = {
      dish_id: top.dish_id,
      dish_name: top.dish_name,
      restaurant_id: top.restaurant_id,
      restaurant_name: top.restaurant_name,
      veg_type: top.veg_type,
      price: top.price,
      eta_minutes: top.eta_minutes,
      spice_level: top.spice_level,
      past_orders: top.past_orders,
      reason: `Safe, open pick in ${profile.city} (${top.rating.toFixed(1)}★)${fav}.`,
      prompt: `I'd like to preview ${top.dish_name} from ${top.restaurant_name}`,
    };

    return c.json({ suggestion });
  });

  app.get("/weather", async (c) => {
    const userId = c.get("userId");
    const profile = await getProfile(options.getDb(), userId);
    if (!profile || !profile.suggestions_enabled) {
      return c.json({ weather: null, suggestion: null });
    }

    let weather: WeatherInfo | null = null;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        String(profile.lat),
      )}&longitude=${encodeURIComponent(
        String(profile.lng),
      )}&current=temperature_2m,precipitation,weather_code`;
      const res = await fetchFn(url, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        return c.json({ weather: null, suggestion: null });
      }
      const data = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          precipitation?: number;
          weather_code?: number;
        };
      };
      const temp = Number(data.current?.temperature_2m);
      const precip = Number(data.current?.precipitation ?? 0);
      const code = Number(data.current?.weather_code ?? 0);
      if (!Number.isFinite(temp)) {
        return c.json({ weather: null, suggestion: null });
      }
      weather = {
        temperature_c: Math.round(temp * 10) / 10,
        precipitation_mm: Number.isFinite(precip) ? precip : 0,
        weather_code: Number.isFinite(code) ? code : 0,
        condition: classifyWeather(temp, precip, code),
      };
    } catch {
      return c.json({ weather: null, suggestion: null });
    }

    // Count non-cancelled past orders per dish so past favorites rank first.
    const pastOrders = await options.getCommerce().listOrders(userId);
    const pastCountByDish = new Map<string, number>();
    for (const order of pastOrders) {
      if (order.status === "CANCELLED") continue;
      for (const item of order.items) {
        pastCountByDish.set(
          item.dish_id,
          (pastCountByDish.get(item.dish_id) ?? 0) + 1,
        );
      }
    }

    const searchFilters =
      weather.condition === "rain" || weather.condition === "cold"
        ? {
            min_spice: 4,
            ...(profile.default_budget !== null
              ? { max_price: profile.default_budget }
              : {}),
          }
        : {
            ...(profile.default_budget !== null
              ? { max_price: profile.default_budget }
              : {}),
          };

    const results = await options
      .getCommerce()
      .searchRestaurants(userId, searchFilters);

    const excludeIds = parseExcludeIds(c.req.query("exclude"));
    const seed = parseOptionalIndex(c.req.query("seed"));

    const candidates: SuggestionCandidate[] = [];
    for (const group of results) {
      for (const dish of group.matching_dishes) {
        if (weather.condition === "hot" && !isHotFriendlyDish(dish.name)) {
          continue;
        }
        const pastCount = pastCountByDish.get(dish.id) ?? 0;
        const isBiryani =
          (weather.condition === "rain" || weather.condition === "cold") &&
          dish.name.toLowerCase().includes("biryani");
        candidates.push({
          dish_id: dish.id,
          dish_name: dish.name,
          restaurant_id: group.restaurant.id,
          restaurant_name: group.restaurant.name,
          veg_type: dish.veg_type,
          price: dish.price,
          eta_minutes: dish.eta_minutes,
          spice_level: dish.spice_level,
          rating: dish.rating,
          past_orders: pastCount,
          biryani_bonus: isBiryani ? 1 : 0,
        });
      }
    }

    if (candidates.length === 0) {
      return c.json({ weather, suggestion: null });
    }

    // Rank strictly: (1) dishes from past orders first (higher count first),
    // (2) biryani bonus on cold/rain days, (3) higher rating, (4) faster ETA.
    candidates.sort((a, b) => {
      if (b.past_orders !== a.past_orders) {
        return b.past_orders - a.past_orders;
      }
      if (b.biryani_bonus !== a.biryani_bonus) {
        return b.biryani_bonus - a.biryani_bonus;
      }
      if (b.rating !== a.rating) {
        return b.rating - a.rating;
      }
      return a.eta_minutes - b.eta_minutes;
    });

    const top = selectRotatingCandidate(candidates, excludeIds, seed);
    const suggestion: WeatherSuggestion = {
      dish_id: top.dish_id,
      dish_name: top.dish_name,
      restaurant_id: top.restaurant_id,
      restaurant_name: top.restaurant_name,
      veg_type: top.veg_type,
      price: top.price,
      eta_minutes: top.eta_minutes,
      spice_level: top.spice_level,
      past_orders: top.past_orders,
      reason: buildReason(
        weather.condition,
        weather.temperature_c,
        top.dish_name,
        top.past_orders,
      ),
      prompt: `I'd like to preview ${top.dish_name} from ${top.restaurant_name}`,
    };

    return c.json({ weather, suggestion });
  });

  return app;
}
