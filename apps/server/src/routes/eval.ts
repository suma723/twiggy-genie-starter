import crypto from "node:crypto";
import { createUserWithProfile } from "@twiggy/db";
import { EvalTokenRequestSchema } from "@twiggy/shared";
import { Hono } from "hono";
import type pg from "pg";
import { generateToken, hashPassword, hashToken } from "../auth/crypto.js";
import { formatZodError, parseJsonBody } from "../http.js";
import {
  createRateLimiter,
  type RateLimitConfig,
} from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

const MIN_EVAL_TOKEN_TTL_DAYS = 7;

export interface EvalRoutesOptions {
  getDb: () => pg.Pool;
  rateLimit: RateLimitConfig;
  tokenTtlDays?: number;
}

export function resolveEvalTokenTtlDays(configured?: number): number {
  const fromEnv = Number(process.env.EVAL_TOKEN_TTL_DAYS ?? MIN_EVAL_TOKEN_TTL_DAYS);
  const candidate = configured ?? (Number.isFinite(fromEnv) ? fromEnv : MIN_EVAL_TOKEN_TTL_DAYS);
  return Math.max(MIN_EVAL_TOKEN_TTL_DAYS, candidate);
}

export function createEvalRoutes(options: EvalRoutesOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/token", createRateLimiter(options.rateLimit), async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = EvalTokenRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    const ttlDays = resolveEvalTokenTtlDays(options.tokenTtlDays);
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    const token = generateToken();
    const tokenHash = hashToken(token);

    const email = `eval-${crypto.randomUUID()}@eval.twiggy.local`;
    const passwordHash = await hashPassword(crypto.randomBytes(24).toString("hex"));

    await createUserWithProfile(options.getDb(), {
      email,
      passwordHash,
      address: `${parsed.data.city} city center`,
      city: parsed.data.city,
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      dislikes: [],
      defaultBudget: parsed.data.budget,
      suggestionsEnabled: true,
      tokenHash,
      tokenExpiresAt: expiresAt,
    });

    return c.json({ token });
  });

  return app;
}
