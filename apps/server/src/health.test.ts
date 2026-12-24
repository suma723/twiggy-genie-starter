import { closePool } from "@twiggy/db";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("GET /health", () => {
  afterAll(async () => {
    await closePool();
  });

  it("reports database connectivity and seeded dataset counts", async () => {
    const app = createApp();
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
