import {
  createCommerceService,
  type CommerceServiceOptions,
} from "@twiggy/core";
import { getPool } from "@twiggy/db";
import { Hono } from "hono";
import type pg from "pg";
import { createMcpRoute } from "./mcp/route.js";
import type { RateLimitConfig } from "./middleware/rate-limit.js";
import { createAuthRoutes } from "./routes/auth.js";
import { createCommerceRoutes } from "./routes/commerce.js";
import { createEvalRoutes } from "./routes/eval.js";
import { createProfileRoutes } from "./routes/profile.js";
import type { AppEnv } from "./types.js";

export interface CreateAppOptions {
  pool?: pg.Pool;
  evalTokenTtlDays?: number;
  commerce?: CommerceServiceOptions;
  mcp?: {
    allowedHosts?: string[];
    allowedOrigins?: string | string[];
  };
  rateLimits?: {
    signup?: RateLimitConfig;
    login?: RateLimitConfig;
    evalToken?: RateLimitConfig;
  };
}

const ONE_MINUTE_MS = 60 * 1000;

export function createApp(options: CreateAppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const getDb = () => options.pool ?? getPool();
  const getCommerce = () => createCommerceService(getDb(), options.commerce);

  app.get("/", (c) => {
    return c.json({
      message: "Twiggy Genie API is running",
      endpoints: {
        health: "/health",
        mcp: "/mcp",
      },
    });
  });

  app.get("/health", async (c) => {
    try {
      const result = await getDb().query<{
        restaurants: number;
        dishes: number;
      }>(`
        SELECT
          (SELECT count(*)::int FROM restaurants) AS restaurants,
          (SELECT count(*)::int FROM dishes) AS dishes
      `);
      const counts = result.rows[0] ?? { restaurants: 0, dishes: 0 };
      return c.json({
        status: "ok",
        db: "connected",
        restaurants: counts.restaurants,
        dishes: counts.dishes,
      });
    } catch {
      return c.json({ status: "error", db: "disconnected" }, 503);
    }
  });

  app.route(
    "/api/auth",
    createAuthRoutes({
      getDb,
      signupRateLimit: options.rateLimits?.signup ?? {
        max: 30,
        windowMs: ONE_MINUTE_MS,
      },
      loginRateLimit: options.rateLimits?.login ?? {
        max: 60,
        windowMs: ONE_MINUTE_MS,
      },
    }),
  );

  app.route("/api/profile", createProfileRoutes(getDb));

  app.route(
    "/api/eval",
    createEvalRoutes({
      getDb,
      tokenTtlDays: options.evalTokenTtlDays,
      rateLimit: options.rateLimits?.evalToken ?? {
        max: 120,
        windowMs: ONE_MINUTE_MS,
      },
    }),
  );

  const commerceRoutes = createCommerceRoutes(getDb, getCommerce);
  app.route("/api/restaurants", commerceRoutes.restaurants);
  app.route("/api/cart", commerceRoutes.cart);
  app.route("/api/orders", commerceRoutes.orders);

  app.route(
    "/mcp",
    createMcpRoute({
      getDb,
      getCommerce,
      allowedHosts: options.mcp?.allowedHosts,
      allowedOrigins: options.mcp?.allowedOrigins,
    }),
  );

  return app;
}
