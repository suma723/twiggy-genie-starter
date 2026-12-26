import crypto from "node:crypto";
import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("2b: delivery location bounds and ETA", () => {
  const createdUserIds: string[] = [];
  const runTag = crypto.randomUUID().slice(0, 8);
  const app = createApp({ pool: getTestPool(), commerce: { enforceOpenHours: false } });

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

  it("rejects pins outside the selected city and uses valid saved pins for ETA", async () => {
    // Mumbai coordinates submitted with Bengaluru city -> 400 LOCATION_OUTSIDE_CITY
    const badSignup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: `loc-bad-${runTag}@test.local`,
        password: "StrongPassword!123",
        city: "Bengaluru",
        lat: 19.076,
        lng: 72.8777,
      }),
    });
    expect(badSignup.status).toBe(400);
    expect(((await badSignup.json()) as { error: string }).error).toBe(
      "LOCATION_OUTSIDE_CITY",
    );

    // Valid signup in Bengaluru with a pin near R001
    const r001 = await getTestPool().query<{ id: string; lat: number; lng: number }>(
      "SELECT id, lat, lng FROM restaurants WHERE city = 'Bengaluru' AND is_open = true ORDER BY id ASC LIMIT 1",
    );
    const rest = r001.rows[0]!;
    const okSignup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: `loc-ok-${runTag}@test.local`,
        password: "StrongPassword!123",
        city: "Bengaluru",
        lat: Number(rest.lat),
        lng: Number(rest.lng),
      }),
    });
    expect(okSignup.status).toBe(201);
    const okData = (await okSignup.json()) as {
      user: { id: string };
      token: string;
      profile: { lat: number; lng: number };
    };
    createdUserIds.push(okData.user.id);
    expect(okData.profile.lat).toBeCloseTo(Number(rest.lat), 4);

    // Profile PATCH outside Bengaluru -> 400 LOCATION_OUTSIDE_CITY
    const badPatch = await app.request("/api/profile", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${okData.token}`,
      },
      body: JSON.stringify({ lat: 28.6139, lng: 77.209 }),
    });
    expect(badPatch.status).toBe(400);
    expect(((await badPatch.json()) as { error: string }).error).toBe(
      "LOCATION_OUTSIDE_CITY",
    );

    // ETA right next to restaurant is strictly lower than ETA ~12 km away
    const nearMenu = await app.request(`/api/restaurants/${rest.id}/menu`, {
      headers: { authorization: `Bearer ${okData.token}` },
    });
    const nearDishes = ((await nearMenu.json()) as { dishes: Array<{ eta_minutes: number }> }).dishes;
    const nearEta = nearDishes[0]!.eta_minutes;

    const farLat = Number(rest.lat) + 0.1; // ~11 km north, still inside Bengaluru bounds
    const farPatch = await app.request("/api/profile", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${okData.token}`,
      },
      body: JSON.stringify({ lat: farLat, lng: Number(rest.lng) }),
    });
    expect(farPatch.status).toBe(200);

    const farMenu = await app.request(`/api/restaurants/${rest.id}/menu`, {
      headers: { authorization: `Bearer ${okData.token}` },
    });
    const farDishes = ((await farMenu.json()) as { dishes: Array<{ eta_minutes: number }> }).dishes;
    const farEta = farDishes[0]!.eta_minutes;

    expect(farEta).toBeGreaterThan(nearEta);
  }, 30_000);
});
