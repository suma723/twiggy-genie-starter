import crypto from "node:crypto";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { hashPassword, hashToken } from "./auth/crypto.js";

interface JsonResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

async function sendJson<T = Record<string, unknown>>(
  app: ReturnType<typeof createApp>,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    token?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<JsonResponse<T>> {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (init.token) {
    headers.authorization = `Bearer ${init.token}`;
  }
  const res = await app.request(path, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = (await res.json()) as T;
  return { status: res.status, body, headers: res.headers };
}

describe("Module 2: Auth, profile, eval token, isolation, and rate limits", () => {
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

  const trackUser = (userId: string) => {
    createdUserIds.push(userId);
  };

  it("signs up with city/allergen normalization, hashes password, rejects duplicates, logs in and logs out", async () => {
    const app = createApp({ pool: getTestPool() });
    const email = `alice-${runTag}@test.local`;
    const password = "StrongPassword!123";

    const signup = await sendJson<{
      user: { id: string; email: string; password_hash?: string };
      profile: {
        user_id: string;
        city: string;
        lat: number;
        lng: number;
        diet: string;
        allergens: string[];
        default_budget: number | null;
      };
      token: string;
    }>(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `  ${email.toUpperCase()}  `,
        password,
        city: "  bangalore ",
        diet: "veg",
        allergens: ["Peanuts", "groundnuts", "TREE NUT"],
        default_budget: 450,
      },
    });

    expect(signup.status).toBe(201);
    trackUser(signup.body.user.id);
    expect(signup.body.user.email).toBe(email);
    expect(signup.body.user.password_hash).toBeUndefined();
    expect(signup.body.profile.city).toBe("Bengaluru");
    expect(signup.body.profile.allergens).toEqual(["peanut", "tree_nut"]);
    expect(signup.body.profile.default_budget).toBe(450);
    expect(signup.body.profile.lat).toBeGreaterThan(12);
    expect(signup.body.profile.lng).toBeGreaterThan(77);
    expect(signup.body.token.length).toBeGreaterThan(20);

    // Password is stored hashed (never plaintext)
    const dbUser = await getTestPool().query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [signup.body.user.id],
    );
    expect(dbUser.rows[0]!.password_hash).toMatch(/^scrypt\$/);
    expect(dbUser.rows[0]!.password_hash).not.toContain(password);

    // Raw token is NOT stored in api_tokens
    const dbToken = await getTestPool().query<{ token_hash: string }>(
      "SELECT token_hash FROM api_tokens WHERE user_id = $1",
      [signup.body.user.id],
    );
    expect(dbToken.rows[0]!.token_hash).toBe(hashToken(signup.body.token));
    expect(dbToken.rows[0]!.token_hash).not.toBe(signup.body.token);

    // Duplicate email -> 409
    const dup = await sendJson(app, "/api/auth/signup", {
      method: "POST",
      body: { email, password, city: "Mumbai" },
    });
    expect(dup.status).toBe(409);

    // Wrong password and unknown email -> 401 with same message
    const badPass = await sendJson<{ message: string }>(
      app,
      "/api/auth/login",
      {
        method: "POST",
        body: { email, password: "WrongPassword!999" },
      },
    );
    const badEmail = await sendJson<{ message: string }>(
      app,
      "/api/auth/login",
      {
        method: "POST",
        body: { email: `nobody-${runTag}@test.local`, password },
      },
    );
    expect(badPass.status).toBe(401);
    expect(badEmail.status).toBe(401);
    expect(badPass.body.message).toBe(badEmail.body.message);

    // Valid login issues working token
    const login = await sendJson<{ token: string }>(app, "/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
    expect(login.status).toBe(200);
    expect(login.body.token).not.toBe(signup.body.token);

    // Logout revokes that token
    const logout = await sendJson(app, "/api/auth/logout", {
      method: "POST",
      token: login.body.token,
    });
    expect(logout.status).toBe(200);

    const afterLogout = await sendJson(app, "/api/profile", {
      token: login.body.token,
    });
    expect(afterLogout.status).toBe(401);
  }, 30_000);

  it("enforces password strength on signup while allowing legacy passwords to log in", async () => {
    const app = createApp({ pool: getTestPool() });
    const email = `legacy-password-${runTag}@test.local`;
    const weakPasswords = ["abcdefgh", "ABCDEFGH", "Abcdefg1", "Abcdefg!"];

    for (const password of weakPasswords) {
      const rejected = await sendJson(app, "/api/auth/signup", {
        method: "POST",
        body: { email, password },
      });
      expect(rejected.status).toBe(400);
    }

    const signup = await sendJson<{ user: { id: string } }>(app, "/api/auth/signup", {
      method: "POST",
      body: { email, password: "StrongPassword!123" },
    });
    expect(signup.status).toBe(201);
    trackUser(signup.body.user.id);

    const legacyPassword = "legacy1";
    await getTestPool().query(
      "UPDATE users SET password_hash = $2 WHERE id = $1",
      [signup.body.user.id, await hashPassword(legacyPassword)],
    );

    const login = await sendJson<{ token: string }>(app, "/api/auth/login", {
      method: "POST",
      body: { email, password: legacyPassword },
    });
    expect(login.status).toBe(200);
    expect(login.body.token.length).toBeGreaterThan(20);
  }, 30_000);

  it("rejects unknown cities, unknown allergens (never drops), and non-positive/non-integer budgets with 400", async () => {
    const app = createApp({ pool: getTestPool() });

    // Unknown city on signup
    const badCitySignup = await sendJson(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `city-${runTag}@test.local`,
        password: "Password!123",
        city: "Kolkata",
      },
    });
    expect(badCitySignup.status).toBe(400);

    // Mixed valid + unknown allergen on signup — must reject, never silently drop
    const badAllergenSignup = await sendJson(app, "/api/auth/signup", {
      method: "POST",
      body: {
        email: `allergen-${runTag}@test.local`,
        password: "Password!123",
        city: "Delhi",
        allergens: ["peanut", "sesame"],
      },
    });
    expect(badAllergenSignup.status).toBe(400);

    // Non-positive and decimal budgets on signup
    for (const budget of [0, -250, 199.5]) {
      const badBudget = await sendJson(app, "/api/auth/signup", {
        method: "POST",
        body: {
          email: `budget-${runTag}@test.local`,
          password: "Password!123",
          city: "Pune",
          default_budget: budget,
        },
      });
      expect(badBudget.status).toBe(400);
    }

    // Eval token rejects unknown city, unknown allergen, and non-positive budget
    expect(
      (
        await sendJson(app, "/api/eval/token", {
          method: "POST",
          body: { diet: "veg", allergens: [], city: "Jaipur" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await sendJson(app, "/api/eval/token", {
          method: "POST",
          body: { diet: "veg", allergens: ["dairy", "mustard"], city: "Mumbai" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await sendJson(app, "/api/eval/token", {
          method: "POST",
          body: { diet: "veg", allergens: [], city: "Mumbai", budget: 0 },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await sendJson(app, "/api/eval/token", {
          method: "POST",
          body: { diet: "veg", allergens: [], city: "Mumbai", budget: -10 },
        })
      ).status,
    ).toBe(400);
  }, 30_000);

  it("enforces auth expiry and strict two-user isolation across profiles and tokens", async () => {
    const app = createApp({ pool: getTestPool() });

    const userA = await sendJson<{ user: { id: string }; token: string }>(
      app,
      "/api/auth/signup",
      {
        method: "POST",
        body: {
          email: `user-a-${runTag}@test.local`,
          password: "PasswordA!123",
          city: "chennai",
          diet: "jain",
          allergens: ["dairy"],
        },
      },
    );
    const userB = await sendJson<{ user: { id: string }; token: string }>(
      app,
      "/api/auth/signup",
      {
        method: "POST",
        body: {
          email: `user-b-${runTag}@test.local`,
          password: "PasswordB!123",
          city: "hyderabad",
          diet: "nonveg",
          allergens: ["shellfish"],
        },
      },
    );
    expect(userA.status).toBe(201);
    expect(userB.status).toBe(201);
    trackUser(userA.body.user.id);
    trackUser(userB.body.user.id);

    // Missing / invalid bearer token -> 401
    expect((await sendJson(app, "/api/profile")).status).toBe(401);
    expect(
      (await sendJson(app, "/api/profile", { token: "not-a-real-token" }))
        .status,
    ).toBe(401);

    // Expired token -> 401
    const expiredRaw = "expired-test-token-" + crypto.randomUUID();
    await getTestPool().query(
      `INSERT INTO api_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() - interval '1 hour')`,
      [userA.body.user.id, hashToken(expiredRaw)],
    );
    expect(
      (await sendJson(app, "/api/profile", { token: expiredRaw })).status,
    ).toBe(401);

    // Profile update ignores spoofed user_id, recomputes city center on city change
    const beforeA = await sendJson<{ profile: { lat: number; lng: number } }>(
      app,
      "/api/profile",
      { token: userA.body.token },
    );
    const updatedA = await sendJson<{
      profile: {
        user_id: string;
        city: string;
        lat: number;
        lng: number;
        default_budget: number | null;
      };
    }>(app, "/api/profile", {
      method: "PATCH",
      token: userA.body.token,
      body: {
        user_id: userB.body.user.id,
        city: "PUNE",
        default_budget: 600,
      },
    });
    expect(updatedA.status).toBe(200);
    expect(updatedA.body.profile.user_id).toBe(userA.body.user.id);
    expect(updatedA.body.profile.city).toBe("Pune");
    expect(updatedA.body.profile.lat).not.toBe(beforeA.body.profile.lat);
    expect(updatedA.body.profile.default_budget).toBe(600);

    // Reject unknown allergen on profile update
    expect(
      (
        await sendJson(app, "/api/profile", {
          method: "PUT",
          token: userA.body.token,
          body: { allergens: ["celery"] },
        })
      ).status,
    ).toBe(400);

    // Clearing default_budget with null succeeds
    const clearedBudget = await sendJson<{
      profile: { default_budget: number | null };
    }>(app, "/api/profile", {
      method: "PATCH",
      token: userA.body.token,
      body: { default_budget: null },
    });
    expect(clearedBudget.status).toBe(200);
    expect(clearedBudget.body.profile.default_budget).toBeNull();

    // User B's profile is untouched
    const profileB = await sendJson<{
      profile: { user_id: string; city: string; diet: string };
    }>(app, "/api/profile", { token: userB.body.token });
    expect(profileB.body.profile.user_id).toBe(userB.body.user.id);
    expect(profileB.body.profile.city).toBe("Hyderabad");
    expect(profileB.body.profile.diet).toBe("nonveg");

    // Token listing never exposes token_hash; User A cannot delete User B's token
    const newTokenB = await sendJson<{ id: string; token: string }>(
      app,
      "/api/auth/tokens",
      { method: "POST", token: userB.body.token, body: {} },
    );
    expect(newTokenB.status).toBe(201);

    const listB = await sendJson<{
      tokens: Array<{ id: string; token_hash?: string }>;
    }>(app, "/api/auth/tokens", { token: userB.body.token });
    expect(listB.status).toBe(200);
    for (const t of listB.body.tokens) {
      expect(t.token_hash).toBeUndefined();
    }

    const crossDelete = await sendJson(
      app,
      `/api/auth/tokens/${newTokenB.body.id}`,
      { method: "DELETE", token: userA.body.token },
    );
    expect(crossDelete.status).toBe(404);

    // User B's token still works after User A's delete attempt
    expect(
      (await sendJson(app, "/api/profile", { token: newTokenB.body.token }))
        .status,
    ).toBe(200);

    // Invalid token ID returns 404 (not 500)
    expect(
      (
        await sendJson(app, "/api/auth/tokens/not-a-uuid", {
          method: "DELETE",
          token: userB.body.token,
        })
      ).status,
    ).toBe(404);
  }, 30_000);

  it("supports eval tokens with/without budget, wrapped profile shape, all 4 diets, and >= 7 day expiry", async () => {
    // Even if someone passes evalTokenTtlDays: 1, server enforces >= 7 days
    const app = createApp({ pool: getTestPool(), evalTokenTtlDays: 1 });
    const seenUserIds = new Set<string>();

    const cases = [
      { diet: "veg", allergens: ["peanut"], city: "bangalore", budget: 500 },
      { diet: "jain", allergens: [], city: "Mumbai" },
      { diet: "eggetarian", allergens: ["dairy"], city: "delhi", budget: 350 },
      {
        profile: {
          diet: "nonveg",
          allergens: ["shellfish"],
          city: "CHENNAI",
          budget: 800,
        },
      },
    ];

    for (const payload of cases) {
      const res = await sendJson<{ token: string }>(app, "/api/eval/token", {
        method: "POST",
        body: payload,
      });
      expect(res.status).toBe(200);
      expect(typeof res.body.token).toBe("string");

      const profileRes = await sendJson<{
        profile: {
          user_id: string;
          city: string;
          diet: string;
          allergens: string[];
          default_budget: number | null;
        };
      }>(app, "/api/profile", { token: res.body.token });
      expect(profileRes.status).toBe(200);

      const userId = profileRes.body.profile.user_id;
      trackUser(userId);
      expect(seenUserIds.has(userId)).toBe(false);
      seenUserIds.add(userId);

      // Token expiry must be at least 7 days from now (allow 1 minute clock margin)
      const tokenRow = await getTestPool().query<{ expires_at: Date }>(
        "SELECT expires_at FROM api_tokens WHERE token_hash = $1",
        [hashToken(res.body.token)],
      );
      const msUntilExpiry =
        tokenRow.rows[0]!.expires_at.getTime() - Date.now();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      expect(msUntilExpiry).toBeGreaterThanOrEqual(sevenDaysMs - 60_000);
    }
  }, 30_000);

  it("rate limits signup, login, and eval token endpoints with 429 and Retry-After", async () => {
    const app = createApp({
      pool: getTestPool(),
      rateLimits: {
        signup: { max: 1, windowMs: 60_000 },
        login: { max: 2, windowMs: 60_000 },
        evalToken: { max: 2, windowMs: 60_000 },
      },
    });
    const ipHeader = { "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}` };

    // Signup limit: 1 allowed, 2nd -> 429
    const s1 = await sendJson(app, "/api/auth/signup", {
      method: "POST",
      headers: ipHeader,
      body: { email: "invalid-email", password: "short" },
    });
    expect(s1.status).toBe(400);
    const s2 = await sendJson(app, "/api/auth/signup", {
      method: "POST",
      headers: ipHeader,
      body: { email: "invalid-email", password: "short" },
    });
    expect(s2.status).toBe(429);
    expect(s2.headers.get("retry-after")).toBeTruthy();

    // Login limit: 2 allowed, 3rd -> 429
    for (let i = 0; i < 2; i++) {
      const r = await sendJson(app, "/api/auth/login", {
        method: "POST",
        headers: ipHeader,
        body: { email: "missing@test.local", password: "nope" },
      });
      expect(r.status).toBe(401);
    }
    const l3 = await sendJson(app, "/api/auth/login", {
      method: "POST",
      headers: ipHeader,
      body: { email: "missing@test.local", password: "nope" },
    });
    expect(l3.status).toBe(429);
    expect(l3.headers.get("retry-after")).toBeTruthy();

    // Eval token limit: 2 allowed, 3rd -> 429
    for (let i = 0; i < 2; i++) {
      const r = await sendJson<{ token: string }>(app, "/api/eval/token", {
        method: "POST",
        headers: ipHeader,
        body: { diet: "veg", allergens: [], city: "Delhi" },
      });
      expect(r.status).toBe(200);
      const profileRes = await sendJson<{ profile: { user_id: string } }>(
        app,
        "/api/profile",
        { token: r.body.token },
      );
      trackUser(profileRes.body.profile.user_id);
    }
    const e3 = await sendJson(app, "/api/eval/token", {
      method: "POST",
      headers: ipHeader,
      body: { diet: "veg", allergens: [], city: "Delhi" },
    });
    expect(e3.status).toBe(429);
    expect(e3.headers.get("retry-after")).toBeTruthy();
  }, 30_000);
});
