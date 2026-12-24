import {
  closeTestPool,
  getTestPool,
  runMigrations,
  seedDatabase,
} from "@twiggy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("GET /health", () => {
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
    await closeTestPool();
  });

  it("serves root status message listing /health and /mcp", async () => {
    const app = createApp({ pool: getTestPool() });
    const res = await app.request("/");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      message: string;
      endpoints: { health: string; mcp: string };
    };
    expect(body).toEqual({
      message: "Twiggy Genie API is running",
      endpoints: {
        health: "/health",
        mcp: "/mcp",
      },
    });
  });

  it("reports database connectivity and seeded dataset counts", async () => {
    const app = createApp({ pool: getTestPool() });
    const res = await app.request("/health");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      status: string;
      db: string;
      restaurants: number;
      dishes: number;
    };
    expect(body).toEqual({
      status: "ok",
      db: "connected",
      restaurants: 120,
      dishes: 3000,
    });
  }, 30_000);
});
