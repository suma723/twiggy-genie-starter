import {
  createApiToken,
  createUserWithProfile,
  deleteTokenByHash,
  deleteUserToken,
  findUserByEmail,
  getProfile,
  listUserTokens,
} from "@twiggy/db";
import {
  CreateTokenRequestSchema,
  dietFromFoodTypes,
  isPointWithinCity,
  LoginRequestSchema,
  SignupRequestSchema,
  suggestEmailTypo,
} from "@twiggy/shared";
import { Hono } from "hono";
import type pg from "pg";
import { z } from "zod";
import {
  generateToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../auth/crypto.js";
import { checkEmailDomainMx, type MxCheckResult } from "../auth/email-mx.js";
import { requireAuth } from "../auth/middleware.js";
import { formatZodError, parseJsonBody } from "../http.js";
import {
  createRateLimiter,
  type RateLimitConfig,
} from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

const DEFAULT_TOKEN_TTL_DAYS = 30;
const UuidSchema = z.string().uuid();

export interface AuthRoutesOptions {
  getDb: () => pg.Pool;
  signupRateLimit: RateLimitConfig;
  loginRateLimit: RateLimitConfig;
  checkEmailMx?: (email: string) => Promise<MxCheckResult>;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "23505"
  );
}

export function createAuthRoutes(options: AuthRoutesOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const auth = requireAuth(options.getDb);

  app.post(
    "/signup",
    createRateLimiter(options.signupRateLimit),
    async (c) => {
      const parsedBody = await parseJsonBody(c);
      if (!parsedBody.ok) return parsedBody.response;

      const parsed = SignupRequestSchema.safeParse(parsedBody.data);
      if (!parsed.success) return formatZodError(c, parsed.error);

      const mxChecker = options.checkEmailMx ?? checkEmailDomainMx;
      const mxResult = await mxChecker(parsed.data.email);
      if (!mxResult.ok) {
        const suggestion = suggestEmailTypo(parsed.data.email);
        return c.json(
          {
            error: "INVALID_EMAIL_DOMAIN",
            message: suggestion
              ? `That email domain cannot receive mail. Did you mean ${suggestion}?`
              : "That email domain cannot receive mail. Please check for typos and try again.",
            ...(suggestion ? { suggestion } : {}),
          },
          400,
        );
      }

      if (
        parsed.data.lat !== undefined &&
        parsed.data.lng !== undefined &&
        !isPointWithinCity(parsed.data.city, parsed.data.lat, parsed.data.lng)
      ) {
        return c.json(
          {
            error: "LOCATION_OUTSIDE_CITY",
            message: `Selected delivery pin is outside ${parsed.data.city}. Please pick a location inside ${parsed.data.city}.`,
          },
          400,
        );
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const token = generateToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(
        Date.now() + DEFAULT_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      );

      const hasFoodTypes =
        parsed.data.food_types !== undefined && parsed.data.food_types !== null;
      const effectiveDiet = hasFoodTypes
        ? dietFromFoodTypes(parsed.data.food_types!)
        : parsed.data.diet;

      try {
        const created = await createUserWithProfile(options.getDb(), {
          email: parsed.data.email,
          passwordHash,
          address: parsed.data.address,
          city: parsed.data.city,
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          diet: effectiveDiet,
          foodTypes: hasFoodTypes ? parsed.data.food_types : null,
          allergens: parsed.data.allergens,
          dislikes: parsed.data.dislikes,
          defaultBudget: parsed.data.default_budget,
          suggestionsEnabled: parsed.data.suggestions_enabled,
          tokenHash,
          tokenExpiresAt: expiresAt,
        });

        return c.json(
          {
            user: created.user,
            profile: created.profile,
            token,
          },
          201,
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          return c.json(
            { error: "EMAIL_EXISTS", message: "Email is already registered." },
            409,
          );
        }
        throw err;
      }
    },
  );

  app.post("/login", createRateLimiter(options.loginRateLimit), async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = LoginRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    const db = options.getDb();
    const user = await findUserByEmail(db, parsed.data.email);
    if (!user) {
      return c.json(
        { error: "INVALID_CREDENTIALS", message: "Invalid email or password." },
        401,
      );
    }

    const ok = await verifyPassword(parsed.data.password, user.password_hash);
    if (!ok) {
      return c.json(
        { error: "INVALID_CREDENTIALS", message: "Invalid email or password." },
        401,
      );
    }

    const token = generateToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(
      Date.now() + DEFAULT_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    await createApiToken(db, user.id, tokenHash, expiresAt);
    const profile = await getProfile(db, user.id);

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        created_at: user.created_at.toISOString(),
      },
      profile,
      token,
    });
  });

  app.post("/logout", auth, async (c) => {
    const userId = c.get("userId");
    const tokenHash = c.get("tokenHash");
    await deleteTokenByHash(options.getDb(), userId, tokenHash);
    return c.json({ ok: true });
  });

  app.get("/tokens", auth, async (c) => {
    const userId = c.get("userId");
    const tokens = await listUserTokens(options.getDb(), userId);
    return c.json({ tokens });
  });

  app.post("/tokens", auth, async (c) => {
    let rawBody: unknown = {};
    const contentLength = c.req.header("content-length");
    if (contentLength !== "0") {
      const text = await c.req.text();
      if (text.trim().length > 0) {
        try {
          rawBody = JSON.parse(text);
        } catch {
          return c.json(
            {
              error: "INVALID_JSON",
              message: "Request body must be valid JSON.",
            },
            400,
          );
        }
      }
    }

    const parsed = CreateTokenRequestSchema.safeParse(rawBody);
    if (!parsed.success) return formatZodError(c, parsed.error);

    const ttlHours = parsed.data.expires_in_hours ?? DEFAULT_TOKEN_TTL_DAYS * 24;
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    const token = generateToken();
    const tokenHash = hashToken(token);

    const meta = await createApiToken(
      options.getDb(),
      c.get("userId"),
      tokenHash,
      expiresAt,
    );

    return c.json(
      {
        id: meta.id,
        token,
        expires_at: meta.expires_at,
        created_at: meta.created_at,
      },
      201,
    );
  });

  app.delete("/tokens/:id", auth, async (c) => {
    const idCheck = UuidSchema.safeParse(c.req.param("id"));
    if (!idCheck.success) {
      return c.json(
        { error: "NOT_FOUND", message: "Token not found." },
        404,
      );
    }

    const deleted = await deleteUserToken(
      options.getDb(),
      c.get("userId"),
      idCheck.data,
    );
    if (!deleted) {
      return c.json(
        { error: "NOT_FOUND", message: "Token not found." },
        404,
      );
    }
    return c.json({ ok: true });
  });

  return app;
}
