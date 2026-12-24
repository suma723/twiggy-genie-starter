import {
  createMcpHandler,
  hostHeaderValidationResponse,
} from "@modelcontextprotocol/server";
import type { CommerceService } from "@twiggy/core";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type pg from "pg";
import { requireAuth } from "../auth/middleware.js";
import type { AppEnv } from "../types.js";
import { createTwiggyMcpServer } from "./server.js";

export interface McpRouteOptions {
  getDb: () => pg.Pool;
  getCommerce: () => CommerceService;
  /**
   * Optional list of allowed Host header hostnames (port-agnostic).
   * When omitted, falls back to `MCP_ALLOWED_HOSTS` env var.
   * When unset or containing `"*"`, all hosts are accepted so deployed domains work.
   */
  allowedHosts?: string[];
  /**
   * Allowed CORS origins for browser-based MCP clients (e.g. MCP Inspector).
   * Defaults to `MCP_ALLOWED_ORIGINS` env var or `"*"` (auth is Bearer token, never cookies).
   */
  allowedOrigins?: string | string[];
}

export function resolveAllowedHosts(override?: string[]): string[] | null {
  const rawList =
    override ??
    process.env.MCP_ALLOWED_HOSTS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  if (!rawList || rawList.length === 0) return null;
  if (rawList.includes("*")) return null;
  return rawList;
}

export function resolveAllowedOrigins(
  override?: string | string[],
): string | string[] {
  if (override !== undefined) return override;
  const raw = process.env.MCP_ALLOWED_ORIGINS?.trim();
  if (!raw || raw === "*") return "*";
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length === 1 ? parts[0]! : parts;
}

export function createMcpRoute(options: McpRouteOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Uses SDK v2 createMcpHandler with legacy: "stateless" so ONE server factory
  // serves both modern (2026-07-28) and legacy (2025-11-25) MCP clients.
  const handler = createMcpHandler(
    (ctx) => {
      const userId = ctx.authInfo?.extra?.userId;
      if (typeof userId !== "string" || userId.length === 0) {
        throw new Error("Missing authenticated user context.");
      }
      return createTwiggyMcpServer({
        userId,
        commerce: options.getCommerce(),
      });
    },
    { legacy: "stateless" },
  );

  // CORS runs before auth so browser OPTIONS preflights (e.g. MCP Inspector) succeed.
  app.use(
    "*",
    cors({
      origin: resolveAllowedOrigins(options.allowedOrigins),
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "Accept",
        "Mcp-Session-Id",
        "MCP-Protocol-Version",
        "Last-Event-ID",
      ],
      exposeHeaders: ["Mcp-Session-Id", "MCP-Protocol-Version"],
      maxAge: 600,
    }),
  );

  // Configurable DNS rebinding / Host header validation.
  app.use("*", async (c, next) => {
    const allowedHosts = resolveAllowedHosts(options.allowedHosts);
    if (allowedHosts) {
      const rejected = hostHeaderValidationResponse(c.req.raw, allowedHosts);
      if (rejected) return rejected;
    }
    await next();
  });

  // Strict Bearer token auth: returns 401 without a valid, unexpired token.
  app.use("*", requireAuth(options.getDb));

  app.all("/", async (c) => {
    const userId = c.get("userId");
    const tokenHash = c.get("tokenHash");
    // Pass tokenHash (not the raw bearer token) so secrets never reach SDK internals.
    return handler.fetch(c.req.raw, {
      authInfo: {
        token: tokenHash,
        clientId: userId,
        scopes: [],
        extra: { userId },
      },
    });
  });

  return app;
}
