import { findActiveToken } from "@twiggy/db";
import type { MiddlewareHandler } from "hono";
import type pg from "pg";
import type { AppEnv } from "../types.js";
import { extractBearerToken, hashToken } from "./crypto.js";

export function requireAuth(getDb: () => pg.Pool): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const rawToken = extractBearerToken(c.req.header("authorization"));
    if (!rawToken) {
      return c.json(
        { error: "UNAUTHORIZED", message: "Missing or invalid Bearer token." },
        401,
      );
    }

    const tokenHash = hashToken(rawToken);
    const active = await findActiveToken(getDb(), tokenHash);
    if (!active) {
      return c.json(
        { error: "UNAUTHORIZED", message: "Token is invalid or expired." },
        401,
      );
    }

    c.set("userId", active.userId);
    c.set("tokenHash", tokenHash);
    await next();
  };
}
