import { getPool } from "@twiggy/db";
import { Hono } from "hono";

export function createApp(): Hono {
  const app = new Hono();

  app.get("/health", async (c) => {
    try {
      const pool = getPool();
      const result = await pool.query<{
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

  return app;
}
