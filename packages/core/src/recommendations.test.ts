import type { OrderOutput } from "@twiggy/shared";
import { describe, expect, it } from "vitest";
import { rankUsualCandidates } from "./recommendations.js";

function makeOrder(
  id: string,
  daysAgo: number,
  now: Date,
  status: OrderOutput["status"],
  items: Array<{ dish_id: string; unit_price: number }>,
): OrderOutput {
  const placedAt = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  return {
    order_id: id,
    restaurant_id: "R001",
    restaurant_name: "Test Kitchen",
    status,
    total: items.reduce((sum, i) => sum + i.unit_price, 0),
    placed_at: placedAt.toISOString(),
    cancelled_at: status === "CANCELLED" ? placedAt.toISOString() : null,
    confirmation_id: `conf-${id}`,
    eta_minutes: 25,
    items: items.map((i) => ({
      dish_id: i.dish_id,
      name: `Dish ${i.dish_id}`,
      quantity: 1,
      unit_price: i.unit_price,
      line_total: i.unit_price,
    })),
  };
}

describe("My usual ranking (12 months, min 2 delivered, 90-day half-life)", () => {
  const now = new Date("2026-12-25T07:30:00.000Z");

  it("ignores non-delivered orders, orders older than 365 days, and dishes ordered only once", () => {
    const orders = [
      makeOrder("1", 10, now, "DELIVERED", [{ dish_id: "D1", unit_price: 200 }]),
      makeOrder("2", 20, now, "CANCELLED", [{ dish_id: "D1", unit_price: 200 }]),
      makeOrder("3", 30, now, "PREPARING", [{ dish_id: "D1", unit_price: 200 }]),
      makeOrder("4", 400, now, "DELIVERED", [{ dish_id: "D2", unit_price: 150 }]),
      makeOrder("5", 15, now, "DELIVERED", [{ dish_id: "D2", unit_price: 150 }]),
    ];

    expect(rankUsualCandidates(orders, now)).toEqual([]);
  });

  it("weights recent delivered orders higher using 0.5^(ageDays/90)", () => {
    const orders = [
      // Dish OLD: 3 orders ~270 days ago (weight ~0.125 each -> ~0.375 total)
      makeOrder("o1", 270, now, "DELIVERED", [{ dish_id: "OLD", unit_price: 180 }]),
      makeOrder("o2", 270, now, "DELIVERED", [{ dish_id: "OLD", unit_price: 180 }]),
      makeOrder("o3", 270, now, "DELIVERED", [{ dish_id: "OLD", unit_price: 180 }]),
      // Dish REC: 2 orders ~5 days ago (weight ~0.96 each -> ~1.92 total)
      makeOrder("r1", 10, now, "DELIVERED", [{ dish_id: "REC", unit_price: 210 }]),
      makeOrder("r2", 2, now, "DELIVERED", [{ dish_id: "REC", unit_price: 240 }]),
    ];

    const ranked = rankUsualCandidates(orders, now);
    expect(ranked.map((r) => r.dish_id)).toEqual(["REC", "OLD"]);
    expect(ranked[0]!.order_count).toBe(2);
    expect(ranked[0]!.last_unit_price).toBe(240);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
    expect(ranked[1]!.score).toBeCloseTo(0.375, 2);
  });

  it("counts a dish at most once per order even if duplicated in items", () => {
    const orders = [
      makeOrder("1", 5, now, "DELIVERED", [
        { dish_id: "D9", unit_price: 100 },
        { dish_id: "D9", unit_price: 100 },
      ]),
    ];
    expect(rankUsualCandidates(orders, now)).toEqual([]);
  });
});
