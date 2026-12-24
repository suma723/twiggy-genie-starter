import { afterAll, describe, expect, it } from "vitest";
import { closeTestPool, getTestPool } from "./client.js";
import { runMigrations } from "./migrate.js";
import { seedDatabase } from "./seed.js";

describe("database migrations and seed", () => {
  afterAll(async () => {
    await closeTestPool();
  });

  it("migrates cleanly and seeds 120 restaurants and 3,000 dishes idempotently", async () => {
    const pool = getTestPool();

    await runMigrations(pool);
    const first = await seedDatabase(pool);
    expect(first).toEqual({ restaurants: 120, dishes: 3000 });

    // Re-run seed to confirm idempotency
    const second = await seedDatabase(pool);
    expect(second).toEqual({ restaurants: 120, dishes: 3000 });

    const counts = await pool.query<{
      restaurants: number;
      dishes: number;
    }>(`
      SELECT
        (SELECT count(*)::int FROM restaurants) AS restaurants,
        (SELECT count(*)::int FROM dishes) AS dishes
    `);
    expect(counts.rows[0]).toEqual({ restaurants: 120, dishes: 3000 });

    // Exact IDs preserved
    const r001 = await pool.query<{ id: string; is_open: boolean }>(
      "SELECT id, is_open FROM restaurants WHERE id = $1",
      ["R001"],
    );
    expect(r001.rows[0]).toEqual({ id: "R001", is_open: true });

    const d0001 = await pool.query<{ id: string; restaurant_id: string }>(
      "SELECT id, restaurant_id FROM dishes WHERE id = $1",
      ["D0001"],
    );
    expect(d0001.rows[0]).toEqual({ id: "D0001", restaurant_id: "R001" });

    // Closed restaurants preserved
    const closed = await pool.query<{ id: string }>(
      "SELECT id FROM restaurants WHERE is_open = false ORDER BY id ASC",
    );
    expect(closed.rows.map((r) => r.id)).toEqual([
      "R013",
      "R026",
      "R039",
      "R052",
      "R065",
      "R078",
      "R091",
      "R104",
      "R117",
    ]);

    // Spice level 0 preserved
    const spiceZero = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM dishes WHERE spice_level = 0",
    );
    expect(spiceZero.rows[0]!.count).toBeGreaterThan(0);

    // Core schema tables exist
    const tables = await pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name ASC
    `);
    const tableNames = tables.rows.map((t) => t.table_name);
    for (const expected of [
      "api_tokens",
      "cart_items",
      "carts",
      "confirmations",
      "dishes",
      "order_items",
      "orders",
      "profiles",
      "restaurants",
      "schema_migrations",
      "users",
    ]) {
      expect(tableNames).toContain(expected);
    }
  }, 60_000);
});
