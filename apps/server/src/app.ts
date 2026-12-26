import {
  createCommerceService,
  type CommerceServiceOptions,
} from "@twiggy/core";
import { getPool } from "@twiggy/db";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type pg from "pg";
import type { LanguageModel } from "ai";
import type { MxCheckResult } from "./auth/email-mx.js";
import { createChatRoutes } from "./genie/route.js";
import { createMcpRoute } from "./mcp/route.js";
import type { RateLimitConfig } from "./middleware/rate-limit.js";
import { createAuthRoutes } from "./routes/auth.js";
import { createCommerceRoutes } from "./routes/commerce.js";
import { createEvalRoutes } from "./routes/eval.js";
import { createProfileRoutes } from "./routes/profile.js";
import { createSuggestionsRoutes } from "./routes/suggestions.js";
import type { AppEnv } from "./types.js";

export interface CreateAppOptions {
  pool?: pg.Pool;
  evalTokenTtlDays?: number;
  commerce?: CommerceServiceOptions;
  mcp?: {
    allowedHosts?: string[];
    allowedOrigins?: string | string[];
  };
  genie?: {
    mcpUrl?: string;
    modelName?: string;
    fallbackModelName?: string | null;
    chatTimeoutMs?: number;
    modelFactory?: (modelName: string) => LanguageModel;
    onModelToolsPrepared?: (toolNames: string[]) => void;
    webAllowedOrigins?: string | string[];
  };
  suggestions?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  };
  orderStream?: {
    pollIntervalMs?: number;
    maxDurationMs?: number;
  };
  rateLimits?: {
    signup?: RateLimitConfig;
    login?: RateLimitConfig;
    evalToken?: RateLimitConfig;
  };
  checkEmailMx?: (email: string) => Promise<MxCheckResult>;
}

const ONE_MINUTE_MS = 60 * 1000;

function resolveWebAllowedOrigins(
  override?: string | string[],
): string | string[] {
  if (override !== undefined) return override;
  const raw = process.env.WEB_ALLOWED_ORIGINS?.trim();
  if (!raw || raw === "*") return "*";
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length === 1 ? parts[0]! : parts;
}

function resolveInternalMcpUrl(override?: string): string {
  if (override && override.trim().length > 0) return override.trim();
  const envUrl = process.env.MCP_INTERNAL_URL?.trim();
  if (envUrl) return envUrl;
  const port = Number(process.env.PORT ?? 3001);
  return `http://127.0.0.1:${port}/mcp`;
}

export function createApp(options: CreateAppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const getDb = () => options.pool ?? getPool();
  const getCommerce = () => createCommerceService(getDb(), options.commerce);

  app.use(
    "/api/*",
    cors({
      origin: resolveWebAllowedOrigins(options.genie?.webAllowedOrigins),
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type", "Accept"],
      maxAge: 600,
    }),
  );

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
      checkEmailMx: options.checkEmailMx,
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

  const commerceRoutes = createCommerceRoutes(getDb, getCommerce, {
    orderStream: options.orderStream,
  });
  app.route("/api/restaurants", commerceRoutes.restaurants);
  app.route("/api/cart", commerceRoutes.cart);
  app.route("/api/orders", commerceRoutes.orders);

  app.route(
    "/api/suggestions",
    createSuggestionsRoutes({
      getDb,
      getCommerce,
      fetchImpl: options.suggestions?.fetchImpl,
      timeoutMs: options.suggestions?.timeoutMs,
    }),
  );

  app.route(
    "/api/chat",
    createChatRoutes({
      getDb,
      getGenieOptions: () => ({
        pool: getDb(),
        commerce: getCommerce(),
        mcpUrl: resolveInternalMcpUrl(options.genie?.mcpUrl),
        modelName: options.genie?.modelName,
        fallbackModelName: options.genie?.fallbackModelName,
        chatTimeoutMs: options.genie?.chatTimeoutMs,
        now: options.commerce?.now,
        modelFactory: options.genie?.modelFactory,
        onModelToolsPrepared: options.genie?.onModelToolsPrepared,
      }),
    }),
  );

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
